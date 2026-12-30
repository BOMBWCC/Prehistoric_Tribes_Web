// Loopback by default. LAN testing is opt-in and bound to a single local interface.
import { acceptsRequest, lanAddress } from "./network.mjs";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import { roomDirectory } from "./rooms.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

// The original browser decoders fetch relative paths. Adapt only their startup reads,
// before opening the listening socket. No game code needs filesystem access.
async function resources(load,clientDir) {
  const previous = globalThis.fetch;
  try {
    globalThis.fetch = async path => {
      if (!/^assets\/[a-z0-9/]+$/i.test(path)) throw new Error("Unexpected game asset");
      return new Response(await readFile(clientDir + "/" + path));
    };
    return await load();
  } finally {
    globalThis.fetch = previous;
  }
}

// Both targets use the same bundles. Only local practice uses Vite preview.
export const releaseDir=root+".duel-dist";
export async function buildGame(outDir,hosted=false) {
  const {build}=await import("vite");
  // Separate builds keep the prototype out of Pages and the server off the client.
  const config = {root, configFile: false, logLevel: "error"};
  await build({...config, build: {outDir:outDir+"/server", ssr:"duel/world.ts", copyPublicDir:false,
    rollupOptions:{output:{entryFileNames:"world.mjs"}}}});
  await build({...config, define:{__DUEL_HOSTED__:JSON.stringify(hosted),__DUEL_P2P__:false}, build: {outDir:outDir+"/client", rollupOptions:{input:root+"duel.html"}}});
}

export async function loadGame(outDir) {
  const { Clearing, loadOriginalResources, TICK, encodeView, decodeView } = await import(pathToFileURL(outDir+"/server/world.mjs"));
  const data = await resources(loadOriginalResources,outDir+"/client");
  return {fresh:()=>new Clearing(data),encodeView,decodeView,tick:TICK};
}

export function attachRooms(httpServer,game,accept,{speed=1,prepareRoom,graceMs,onTick,
  hosted=false,maxRooms,waitingMs}={}) {
  const wss = new WebSocketServer({noServer: true, maxPayload: 512});
  const directory=roomDirectory({...game,prepareRoom,speed,graceMs,onTick,maxRooms,waitingMs});
  // A network change can leave a silent TCP socket long after the tab has gone.
  const pendingPong=new WeakSet();
  const heartbeat=setInterval(()=>{
    for (const peer of wss.clients) {
      if (peer.readyState!==peer.OPEN) continue;
      if (pendingPong.has(peer)) { peer.terminate(); continue; }
      pendingPong.add(peer);
      peer.ping();
    }
  },4000);
  httpServer.on("upgrade", (req,socket,head)=>{
    const path=req.url;
    const permitted=(!hosted && path==="/play") || /^[/]friends[/](create|resume|[0-9]{6})$/.test(path);
    if (!accept(req) || !permitted)
      return socket.destroy();
    wss.handleUpgrade(req,socket,head,peer=>{
      if (hosted && wss.clients.size>maxRooms*4) return peer.terminate();
      peer.on("pong",()=>pendingPong.delete(peer));
      directory.connect(peer,path);
    });
  });
  return ()=>{
    clearInterval(heartbeat);
    directory.shutdown();
    wss.close();
  };
}

export async function serve({ port = 5180, speed = 1, prepareRoom, graceMs,
  lan, localOnly=false, onTick } = {}) {
  const host=lan===undefined ? "127.0.0.1" : lanAddress(lan);
  const {preview}=await import("vite");
  const outDir = root + "node_modules/.duel-" + port;
  await buildGame(outDir);
  const game=await loadGame(outDir);
  const vite = await preview({root,configFile:false,logLevel:"error", build:{outDir:outDir+"/client"},
    plugins:[{
      name:"duel-listener",
      configurePreviewServer(server) {
        server.middlewares.use((req,res,next)=>{
          if (!acceptsRequest(req,host,server.httpServer.address().port,localOnly)) {
            res.writeHead(403).end();
            return;
          }
          next();
        });
      },
    }],
    preview:{host,port,cors:false,strictPort:port !== 0}});
  const boundPort=vite.httpServer.address().port;
  const origin="http://"+host+":"+boundPort;
  const stop=attachRooms(vite.httpServer,game,
    req=>acceptsRequest(req,host,boundPort,localOnly) && req.headers.origin===origin,
    {prepareRoom,speed,graceMs,onTick});
  return {url:origin+"/duel.html",...game,async close() {
    stop();
    await vite.close();
  }};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , flag, target]=process.argv;
  if (flag==="--build") await buildGame(releaseDir,true);
  else {
    const server=await serve(flag==="--lan" ? {lan:target ?? "",port:5181} : {});
    console.log("Practice:", server.url, "Friends:", server.url+"?friends");
  }
}
