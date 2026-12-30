// Serve static files under a Pages-style subpath. Only PeerServer's signaling
// socket is substituted by default. DUEL_CLOUD=1 uses the public signal service.
// Both cases use real ordered WebRTC channels between two local browsers.
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {build,preview} from "vite";
import {chromium} from "playwright";

const outDir="node_modules/.duel-direct-test";
const base="/Prehistoric_Tribes_Web/";
await build({logLevel:"error",build:{outDir},plugins:[{
  name:"test-host-world",enforce:"pre",
  transform(code,id) {
    if (id.endsWith("/duel/world.ts"))
      return code.replace("this.rt = blankMap(data);","this.rt = blankMap(data); window.testWorld=this;");
  },
}]});
const site=await preview({base,build:{outDir},preview:{host:"127.0.0.1",port:0}});
const root="http://127.0.0.1:"+site.httpServer.address().port+base;
const cloud=process.env.DUEL_CLOUD==="1";
const peers=new Map(),browsers=[],errors=[];
let offline=false,exchanges=0;
async function mobile() {
  // Restrict candidates to loopback even when a VPN is the default interface.
  // These flags apply only to the ephemeral test processes. No media is captured.
  const browser=await chromium.launch({channel:"chrome",args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--allow-loopback-in-peer-connection"]});
  browsers.push(browser);
  const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
  page.setDefaultTimeout(14000);
  page.on("pageerror",e=>{errors.push(e.message);console.error(e.message);});
  page.on("response",r=>{if (r.status()>=400) errors.push(r.url());});
  await page.addInitScript(()=>{
    window.rtc=[];
    window.RTCPeerConnection=class extends RTCPeerConnection {
      constructor(options) {
        // Do not send discovery packets to the public STUN service during tests.
        super({...options,iceServers:[]});
        window.rtc.push(this);
      }
    };
  });
  await page.routeWebSocket(/.*/,socket=>{
    const url=new URL(socket.url());
    assert.equal(url.origin,"wss://0.peerjs.com");
    const id=url.searchParams.get("id");
    if (offline) return socket.close();
    const upstream=cloud ? socket.connectToServer() : undefined;
    peers.set(id,socket);
    socket.onClose(()=>{
      if (peers.get(id)===socket) peers.delete(id);
      upstream?.close();
    });
    socket.onMessage(raw=>{
      const msg=JSON.parse(raw);
      if (msg.type==="HEARTBEAT") return upstream?.send(raw);
      assert.ok(["OFFER","ANSWER","CANDIDATE"].includes(msg.type));
      if (msg.type==="CANDIDATE" && !msg.payload.candidate.candidate.includes("127.0.0.1")) return;
      exchanges++;
      if (upstream) {
        assert.ok(!msg.payload?.sdp?.sdp?.includes("a=candidate:"));
        return upstream.send(raw);
      }
      const target=peers.get(msg.dst);
      if (target) target.send(JSON.stringify({...msg,src:id}));
      else if (msg.type==="OFFER") socket.send(JSON.stringify({type:"EXPIRE",src:msg.dst}));
    });
    if (!upstream) socket.send('{"type":"OPEN"}');
  });
  return page;
}
async function order(p,y) {
  await p.touchscreen.tap(195,422);
  await p.touchscreen.tap(195,y);
  await p.waitForSelector("#receipt:not([hidden])",{timeout:2500}).catch(async err=>{
    console.log("ORDER FAILED",await p.evaluate(()=>[window.testWorld?.latest,window.testWorld?.ack,window.testWorld?.rt.game.missionFrame,document.querySelector("#app").inert,document.querySelector("#message").textContent,document.querySelector("#receipt").outerHTML]));
    if (process.env.DUEL_SHOTS) await p.screenshot({path:process.env.DUEL_SHOTS+"/direct-fail.png"});
    throw err;
  });
}
try {
  const host=await mobile(),guest=await mobile();
  console.log("Signaling",cloud ? "PeerServer Cloud" : "local");
  // A local preview can return index.html with status 200 for a missing JSON file.
  // Check the actual boot requests before leaving the main menu (BUG-169).
  const nameRequests=[];
  host.on("request",r=>{
    if (r.url().endsWith("/names.json")) nameRequests.push(r.url().slice(root.length));
  });
  await host.goto(root);
  await host.waitForSelector('[data-ui-label="duel.friends"]');
  const expected=["en","zh-CN"].map(lang=>"i18n/"+lang+"/names.json")
    .filter(file=>existsSync(new URL("../public/"+file,import.meta.url)));
  assert.deepEqual(nameRequests.sort(),expected);
  await host.tap('[data-ui-label="duel.friends"]');
  await host.waitForSelector("#host");
  assert.equal(peers.size,0);
  await host.tap("#host");
  await host.waitForSelector("#room-number img");
  const invite=await host.inputValue("#invite-url");
  const code=new URL(invite).searchParams.get("room");
  assert.match(code,/^\d{6}$/);
  assert.equal(invite,root+"duel.html?room="+code);
  await guest.goto(invite+"&lang=en");
  await guest.waitForSelector("#ready:enabled");
  await guest.tap("#leave-lobby");
  await host.waitForSelector("#ready:disabled");
  await guest.fill("#room-input",code);
  await guest.tap("#join");
  await guest.tap("#ready:enabled");
  await host.waitForSelector("#room-players div:last-child.confirmed");
  await host.tap("#ready");
  for (const p of [host,guest]) {
    await p.waitForSelector("#focus");
    assert.ok(await p.evaluate(()=>rtc.some(pc=>pc.connectionState==="connected")));
  }
  assert.equal(await host.getAttribute("#seat","data-n"),"1");
  assert.equal(await guest.getAttribute("#seat","data-n"),"2");
  assert.ok(await host.evaluate(()=>!!window.testWorld && !history.state?.resume));
  assert.ok(await guest.evaluate(()=>!window.testWorld && !!history.state?.resume));
  await order(guest,326);
  await host.waitForFunction(()=>testWorld.latest[1]===1);
  console.log("PASS Pages subpath, invite, code rejoin, host-only simulation and guest order");
  await guest.reload();
  await guest.waitForSelector("#focus");
  assert.equal(await guest.getAttribute("#seat","data-n"),"2");
  assert.ok(!guest.url().includes(code));
  console.log("PASS guest reload restores original seat");
  assert.ok(exchanges>=6);
  offline=true;
  for (const ws of [...peers.values()]) await ws.close();
  await host.waitForFunction(()=>testWorld.rt.game.missionFrame>6);
  await order(host,518);
  await guest.touchscreen.tap(195,326);
  await guest.waitForSelector("#receipt:not([hidden])");
  await host.waitForFunction(()=>testWorld.ack[0]===1 && testWorld.ack[1]===2);
  // Exhaust the guest camp in the test build only. Use the real ending step.
  await host.evaluate(()=>{testWorld.rt.denseState[8537]=0;});
  await host.waitForSelector('#outcome[data-verdict="won"]');
  await guest.waitForSelector('#outcome[data-verdict="lost"]');
  await guest.tap("#replay");
  await guest.waitForSelector("#host");
  console.log("PASS disconnected signaling, two-way orders over RTC, verdict and replay");
  await guest.tap("#leave-lobby");
  await guest.waitForSelector('[data-ui-label="duel.friends"]');
  assert.deepEqual(errors,[]);
} finally {
  await Promise.all(browsers.map(browser=>browser.close()));
  await site.close();
}
