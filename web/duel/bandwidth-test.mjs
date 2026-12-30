// Limit guest game payloads after the opening snapshot. The sender's OS buffers
// are empty here, just as when a bottleneck is farther along the network path.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { serve } from "./server.mjs";

async function until(predicate,ms=10000) {
  const end=performance.now()+ms;
  while (!predicate()) {
    if (performance.now()>end) throw Error("Timeout "+predicate);
    await sleep(10);
  }
}

function throttle() {
  let rate=6000, last=performance.now(), peak=0, bytes=0, peakBytes=0;
  const queue=[];
  function flush() {
    const now=performance.now();
    let budget=(now-last)*rate/1000;
    last=now;
    // No accumulated credit while idle. Always finish the head packet first.
    while (queue.length && budget>0) {
      const item=queue[0], sent=Math.min(item.remaining,budget);
      item.remaining-=sent;
      budget-=sent;
      bytes-=sent;
      if (item.remaining) break;
      queue.shift();
      item.deliver();
    }
  }
  const timer=setInterval(flush,5);
  return {
    push(raw,deliver) {
      flush();
      const remaining=Buffer.byteLength(raw);
      queue.push({remaining,deliver});
      bytes+=remaining;
      peak=Math.max(peak,queue.length);
      peakBytes=Math.max(peakBytes,Math.ceil(bytes));
    },
    limit(n) { flush(); rate=n; },
    stats() { return {peak,peakBytes}; },
    stop() { clearInterval(timer); },
  };
}

const server=await serve({port:Number(process.env.BANDWIDTH_TEST_PORT ?? 0)});
let browser;
const link=throttle();
try {
  browser=await chromium.launch({channel:"chrome"});
  const mobile=()=>browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2});
  const a=await mobile(),b=await mobile(),errors=[];
  for (const page of [a,b]) page.on("pageerror",e=>errors.push(e.message));
  let host=0,last,peakLag=0,skips=0,connections=0,limited=false;
  const starts=[],times=[],processed=[],orders=[],sent=new Map();
  a.on("websocket",ws=>ws.on("framereceived",({payload})=>{
    const p=JSON.parse(payload);
    if (p.frame===undefined) return;
    host=p.frame;
    if (limited) peakLag=Math.max(peakLag,host-last.frame);
  }));
  await b.routeWebSocket(/\/friends\//,route=>{
    connections++;
    const upstream=route.connectToServer();
    route.onMessage(raw=>{
      const p=JSON.parse(raw);
      if (p.seq) orders.push(p.seq);
      if (p.seen!==undefined) {
        const ack=sent.get(p.seen);
        assert.ok(sent.delete(p.seen));
        if (ack && processed[ack-1]===undefined)
          processed[ack-1]=Math.round(performance.now()-starts[ack-1]);
      }
      upstream.send(raw);
    });
    upstream.onMessage(raw=>{
      const p=JSON.parse(raw);
      assert.ok(!p.rejected);
      if (p.frame===undefined || p.frame===0) {
        if (p.frame===0) {
          sent.set(p.frame,p.ack);
          last=server.decodeView(p);
        }
        return route.send(raw);
      }
      link.push(raw,()=>{
        assert.equal(p.base,last.frame);
        if (p.frame>p.base+1) skips++;
        last=server.decodeView(p,last);
        assert.equal(last.seat,1);
        for (const actor of last.actors) {
          assert.equal(!!actor.cargo,actor.id>50);
          assert.ok(last.visible.includes(actor.fields[1]*64+actor.fields[0]));
        }
        sent.set(p.frame,p.ack);
        if (p.ack && times[p.ack-1]===undefined) times[p.ack-1]=Math.round(performance.now()-starts[p.ack-1]);
        route.send(raw);
      });
    });
  });
  await a.goto(server.url+"?friends");
  await a.tap("#host");
  await a.waitForSelector("#room-number img");
  await b.goto(await a.inputValue("#invite-url"));
  await b.tap("#ready:enabled");
  await a.waitForSelector("#room-players div:last-child.confirmed");
  await a.tap("#ready");
  await b.waitForSelector("#focus");
  await b.touchscreen.tap(195,422);
  async function order() {
    starts.push(performance.now());
    await b.touchscreen.tap(195,422-4*24);
    await until(()=>orders.length===starts.length);
  }
  await order();
  await until(()=>last.ack===1);
  const first=host;
  limited=true;
  link.limit(1250);
  const start=performance.now();
  for (let i=0;i<5;i++) {
    await sleep(start+600+i*2400-performance.now());
    await order();
  }
  await sleep(start+12000-performance.now());
  const end=performance.now(),hostSteps=host-first,lag=host-last.frame;
  link.limit(12000);
  await until(()=>host-last.frame<=1 && last.ack===6);
  const recoveryMs=Math.round(performance.now()-end);
  limited=false;
  await order();
  await until(()=>last.ack===7 && processed[6]!==undefined);
  const stats={hostSteps,peakLag,lag,recoveryMs,skips,...link.stats(),orderMs:times,appliedMs:processed};
  console.log("LIMIT",JSON.stringify(stats));
  assert.deepEqual(orders,[1,2,3,4,5,6,7]);
  assert.equal(times.filter(Number.isFinite).length,7);
  assert.equal(processed.filter(Number.isFinite).length,7);
  assert.equal(connections,1);
  assert.ok(hostSteps>=80);
  assert.deepEqual(errors,[]);
  assert.ok(stats.peak<=3);
  assert.ok(skips>0 && peakLag<24);
  assert.ok(recoveryMs<1200 && processed.every(ms=>ms<2500));
  console.log("PASS guest download limit, host progression, recovery and touch orders");

  // Reload with the same seat credential. Even the opening map can take
  // longer than the normal silence timeout on a very slow downstream link.
  link.stop();
  const slow=throttle();
  slow.limit(650);
  let tries=0,restored,received=0,started=0,bytes=0,applied=false;
  try {
    await b.routeWebSocket(/\/friends\/resume$/,route=>{
      tries++;
      if (tries>1) return route.close({code:4004});
      const upstream=route.connectToServer();
      started=performance.now();
      route.onMessage(raw=>{
        const p=JSON.parse(raw);
        if (restored && p.seen===restored.frame) applied=true;
        upstream.send(raw);
      });
      upstream.onMessage(raw=>{
        const p=JSON.parse(raw);
        if (p.accepted!==undefined) bytes=Buffer.byteLength(raw);
        slow.push(raw,()=>{
          if (p.accepted!==undefined) {
            received=performance.now()-started;
            restored=server.decodeView(p);
            slow.limit(12000);
          }
          route.send(raw);
        });
      });
    });
    await b.reload();
    await until(()=>tries>1 || applied,20000);
    console.log("RESUME",{tries,bytes,ms:Math.round(received),applied});
    assert.equal(tries,1);
    assert.ok(received>6000 && applied);
    assert.equal(restored.seat,1);
    assert.equal(restored.ack,7);
    assert.ok(restored.terrain.length>=restored.visible.length);
    await b.waitForSelector("#room-net",{state:"hidden"});
    assert.ok(!await b.locator("#app").evaluate(el=>el.inert));
    assert.deepEqual(errors,[]);
    console.log("PASS slow resume beyond normal silence timeout");
  } finally {
    slow.stop();
  }
} finally {
  link.stop();
  await browser?.close();
  await server.close();
}
