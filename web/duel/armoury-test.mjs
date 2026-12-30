import assert from "node:assert/strict";

export function checkArmoury(fresh) {
  const room = fresh(), e = room.rt.denseState, pools = room.rt.mainArrays.aShort;
  const advance = n => { for(let i=0; i<n; i++) room.step(); };
  const sides = [0,1], seq = [1,1];
  const order = (s,action,code,ids=[],b=(action==="equip" ? 1 : 3)+30*s) =>
    room.order(s,{seq:++seq[s],ids,x:e[8383+b],y:e[8444+b],arms:{action,code}});
  for (const s of sides) {
    assert.ok(room.order(s,{seq:1,ids:[1+50*s,2+50*s],x:s?40:21,y:s?30:32,build:0}));
    assert.ok(!order(s,"equip",0,[4+50*s]));
  }
  advance(610);
  for (const s of sides) {
    const worker = 4+50*s, code = 2*s;
    for (const invalid of [1,3,6,-1,"2",null,10,11]) assert.ok(!order(s,"add",invalid));
    assert.ok(!order(s,"add",code,[],1+30*s));
    assert.ok(!order(s,"remove",code));
    assert.ok(!order(s,"staff",undefined,[4+50*(1-s)]));
    for(let i=0;i<9;i++) assert.ok(order(s,"add",code));
    assert.ok(!order(s,"add",code));
    for(let i=0;i<8;i++) assert.ok(order(s,"remove",code));
    assert.ok(order(s,"staff",undefined,[worker,worker+1]));
    assert.ok(!order(s,"staff",undefined,[worker+1]));
  }
  advance(250);
  for (const s of sides) {
    const view = room.view(s), f = view.armouries[3+30*s];
    assert.equal(f.worker,4+50*s);
    assert.equal(f.busy,-1);
    assert.deepEqual(f.counts,s ? [0,0,1] : [1,0,0]);
    assert.deepEqual(view.weapons,[0,0,0]);
    assert.deepEqual([view.wood,view.stone],[0,0]);
    assert.ok(!order(s,"staff",undefined,[7+50*s]));
    // Even if a scout sees the other forge, its worker and orders stay private.
    const other = 3+30*(1-s), key = e[8383+other] + 64*e[8444+other];
    room.sight[s].add(key);
    assert.equal(room.view(s).armouries[other],undefined);
    assert.equal(room.view(s).buildings.find(b=>b[0]===other)[7],0);
    assert.ok(!order(s,"add",0,[],other));
    assert.ok(!order(s,"staff",undefined,[7+50*s],other));
    room.sight[s].delete(key);
    pools[s][2]=10;
    pools[s][3]=2;
  }
  advance(50);
  for (const s of sides) {
    assert.equal(room.view(s).armouries[3+30*s].busy,2*s);
    assert.ok(!order(s,"remove",2*s));
    assert.ok(!order(s,"release",undefined,[4+50*s]));
    assert.ok(order(s,"add",2*s));
    assert.ok(order(s,"remove",2*s));
    assert.deepEqual(room.view(s).weapons,[0,0,0]);
  }
  advance(900);
  for (const s of sides) {
    const v=room.view(s);
    assert.deepEqual([v.wood,v.stone,v.bones],[5,s?0:2,5]);
    assert.deepEqual(v.weapons,s?[0,0,1]:[1,0,0]);
    assert.deepEqual(v.armouries[3+30*s].counts,[0,0,0]);
    assert.ok(!order(s,"release",undefined,[5+50*s]));
    assert.ok(order(s,"release",undefined,[4+50*s]));
    const group=[3,5,6].map(id=>id+50*s);
    assert.ok(!order(s,"equip",2-2*s,group));
    assert.ok(order(s,"equip",2*s,group));
    assert.equal(pools[s][5+2*s],1);
  }
  advance(220);
  for (const s of sides) {
    const v=room.view(s);
    assert.deepEqual(v.weapons,[0,0,0]);
    assert.equal(v.armouries[3+30*s].worker,0);
    assert.ok(!v.indoors.includes(4+50*s));
    const hands = [3,5,6].map(n=>e[6565+50*s+n]).sort();
    assert.deepEqual(hands,[2*s,9,9]);
    for(const n of [3,5,6]) assert.ok(![44,46].includes(e[2828+50*s+n]));
    assert.ok(!order(s,"equip",2*s,[4+50*s]));
  }
  for (const [x,y,slot] of [[18,36,2],[21,28,3]]) {
    const work=fresh(), pools=work.rt.mainArrays.aShort;
    for(const side of sides) {
      const id=1+side*50;
      pools[side][7]=1;
      assert.ok(work.order(side,{seq:1,ids:[id],x:side?63-x:x,y:side?63-y:y}));
    }
    for(let i=0;i<32;i++) work.step();
    for(const side of sides) {
      const id=1+side*50, [, ,x,y]=work.view(side).buildings[0];
      assert.ok(work.order(side,{seq:2,ids:[id],x,y,arms:{action:"equip",code:2}}));
    }
    for(let i=0;i<800;i++) work.step();
    for(const side of sides) {
      assert.equal(pools[side][7],0);
      assert.equal(work.rt.denseState[6565+1+50*side],2);
      assert.ok(pools[side][slot] > (slot===2 ? 20 : 10));
    }
  }
  console.log("PASS both seats resume logging and mining after pickup");
  console.log("PASS private armoury orders, bounds, worker, shortage, production, delivery and limited stock");
}

export async function checkWeaponTouch(first,second) {
  // The construction preview leaves both cameras fixed on the spawn.
  await second.page.bringToFront();
  const panel = second.page.locator("#weapons");
  await second.tap(1,1); // villager 54
  await second.tap(-4,0);
  await panel.locator(".staff").tap({timeout:3500});
  await second.wait(v=>v?.armouries?.[33]?.worker===54,4000);
  const club=panel.locator('[data-code="0"]');
  await club.tap();
  await club.tap();
  await second.wait(v=>v?.armouries?.[33]?.counts[0]===2,4000);
  await panel.locator(".reduce:visible").tap();
  await second.wait(v=>v?.armouries?.[33]?.counts[0]===1,4000);
  await second.shot("forge");
  await panel.locator(".hud-sheet-close").tap();
  await second.tap(0,-2);
  await second.tap(0,-4);
  await second.wait(v=>v?.weapons?.[0]===1,48000);
  await second.tap(-1,-1); // villager 53
  await second.tap(4,0);
  await second.shot("store");
  await club.tap({timeout:3500});
  await second.wait(v=>v?.actors?.some(a=>a.id===53 && a.fields[10]===0),8500);
  assert.equal(second.last().weapons[0],0);
  assert.equal(await second.page.locator("#focus .held").getAttribute("data-item"),"club");
  await second.shot("equipped");
  assert.equal(first.last().weapons[0],0);
  await first.page.bringToFront();
  await first.tap(1,1);
  await first.tap(-4,0);
  await first.page.locator('#weapons [data-code="1"]').tap({timeout:3500});
  await first.wait(v=>v?.actors?.some(a=>a.id===3 && a.fields[10]===1),8500);
  assert.equal(first.last().stone,0);
  console.log("PASS touch staff, edit, chop, deliver, equip club and issue five stones in opposite seats");
}

// Continue from each freshly built mirrored pair. Restock both sides in the
// fixture to isolate production from chopping and mining. The touch test uses
// real woodcutters instead.
export function checkSpearDeliveries(room,x,y) {
  const [a,b] = room.rt.mainArrays.aShort;
  for(let i=0;i<50;i++) room.step();
  for (const seat of [0,1]) {
    const pool = seat ? b : a;
    pool[2]=10;
    pool[3]=4;
    const pos = {x:seat ? 61-x : x, y:seat ? 62-y : y};
    for(const seq of [2,3]) assert.ok(room.order(seat,{...pos,seq,ids:[],arms:{action:"add",code:2}}));
    assert.ok(room.order(seat,{...pos,seq:4,ids:[seat?54:4],arms:{action:"staff"}}));
  }
  for(let step=1;step<=2000;step++) {
    room.step();
    if (a[2]!==b[2] || a[3]!==b[3] || a[7]!==b[7]) assert.fail(`forge ${x},${y} differs at step ${step}`);
    if (a[7]===2) break;
  }
  assert.deepEqual([a[2],a[3],a[7]],[0,0,2],`forge ${x},${y}`);
}
