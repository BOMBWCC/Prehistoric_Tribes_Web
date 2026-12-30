import assert from "node:assert/strict";
import { serve } from "./server.mjs";

// Compare independent JSON round trips with the authoritative, filtered view.
// Check older frames too: patching in place would hide damage and lost workers.
const service=await serve({port:Number(process.env.WIRE_TEST_PORT ?? 0)});
const {fresh,encodeView,decodeView}=service;
const stats={frames:0,unchanged:0,changed:0,full:0,raw:0,wire:0};
let injured=0,cargo=0,departures=0,entrances=0;
function compare(game) {
  const source=[],reader=[],history=[];
  return (reset=false)=>{
    for (const seat of [0,1]) {
      const expected=game.view(seat,reset);
      const data=JSON.stringify(encodeView(expected,reset ? undefined : source[seat]));
      const packet=JSON.parse(data);
      const full=JSON.stringify(expected);
      stats.raw+=Buffer.byteLength(full);
      stats.wire+=Buffer.byteLength(data);
      stats.frames++;
      if (reset || !source[seat]) {
        assert.ok(Array.isArray(packet.visible) && Array.isArray(packet.actors));
        assert.equal(packet.base,undefined);
        stats.full++;
      } else {
        assert.equal(packet.base,source[seat].frame);
        if (packet.actors) {
          departures+=packet.actors.left.length;
          entrances+=packet.actors.joined.length;
          for (const [id,mask] of packet.actors.updates) {
            if (mask & (1<<13)) injured++;
            if (mask >>> 15) {
              cargo++;
              assert.equal(id>50,seat===1);
            }
            assert.ok(expected.actors.some(a=>a.id===id));
          }
        }
        if (!packet.visible) stats.unchanged++;
        else stats.changed++;
        assert.throws(()=>decodeView(packet),/baseline/);
        assert.throws(()=>decodeView(packet,{...reader[seat],frame:packet.base-1}),/baseline/);
      }
      const next=decodeView(packet,reader[seat]);
      if (reader[seat]) assert.equal(JSON.stringify(reader[seat]),history[seat]);
      assert.deepEqual(new Set(next.visible),game.rt.duel.visible[seat]);
      assert.equal(next.visible.length,expected.visible.length);
      assert.deepEqual({...next,visible:expected.visible},JSON.parse(full));
      for (const {id,cargo,fields:[x,y]} of next.actors) {
        assert.equal(!!cargo,(id>50)===(seat===1));
        assert.ok(next.visible.includes(y*64+x));
      }
      source[seat]=expected;
      reader[seat]=next;
      history[seat]=JSON.stringify(next);
    }
    return reader;
  };
}

try {
  for (const stride of [1,4]) {
    const game=fresh(),check=compare(game);
    let seq=0;
    const initial=check();
    assert.throws(()=>encodeView(initial[0],initial[1]),/seats/);
    for (const x of [23,28,30,25,20,18]) {
      seq++;
      for (const seat of [0,1]) assert.ok(game.order(seat,{seq,ids:[1+50*seat],x:seat?63-x:x,y:seat?31:32}));
      let views;
      for (let i=1;i<=120;i++) {
        game.step();
        if (i%stride===0) views=check(i===60);
      }
      for (const v of views) assert.equal(v.actors.length,x===30?12:11);
    }
    // Simulate a real gap, with no intermediate view reads.
    for (const seat of [0,1])
      assert.ok(game.order(seat,{seq:7,ids:[2,3,4].map(i=>i+50*seat),x:seat?45:18,y:seat?27:36}));
    for (let i=0;i<130;i++) game.step();
    check(true);
    for (let i=0;i<400;i++) {
      game.step();
      if (i%stride===0) check();
    }
  }
  // The same records go indoors, then return with new poses and changed cargo.
  const site=fresh(), siteCheck=compare(site);
  siteCheck();
  for (const seat of [0,1]) assert.ok(site.order(seat,{seq:1,ids:[1,2,3,4].map(id=>id+50*seat),
    build:2,x:seat?41:21,y:seat?30:32}));
  const inside=new Set(), outside=new Set();
  for(let i=0;i<900;i++) {
    site.step();
    const views=siteCheck(i===360);
    for (const v of views) {
      for (const id of v.indoors) inside.add(id);
      for (const actor of v.actors) if (inside.has(actor.id)) outside.add(actor.id);
    }
  }
  assert.ok(inside.size>0 && outside.size>0);
  const fight=fresh(),checkFight=compare(fight),rt=fight.rt,e=rt.denseState;
  for (const [id,x,y] of [[1,30,32],[51,33,31]]) {
    rt.gridC[e[101+id]][e[id]]=0;
    rt.gridC[y][x]=id;
    e[id]=x;
    e[101+id]=y;
    e[6565+id]=2;
  }
  fight.reveal();
  checkFight();
  assert.ok(fight.order(0,{seq:1,ids:[1],x:33,y:31,attack:51}));
  assert.ok(fight.order(1,{seq:1,ids:[51],x:30,y:32,attack:1}));
  let casualty;
  for (let i=0;i<1000;i++) {
    fight.step();
    const views=checkFight();
    casualty=[1,51].find(id=>e[1919+id]<=0);
    if (casualty) {
      for(const v of views) assert.ok(!v.actors.some(a=>a.id===casualty));
      break;
    }
  }
  assert.ok(casualty && injured && cargo && entrances && departures);
  console.log("PASS actor changes",JSON.stringify({injured,cargo,entrances,departures,returned:outside.size}));
  assert.ok(stats.changed && stats.unchanged && stats.wire<stats.raw);
  console.log("PASS paired scout encounter, fog, separation, snapshots and harvest",JSON.stringify(stats));
} finally {
  await service.close();
}
