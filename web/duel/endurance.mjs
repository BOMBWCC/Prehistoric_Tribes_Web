// Accelerated simulation and both filtered streams, without browser rendering or
// network waits. Wall time per tick includes encoding, excludes client checks.
import assert from "node:assert/strict";
import { serve } from "./server.mjs";

const server=await serve({port:Number(process.env.ENDURANCE_PORT ?? 0)});
const {fresh,encodeView,decodeView}=server;
const round=n=>Math.round(n*100)/100;
function memory() {
  global.gc();
  const {heapUsed,arrayBuffers,rss}=process.memoryUsage();
  return [heapUsed,arrayBuffers,rss].map(n=>round(n/1048576));
}
function measure() {
  const times=[];
  let bytes=0,raw=0;
  return {
    observe(ms,payload,full) {
      times.push(ms);
      bytes+=payload;
      raw+=full;
    },
    report() {
      times.sort((a,b)=>a-b);
      const count=times.length;
      const out={steps:count,p95:round(times[Math.ceil(.95*count)-1]),max:round(times.at(-1)),
        bytesPerPlayerSec:round(bytes/(count*2*.12)),savedPercent:round((1-bytes/raw)*100)};
      times.length=bytes=raw=0;
      return out;
    },
  };
}
function stream(game,stats) {
  const previous=[],client=[];
  return (snapshot=false)=>{
    const start=performance.now();
    game.step();
    const views=[game.view(0,snapshot),game.view(1,snapshot)];
    const encoded=views.map((v,s)=>JSON.stringify(encodeView(v,snapshot?undefined:previous[s])));
    const elapsed=performance.now()-start;
    let raw=0,bytes=0;
    for (const s of [0,1]) {
      const v=views[s], reconstructed=decodeView(JSON.parse(encoded[s]),client[s]);
      previous[s]=v;
      client[s]=reconstructed;
      assert.equal(reconstructed.visible.length,v.visible.length);
      for (const k of reconstructed.visible) assert.ok(game.rt.duel.visible[s].has(k));
      assert.equal(JSON.stringify(reconstructed.actors),JSON.stringify(v.actors));
      bytes+=Buffer.byteLength(encoded[s]);
      raw+=Buffer.byteLength(JSON.stringify(v));
    }
    stats.observe(elapsed,bytes,raw);
  };
}

function longGame() {
  const game=fresh(),stats=measure(),advance=stream(game,stats);
  let seq=0;
  for (let i=1;i<=36000;i++) {
    if (i%500===1) {
      seq++;
      for (const seat of [0,1]) {
        const turn=n=>seat?63-n:n;
        // Pick a currently empty tile at home so dispatch remains active even
        // after the original grove has been harvested.
        const rt=game.rt;
        const ids=Array.from({length:11},(_,n)=>1+n+50*seat).filter(id=>game.active(id)).slice(0,3);
        if (!ids.length) continue;
        const x=[18,20,22,19,21].map(n=>turn(n)).find(n=>rt.gridC[turn(32)][n]===0 &&
          rt.duel.visible[seat].has(turn(32)*64+n));
        if (!game.order(seat,{seq,ids,x,y:turn(32)})) {
          const {actors,indoors}=game.view(seat);
          console.log("order failed",JSON.stringify({i,seat,seq,x,ids,indoors,actors:actors.map(a=>[a.id,a.fields[0],a.fields[1],a.fields[6],a.fields[13]])}));
          throw Error("dispatch failed");
        }
        if (i===1) assert.ok(game.order(seat,{seq:2,ids:[7,8,9].map(n=>n+50*seat),x:turn(18),y:turn(36)}));
      }
      if (i===1) seq++;
    }
    advance(i%1000===0);
    assert.equal(game.rt.game.missionFrame,i);
    const e=game.rt.denseState;
    if ((i>=24000 && i%1000===0) || game.finished) {
      const people=[0,50].map(base=>Array.from({length:11},(_,n)=>base+1+n));
      const alive=people.map(ids=>ids.filter(id=>e[1919+id]>0).length);
      const ages=people.map(ids=>Math.max(...ids.map(id=>e[1414+id])));
      console.log("POP",i,"alive",alive,"max age",ages,"camps",e[8507],e[8537]);
      if (!alive[0] && !alive[1]) assert.ok(game.finished);
    }
    if (i%6000===0 || game.finished) console.log("LONG",i,JSON.stringify(stats.report()),"MiB heap/buffers/rss",memory());
    if (game.finished) break;
  }
  const end=game.view(0);
  assert.equal(end.result?.winner,"draw");
  assert.deepEqual(end.result.tribes.map(t=>[t.villagers,t.camp]),[[0,120],[0,120]]);
  assert.deepEqual(game.view(1).result,end.result);
  for (let i=end.frame;i<36000;i++) game.step();
  assert.equal(game.view(0).frame,end.frame);
  console.log("PASS natural draw and frozen result",end.frame);
}

function battles() {
  const stats=measure();
  let deaths=0,attacks=0;
  for (let n=0;n<16;n++) {
    const game=fresh(), advance=stream(game,stats),rt=game.rt,e=rt.denseState;
    // Two facing lines, 11 matched targets per side, all in view.
    for (const seat of [0,1]) for(let i=0;i<11;i++) {
      const id=1+50*seat+i,x=seat?32:31,y=26+i;
      assert.equal(rt.gridC[y][x],0);
      rt.gridC[e[101+id]][e[id]]=0;
      rt.gridC[y][x]=id;
      e[id]=x;
      e[101+id]=y;
      e[6565+id]=[0,1,2,9][(i+n)%4];
    }
    game.reveal();
    for (const seat of [0,1]) for(let i=0;i<11;i++) {
      assert.ok(game.order(seat,{seq:i+1,ids:[1+i+50*seat],x:seat?31:32,y:26+i,attack:51+i-50*seat}));
      attacks++;
    }
    for (let i=0;i<320;i++) advance(i===80);
    for (const seat of [0,1]) for(let i=0;i<11;i++) if (e[1919+1+i+seat*50]<=0) deaths++;
  }
  assert.ok(deaths>=16);
  console.log("BATTLE",{attacks,deaths},JSON.stringify(stats.report()),"MiB heap/buffers/rss",memory());
}
try {
  longGame();
  battles();
} finally {
  await server.close();
}
