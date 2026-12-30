import assert from "node:assert/strict";

export function checkTraining(fresh) {
  const sides = [0,1];
  for (const [kind,width,skill,item] of [[1,5,1717,0],[5,6,1616,2],[9,4,7575,9]]) {
    const room = fresh(), rt = room.rt, e = rt.denseState;
    const advance = n => { for (let i=0;i<n;i++) room.step(); };
    const seq=[0,0];
    const pos = s => ({x:s?64-width-21:21,y:s?29:31});
    const train = (s,ids,train="join",where=pos(s)) => room.order(s,
      {seq:++seq[s],ids:ids.map(id=>id+s*50),train,...where});
    const get = s => room.view(s).schools[3+s*30];
    // The range extends just beyond starting vision. Send a scout before
    // placing it, rather than accepting an order into the fog.
    if (kind===5) {
      for (const s of sides) {
        assert.ok(!room.order(s,{seq:1,ids:[1+50*s],build:kind,...pos(s)}));
        assert.ok(room.order(s,{seq:++seq[s],ids:[11+50*s],x:s?41:22,y:s?33:30}));
      }
      advance(140);
    }
    for (const s of sides) {
      const pool=rt.mainArrays.aShort[s];
      pool[2]=40; pool[3]=30;
      assert.ok(room.order(s,{seq:++seq[s],ids:[1,2,3,4].map(id=>id+50*s),build:kind,...pos(s)}));
    }
    advance(10);
    for (const s of sides) assert.ok(!train(s,[5]));
    advance(3000);
    for (const s of sides) {
      assert.equal(e[8752+s*30],kind);
      assert.deepEqual(Array.from(rt.mainArrays.aShort[s].slice(2,4)),kind===9?[10,15]:[0,0]);
      assert.equal(get(s).capacity,2);
      if(kind!==9) assert.ok(!train(s,[5,6,7]));
      for (const n of [5,6,7,8]) e[6565+n+s*50]=item;
      if (kind===5) e[6565+6+s*50]=1;
      const enemy = pos(1-s), key = enemy.y*64+enemy.x;
      room.sight[s].add(key);
      assert.ok(!train(s,[5],"join",enemy));
      assert.equal(room.view(s).schools[3+30*(1-s)],undefined);
      room.sight[s].delete(key);
      const opponent = 5+50*(1-s);
      assert.ok(!room.order(s,{seq:++seq[s],ids:[opponent],train:"join",...pos(s)}));
      assert.ok(train(s,[5,6,7,8]));
      assert.ok(!train(s,[7,8]));
    }
    advance(1);
    for (const s of sides) {
      assert.equal(get(s).members.length,2);
      assert.ok(!train(s,[7]));
      assert.ok(!train(s,[5],"leave"));
    }
    advance(310);
    for (const s of sides) {
      assert.deepEqual(get(s).members.map(m=>[m.id,m.inside]),[[5+50*s,true],[6+50*s,true]]);
      assert.ok(!train(s,[7,8]));
      assert.ok(!train(s,[7],"leave"));
      assert.ok(train(s,[6],"leave"));
    }
    advance(40);
    for (const s of sides) {
      assert.deepEqual(get(s).members.map(m=>m.id),[5+50*s]);
      assert.ok(!room.view(s).indoors.includes(6+s*50));
      assert.ok(train(s,[7,8]));
    }
    advance(2300);
    for (const s of sides) {
      const base = 50*s;
      assert.deepEqual(get(s).members,[]);
      assert.equal(e[8935+s*30],0);
      for (const n of [5,7]) {
        assert.equal(e[skill+base+n],5);
        assert.equal(e[6565+base+n],item);
      }
      assert.ok(e[skill+base+6]<5 && e[skill+base+8]<5);
      assert.ok(!train(s,[5,7]));
      if (kind===9) {
        const id=5+base, x=e[id], y=e[101+id], v=room.view(s);
        for (const sign of [-1,1]) assert.ok(v.visible.includes(y*64+x+sign*8));
      }
    }
    if (kind===9) {
      // BUG-156: bypass the room's dispatch limit to exercise the door itself.
      for (const s of sides) for (const n of [8,9,10,11])
        rt.stepLegacyA2(n+50*s,-(3+30*s),{...pos(s),run:false});
      advance(2400);
      for (const s of sides) {
        assert.deepEqual(get(s).members,[]);
        assert.equal([8,9,10,11].filter(n=>e[skill+n+50*s]===5).length,2);
      }
    }
    console.log("PASS mirrored training, two places, exit, replacement, graduation",kind);
  }
}

// New room and unmodified starting inventory. Keep the camera on spawn while
// gathering the rest of the price, then scroll to the fifth construction card.
export async function checkTrainingTouch(p,other) {
  await p.page.bringToFront();
  await p.page.waitForSelector(".hud-build-button");
  await p.tap(0,2);
  await p.tap(0,4);
  await p.tap(1,-1);
  await p.tap(3,-4);
  await p.wait(v=>v?.wood>=30 && v.stone>=15,55000);
  await p.box(-1,1,1,1);
  await p.page.locator(".hud-build-button").tap();
  const card=p.page.locator('#build [data-kind="9"]');
  await card.scrollIntoViewIfNeeded();
  await card.tap();
  await p.tap(5,1);
  await p.shot("pia-preview");
  const tick=p.page.locator("#build .hud-sheet-tick");
  assert.equal(await tick.isEnabled(),true);
  await tick.tap();
  await p.wait(v=>v?.schools?.[3]?.capacity===2,70000);
  assert.deepEqual(other.last().schools,{});
  await p.tap(-1,-1);
  await p.tap(4,1);
  await p.wait(v=>v?.schools?.[3]?.members.some(m=>m.id===4 && m.canLeave),13500);
  await p.shot("pia");
  const panel=p.page.locator("#training");
  await panel.locator('[data-id="4"]').tap({timeout:3000});
  await p.wait(v=>v?.schools?.[3]?.members.length===0,4500);
  await panel.locator(".hud-sheet-close").tap();
  assert.ok(await panel.isHidden());
  console.log("PASS touch PIA construction, admission, private roster and early exit");
}
