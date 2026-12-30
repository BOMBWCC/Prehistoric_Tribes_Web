import assert from "node:assert/strict";

// Place a spearman at one or both camps and let the original strike land.
// No client command can set up this fixture or set the winner.
export function lastHit(room,winner) {
  const rt=room.rt, e=rt.denseState;
  for (const seat of [0,1]) {
    if (winner!=="draw" && winner!==seat) continue;
    const id=1+50*seat, camp=seat?2:32;
    const turn=x=>seat?x:63-x;
    const x=turn(15),y=turn(26);
    assert.equal(rt.gridC[y][x],0);
    rt.gridC[e[101+id]][e[id]]=0;
    rt.gridC[y][x]=id;
    e[id]=x;
    e[101+id]=y;
    e[6565+id]=2;
    e[8505+camp]=1;
    room.reveal();
    assert.ok(room.order(seat,{seq:1,x:turn(16),y,attack:-camp,ids:[id]}));
  }
}

// Full campaign-free opening. All supplies, weapons and damage go through
// normal room orders, with no fixture writes or extra sight.
function checkRaid(fresh,seat) {
  const room=fresh(), turn=x=>seat?63-x:x;
  let seq=0;
  const order=(ids,x,y,extra={})=>{
    assert.ok(room.order(seat,{seq:++seq,ids:ids.map(id=>id+50*seat),x:turn(x),y:turn(y),...extra}));
  };
  const wait=n=>{for (let i=0;i<n && !room.finished;i++) room.step();};
  order([1,2],seat?23:21,seat?33:32,{build:0});
  order([7,8,9],18,36);
  order([5],21,28);
  wait(850);
  const forge=(ids,action)=>order(ids,21,32,{arms:{action,code:2}});
  forge([4],"staff");
  const squad=[1,2,3,4,6,10,11];
  for (const _ of squad) forge([],"add");
  wait(4000);
  assert.equal(room.view(seat).weapons[2],7);
  forge([4],"release");
  wait(70);
  order(squad,13,31,{arms:{action:"equip",code:2}});
  wait(340);
  for (const x of [23,26,30,34,38,40]) {
    order([1],x,x===23?31:32);
    wait(170);
  }
  const camp=seat?2:32;
  assert.equal(room.view(seat).buildings.find(b=>b[0]===camp)[4],120);
  order(squad,44,35,{attack:-camp});
  wait(2600);
  const {frame,result}=room.view(seat);
  assert.equal(result?.winner,seat);
  assert.equal(result.tribes[seat].buildings,3);
  assert.equal(result.tribes[1-seat].camp,0);
  assert.deepEqual(room.view(1-seat).result,result);
  console.log("PASS full raid from original stocks",seat,frame);
}

export function checkResults(fresh) {
  for (const seat of [0,1]) checkRaid(fresh,seat);
  for (const winner of [0,1,"draw"]) {
    const room=fresh();
    lastHit(room,winner);
    for (let i=0;i<5;i++) {
      room.step();
      for (const seat of [0,1]) assert.ok(!("result" in room.view(seat)));
    }
    room.step();
    assert.ok(room.finished);
    const first=room.view(0), second=room.view(1);
    assert.equal(first.frame,6);
    assert.deepEqual(first.result,second.result);
    assert.equal(first.result.winner,winner);
    for (const seat of [0,1]) {
      assert.deepEqual(first.result.tribes[seat],{
        camp:seat===winner?120:0, villagers:11, buildings:seat===winner?2:1,
      });
    }
    const before=room.rt.denseState.slice();
    for (const seat of [0,1]) {
      const id=3+50*seat;
      assert.ok(!room.order(seat,{seq:2,ids:[id],x:seat?42:21,y:seat?31:32}));
    }
    for (let i=0;i<200;i++) room.step();
    assert.deepEqual(room.rt.denseState,before);
    assert.deepEqual(room.view(0),first);
    assert.deepEqual(room.view(1),second);
  }
  const room=fresh();
  room.rt.denseState[8507]=0;
  room.step();
  assert.equal(room.view(0).result.winner,1);
  assert.ok(!room.view(1).actors.some(a=>!a.cargo));
  assert.equal(room.view(1).buildings.length,2);
  for (const camp of [0,2,32]) {
    const empty=fresh(), rt=empty.rt, e=rt.denseState;
    for (const base of [0,50]) for (let i=1;i<=11;i++) {
      const id=base+i;
      rt.gridC[e[101+id]][e[id]]=0;
      if (id!==51) e[1919+id]=0;
    }
    // One surviving indoor worker still counts, even if nobody is on the map.
    empty.step();
    assert.equal(empty.finished,false);
    assert.deepEqual(empty.view(1).indoors,[51]);
    e[1919+51]=0;
    if (camp) e[8505+camp]=0;
    empty.step();
    assert.equal(empty.view(0).result.winner,camp===2?1:camp===32?0:"draw");
    assert.deepEqual(empty.view(0).result,empty.view(1).result);
  }
  console.log("PASS camp priority, empty rosters, indoor survivor, simultaneous draw and frozen world");
}

export async function checkResultsTouch(open,prepare) {
  prepare(room=>lastHit(room,0));
  const a=await open(0);
  await a.wait(v=>v?.waiting);
  const b=await open(1);
  async function inspect(p,verdict,lang,from=0) {
    const panel=p.page.locator("#outcome");
    await p.wait(v=>v?.result && p.packets.length>from,12000);
    await panel.waitFor({state:"visible",timeout:3000});
    assert.equal(await panel.getAttribute("data-verdict"),verdict);
    assert.equal(await p.page.locator("#verdict").textContent(),lang);
    const packet=p.last();
    assert.equal(packet.frame,6); // not the end of the 4-step server batch
    assert.equal(p.packets.slice(from).filter(v=>v.result).length,1);
    assert.ok(await p.page.locator("#app").evaluate(el=>el.inert));
    const hp=panel.locator('[data-metric="camp"]');
    const camps=await hp.locator(".end-value").allTextContents();
    assert.deepEqual(camps,verdict==="won"?["120","0"]:verdict==="lost"?["0","120"]:["0","0"]);
    await p.shot("end-"+verdict+"-"+packet.seat);
    const button=hp.locator("button");
    await button.tap();
    assert.equal(await panel.locator(".end-caption").textContent(),await button.getAttribute("aria-label"));
    await button.tap();
    assert.equal(await panel.locator(".end-caption").textContent(),"");
    assert.equal(p.last(),packet);
  }
  await inspect(a,"won","胜利");
  await inspect(b,"lost","Defeat");
  assert.deepEqual(a.last().result,b.last().result);
  const na=a.packets.length, nb=b.packets.length;
  prepare(room=>lastHit(room,"draw"));
  await b.page.locator("#replay").tap();
  await b.wait(v=>v?.waiting,12000);
  assert.ok(await a.page.locator("#outcome").isVisible());
  await a.page.locator("#replay").tap();
  await inspect(a,"draw","平局",na);
  await inspect(b,"draw","Draw",nb);
  assert.equal(b.last().seat,0);
  assert.equal(a.last().seat,1);
  await b.page.setViewportSize({width:320,height:340});
  await b.page.locator('[data-metric="buildings"] button').tap();
  await b.shot("end-small");
  const caption=await b.page.locator(".end-caption").boundingBox();
  const right=await b.page.locator("#outcome .tribe").last().boundingBox();
  assert.ok(caption.x+caption.width<right.x);
  const rect=await b.page.locator("#replay").boundingBox();
  assert.ok(rect.y>=0 && rect.y+rect.height<=340);
  prepare(undefined);
  await a.page.locator("#replay").tap();
  await a.wait(v=>v?.waiting,12000);
  await b.page.locator("#replay").tap();
  for (const p of [a,b]) {
    await p.wait(v=>v?.actors?.length===11 && !v.result,12000);
    assert.equal(p.last().ack,0);
    assert.equal(p.last().buildings[1][4],120);
    assert.ok(await p.page.locator("#outcome").isHidden());
  }
  console.log("PASS final packets, bilingual results, tap explanations, short screen and clean replay");
}
