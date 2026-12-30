// Render terminates TLS. Accept only the configured public origin, never a
// forwarded hostname supplied by a client. No Vite server in this process.
import {createServer} from "node:http";
import {createReadStream} from "node:fs";
import {readdir} from "node:fs/promises";
import {extname,join,relative,sep} from "node:path";
import {pathToFileURL} from "node:url";
import {attachRooms,loadGame,releaseDir} from "./server.mjs";

const types={
  ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8",
  ".css":"text/css; charset=utf-8", ".json":"application/json", ".webp":"image/webp",
  ".png":"image/png", ".jpg":"image/jpeg", "":"application/octet-stream",
};

// Resolve only names enumerated from the client build, never a requested path.
async function clientFiles() {
  const root=join(releaseDir,"client"), files=new Map();
  for (const f of await readdir(root,{recursive:true,withFileTypes:true})) {
    if (!f.isFile()) continue;
    const file=join(f.parentPath,f.name);
    const path="/"+relative(root,file).split(sep).join("/");
    if (!/^\/(duel\.html$|favicon\.png$|assets\/|hd\/|i18n\/)/.test(path)) continue;
    const type=types[extname(file)];
    if (type) files.set(path,{file,type});
  }
  if (!files.has("/duel.html")) throw Error("Missing duel client build");
  return files;
}

export async function hostGame({origin,port,host="127.0.0.1",maxRooms=8,waitingMs=600000}) {
  const url=new URL(origin);
  if (url.protocol!=="https:" || url.origin!==origin) throw Error("Expected a single HTTPS origin");
  const files=await clientFiles(), game=await loadGame(releaseDir);
  const matches=req=>req.headers.host===url.host && (!req.headers.origin || req.headers.origin===origin);
  const server=createServer((req,res)=>{
    const path=req.url.split("?",1)[0];
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Cache-Control","no-store");
    if (req.method!=="GET" && req.method!=="HEAD") return res.writeHead(405).end();
    if (path==="/healthz") return res.writeHead(200,{"Content-Type":"text/plain"}).end("ok");
    if (!matches(req)) return res.writeHead(403).end();
    const entry=files.get(path==="/" ? "/duel.html" : path);
    if (!entry) return res.writeHead(404).end();
    res.setHeader("Content-Type",entry.type);
    if (!entry.type.startsWith("text/html")) {
      const hashed=/^\/assets\/.+-[\w-]{8}\.(js|css)$/.test(path);
      res.setHeader("Cache-Control",hashed?"public, max-age=31536000, immutable":"public, max-age=3600");
    }
    if (req.method==="HEAD") return res.end();
    const file=createReadStream(entry.file);
    file.on("error",()=>res.destroy());
    res.on("close",()=>file.destroy());
    file.pipe(res);
  });
  const stop=attachRooms(server,game,req=>matches(req) && req.headers.origin===origin,
    {hosted:true,maxRooms,waitingMs});
  await new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(port,host,()=>{server.off("error",reject);resolve();});
  }).catch(err=>{stop();throw err;});
  return {
    port:server.address().port,
    close() {
      stop();
      return new Promise(resolve=>server.close(resolve));
    },
  };
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const origin=process.env.DUEL_ORIGIN || process.env.RENDER_EXTERNAL_URL;
  if (!origin) throw Error("Set DUEL_ORIGIN or RENDER_EXTERNAL_URL to the public HTTPS origin");
  const app=await hostGame({origin,port:Number(process.env.PORT || 10000),
    host:process.env.RENDER==="true" ? "0.0.0.0" : "127.0.0.1"});
  console.log("Friend rooms:",origin,"port",app.port);
  process.once("SIGTERM",()=>app.close());
  process.once("SIGINT",()=>app.close());
}
