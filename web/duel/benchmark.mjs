// Loopback baseline, no browser. Run the players in a different process so
// their heap and JSON decoding do not count against the server.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";

const round=x=>Math.round(x*100)/100;
function distribution(values) {
  assert.ok(values.length);
  values.sort((a,b)=>a-b);
  return {n:values.length,median:round(values[Math.ceil(.5*values.length)-1]),
    p95:round(values[Math.ceil(.95*values.length)-1]),max:round(values.at(-1))};
}

async function clients(port) {
  const origin="http://127.0.0.1:"+port;
  const peers=[];
  let sample,latency=[],up=0,down=0,fields;
  async function player(code="create") {
    const ws=new WebSocket("ws://127.0.0.1:"+port+"/friends/"+code,{origin});
    const p={ws,seq:0,pending:new Map()};
    peers.push(p);
    ws.on("message",raw=>{
      const packet=JSON.parse(raw);
      p.last=packet;
      assert.ok(!packet.rejected);
      if (packet.lobby) return;
      const seen=JSON.stringify({seen:packet.frame});
      ws.send(seen);
      if (sample) {
        down+=raw.length;
        up+=Buffer.byteLength(seen);
        for (const name of Object.keys(fields)) {
          if (packet[name]!==undefined) fields[name]+=Buffer.byteLength(JSON.stringify(packet[name]));
        }
      }
      if (p.pending.has(packet.ack)) {
        if (sample) latency.push(performance.now()-p.pending.get(packet.ack));
        p.pending.delete(packet.ack);
      }
    });
    await once(ws,"message");
    return p;
  }
  for (const rooms of [1,4,8]) {
    while (peers.length<rooms*2) {
      const a=await player(), b=await player(a.last.code);
      while (a.last.count!==2) await once(a.ws,"message");
      for (const p of [a,b]) p.ws.send(JSON.stringify({revision:p.last.revision,ready:true,flow:true}));
      while (b.last.frame===undefined) await once(b.ws,"message");
    }
    await sleep(1500);
    up=down=0;
    fields={visible:0,actors:0,buildings:0,terrain:0};
    latency=[];
    sample=true;
    const start=performance.now();
    process.send({start:rooms});
    for (let i=0;i<12;i++) {
      for (const p of peers) {
        const side=p.last.seat, seq=++p.seq;
        const msg=JSON.stringify({seq,ids:[2,3,4].map(id=>id+50*side),x:side?45:18,y:side?27:36});
        p.pending.set(seq,performance.now());
        p.ws.send(msg);
        up+=Buffer.byteLength(msg);
      }
      await sleep(1000);
    }
    const elapsed=(performance.now()-start)/1000;
    sample=false;
    assert.equal(latency.length,12*peers.length);
    const rate=bytes=>round(bytes/elapsed/peers.length);
    process.send({rooms,seconds:round(elapsed),ackMs:distribution(latency),
      bytesPerPlayerSec:{up:rate(up),down:rate(down)},
      percentOfDown:Object.fromEntries(Object.entries(fields).map(([k,n])=>[k,round(100*n/down)]))});
  }
  for (const p of peers) p.ws.close(4000,"leave");
  process.disconnect();
}

if (process.send && process.argv[2]==="--players") {
  await clients(Number(process.argv[3]));
} else {
  const { serve }=await import("./server.mjs");
  let step=[],total=[],cpu;
  const server=await serve({port:Number(process.env.DUEL_BENCH_PORT ?? 0),onTick:(ms,all)=>{step.push(ms);total.push(all);}});
  try {
    function memory() {
      global.gc();
      const {rss,heapUsed}=process.memoryUsage();
      return {rssMiB:round(rss/1048576),heapMiB:round(heapUsed/1048576)};
    }
    console.log("idle",JSON.stringify(memory()));
    const players=fork(fileURLToPath(import.meta.url),["--players",new URL(server.url).port],{execArgv:[]});
    players.on("message",m=>{
      if (m.start) {
        step=[]; total=[]; cpu=process.cpuUsage();
        return;
      }
      const used=process.cpuUsage(cpu);
      console.log(JSON.stringify({...m,stepMs:distribution(step),withSendMs:distribution(total),
        cpuPercent:round((used.user+used.system)/10000/m.seconds),...memory()}));
    });
    const [code]=await once(players,"exit");
    assert.equal(code,0);
  } finally {
    await server.close();
  }
}
