// Terminate TLS on a loopback proxy like the hosting edge. Test the actual
// release bundle, never upload it or trust the ephemeral certificate globally.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {X509Certificate,createHash} from "node:crypto";
import {once} from "node:events";
import {createServer} from "node:tls";
import {connect} from "node:net";
import {chromium} from "playwright";
import {WebSocket} from "ws";
import {hostGame} from "./host.mjs";

const loopback="127.0.0.1";
const pem=execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1",
  "-subj","/CN="+loopback,"-keyout","-","-out","-"],{stdio:["ignore","pipe","ignore"]});
const cert=new X509Certificate(pem);
const pin=createHash("sha256").update(cert.publicKey.export({type:"spki",format:"der"})).digest("base64");
let app,browser;
const edge=createServer({key:pem,cert:pem},client=>{
  const upstream=connect(app.port,loopback);
  client.on("error",()=>client.destroy());
  upstream.on("error",()=>upstream.destroy());
  client.on("close",()=>upstream.destroy());
  upstream.on("close",()=>client.destroy());
  client.pipe(upstream).pipe(client);
});
edge.listen(0,loopback);
await once(edge,"listening");
const origin="https://"+loopback+":"+edge.address().port;
try {
  await assert.rejects(hostGame({origin:"http://localhost",port:0}),/HTTPS/);
  app=await hostGame({origin,port:0,maxRooms:1,waitingMs:15000});
  const internal="http://"+loopback+":"+app.port;
  assert.equal(await (await fetch(internal+"/healthz")).text(),"ok");
  assert.equal((await fetch(internal+"/")).status,403);
  for (const [path,source] of [["/play",origin],["/friends/create","https://wrong.invalid"]]) {
    const ws=new WebSocket(internal.replace("http:","ws:")+path,{origin:source,headers:{Host:new URL(origin).host}});
    await new Promise((resolve,reject)=>{
      ws.once("error",resolve);
      ws.once("open",()=>{ws.terminate(); reject(Error("Unexpected upgrade for "+path));});
    });
  }
  browser=await chromium.launch({channel:"chrome",args:["--ignore-certificate-errors-spki-list="+pin]});
  const errors=[],paths=[];
  async function mobile() {
    const p=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
    p.setDefaultTimeout(15000);
    p.on("pageerror",e=>errors.push(e.message));
    p.on("response",r=>{if (r.status()>=400) errors.push(new URL(r.url()).pathname);});
    p.on("websocket",s=>{
      const url=new URL(s.url());
      assert.equal(url.origin,origin.replace("https:","wss:"));
      paths.push(url.pathname);
      s.on("framereceived",({payload})=>{
        const v=JSON.parse(payload);
        if (v.frame!==undefined) p.frame=v;
        if (v.accepted!==undefined) p.resumed=v;
      });
    });
    return p;
  }
  const host=await mobile(),guest=await mobile();
  await host.goto(origin);
  await host.waitForSelector("#host");
  assert.ok(await host.isHidden("#leave-lobby"));
  const privatePaths=["/server/world.mjs","/duel/server.mjs","/package.json","/index.html"];
  for (const path of privatePaths)
    assert.equal(await host.evaluate(async path=>(await fetch(path)).status,path),404);
  assert.deepEqual(errors,privatePaths);
  errors.length=0;
  await host.tap("#host");
  await host.waitForSelector("#room-number img");
  const invite=await host.inputValue("#invite-url");
  const code=new URL(invite).searchParams.get("room");
  assert.match(code,/^\d{6}$/);
  assert.equal(invite,origin+"/?room="+code);
  await guest.goto(origin+"/duel.html?lang=en");
  await guest.tap("#host");
  await guest.waitForSelector('#room-status:text("All rooms are in use")');
  await guest.goto(invite);
  await guest.tap("#ready:enabled");
  await host.waitForSelector("#room-players div:last-child.confirmed");
  await host.tap("#ready");
  for (const p of [host,guest]) await p.waitForSelector("#focus");
  assert.equal(host.frame.seat,0);
  assert.equal(guest.frame.seat,1);
  assert.ok(!guest.url().includes(code));
  await guest.touchscreen.tap(195,422);
  await guest.touchscreen.tap(195,326);
  await waitFor(()=>guest.frame.ack===1);
  await guest.reload();
  await guest.waitForSelector("#focus");
  await waitFor(()=>guest.resumed && guest.frame.frame>guest.resumed.frame);
  assert.equal(guest.resumed.seat,1);
  assert.equal(guest.resumed.ack,1);
  assert.ok(!guest.url().includes(guest.resumed.resume));
  assert.ok(paths.includes("/friends/resume") && paths.includes("/friends/"+code));
  await host.tap("#room-exit");
  await host.tap("#leave-match");
  await guest.waitForSelector("#friends-entry");
  await guest.tap("#friends-entry");
  await guest.tap("#host");
  await guest.waitForSelector("#room-number img");
  await guest.waitForSelector("#host",{timeout:20000});
  assert.deepEqual(errors,[]);
  console.log("PASS HTTPS/WSS, host and origin checks, client-only assets, invitation, capacity, touch order, resume, leave and lobby expiry");
} finally {
  await browser?.close();
  edge.close();
  await app?.close();
}

async function waitFor(check) {
  const deadline=Date.now()+8000;
  while (!check()) {
    if (Date.now()>deadline) throw Error("Timeout "+check);
    await new Promise(resolve=>setTimeout(resolve,40));
  }
}
