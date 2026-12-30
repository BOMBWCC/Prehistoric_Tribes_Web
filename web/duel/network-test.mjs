import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { WebSocket } from "ws";
import { acceptsRequest,lanAddress } from "./network.mjs";
import { serve } from "./server.mjs";

const addresses={wifi:[{family:"IPv4",address:"192.168.20.33"}],vpn:[{family:"IPv4",address:"10.0.0.8"}]};
assert.equal(lanAddress("wifi",addresses),"192.168.20.33");
assert.equal(lanAddress("10.0.0.8",addresses),"10.0.0.8");
for (const addr of ["","0.0.0.0","localhost","192.168.20.34","::","example.org"])
  assert.throws(()=>lanAddress(addr,addresses));
assert.throws(()=>lanAddress("wifi",{wifi:[...addresses.wifi,...addresses.vpn]}));
const host=addresses.wifi[0].address;
const request={headers:{host:host+":5181",origin:"http://"+host+":5181"},socket:{remoteAddress:"192.168.20.40"}};
assert.ok(acceptsRequest(request,host,5181,false));
assert.ok(!acceptsRequest(request,host,5181,true));
assert.ok(!acceptsRequest({...request,headers:{host:"other.invalid:5181"}},host,5181,false));
const server=await serve({port:Number(process.env.NETWORK_TEST_PORT ?? 0),lan:process.env.DUEL_LAN,localOnly:true});
const origin=new URL(server.url).origin;
async function until(predicate) {
  const end=Date.now()+12000;
  while(!predicate()) {
    if (Date.now()>end) throw Error("Timeout "+predicate);
    await sleep(20);
  }
}

// Keep TCP ordering even when the next message samples a shorter delay.
// Intercept game messages only. WebSocket negotiation and ping/pong are untouched.
function jitter(route,destination,onPacket,closed) {
  let queue=Promise.resolve(),i=0;
  const delays=[80,180,100,240,120,160,90,210,700,80];
  route.onMessage(raw=>{
    const due=performance.now()+delays[i++%delays.length];
    // Independent timers can fire in reverse order at nearly equal deadlines.
    queue=queue.then(async()=>{
      if (closed()) return;
      const wait=due-performance.now();
      if (wait>0) await sleep(wait);
      if (closed()) return;
      onPacket(JSON.parse(raw));
      destination.send(raw);
    });
  });
}

let browser;
try {
  assert.equal((await fetch(server.url,{headers:{origin:"http://example.invalid"}})).status,403);
  await new Promise((resolve,reject)=>{
    const ws=new WebSocket(origin.replace("http:","ws:")+"/friends/create",{origin:"http://example.invalid"});
    ws.on("open",()=>{ws.terminate();reject(Error("wrong origin accepted"));});
    ws.on("error",resolve);
  });
  console.log("PASS interface selection, wrong origin HTTP and WebSocket rejected");
  browser=await chromium.launch({channel:"chrome"});
  const errors=[],samples=[],restores=[],commands=new Map();
  const mobile=()=>browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2});
  const a=await mobile(),b=await mobile();
  for (const p of [a,b]) p.on("pageerror",e=>errors.push(e.message));
  let hostFrame=0, last, disconnect, downAt;
  a.on("websocket",ws=>ws.on("framereceived",({payload})=>{
    const packet=JSON.parse(payload);
    if (packet.frame!==undefined) hostFrame=packet.frame;
  }));
  await b.routeWebSocket(/\/friends\//,route=>{
    const upstream=route.connectToServer();
    let closed=false;
    const dropped=()=>closed;
    const close=async()=>{
      closed=true;
      downAt=performance.now();
      await Promise.all([upstream.close({code:4010}),route.close({code:4010})]);
    };
    disconnect=close;
    jitter(route,upstream,p=>{
      if (p.seq) commands.set(p.seq,(commands.get(p.seq)??0)+1);
    },dropped);
    jitter(upstream,route,p=>{
      if (p.rejected) errors.push("order rejected");
      if (p.frame===undefined) return;
      if (p.base!==undefined) assert.equal(p.base,last?.frame);
      p=server.decodeView(p,last);
      if (p.frame<(last?.frame??0) || p.seat!==1 || p.actors.some(v=>!!v.cargo!==(v.id>50))) errors.push("wrong view");
      if (p.accepted!==undefined) restores.push(Math.round(performance.now()-downAt));
      last=p;
    },dropped);
  });
  await a.goto(server.url+"?friends");
  await a.tap("#host");
  await a.waitForSelector("#room-number img");
  const invite=await a.inputValue("#invite-url");
  assert.equal(new URL(invite).origin,origin);
  await b.goto(invite+"&lang=en");
  await b.waitForSelector("#ready:enabled");
  await b.tap("#ready");
  await a.waitForSelector("#room-players div:last-child.confirmed");
  await a.tap("#ready");
  await b.waitForSelector("#focus");
  // Pick the chief to stop auto-follow, then repeatedly dispatch to the same tree.
  await b.touchscreen.tap(195,422);
  for (let seq=1;seq<=12;seq++) {
    const start=performance.now();
    await b.touchscreen.tap(195,422-4*24);
    try { await until(()=>last?.ack===seq); }
    catch (e) {
      console.error({seq,ack:last?.ack,commands:[...commands],errors,chief:last?.actors?.[0]?.fields.slice(0,2)});
      if (process.env.DUEL_SHOTS) await b.screenshot({path:process.env.DUEL_SHOTS+"/net-failed.png",scale:"css"});
      throw e;
    }
    samples.push(Math.round(performance.now()-start));
    if (seq%4===0) {
      const frame=hostFrame;
      await disconnect();
      await until(()=>restores.length===seq/4);
      await b.waitForSelector("#room-net",{state:"hidden"});
      assert.equal(last.ack,seq);
      assert.ok(hostFrame>frame);
      assert.ok(!await b.locator("#app").evaluate(el=>el.inert));
    }
  }
  assert.deepEqual([...commands],Array.from({length:12},(_,i)=>[i+1,1]));
  assert.deepEqual(errors,[]);
  console.log("PASS delayed orders ms",JSON.stringify(samples),"reconnect ms",JSON.stringify(restores));
  await a.tap("#room-exit");
  await a.tap("#leave-match");
  await b.waitForSelector("#friends-entry");
} finally {
  await browser?.close();
  await server.close();
}
