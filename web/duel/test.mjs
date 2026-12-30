import { checkResults, checkResultsTouch } from "./result-test.mjs";
import { checkCombat, checkCombatTouch, checkCampTouch } from "./combat-test.mjs";
import { checkTraining, checkTrainingTouch } from "./training-test.mjs";
import { checkArmoury, checkWeaponTouch } from "./armoury-test.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkConstruction } from "./construction-test.mjs";
import { serve } from "./server.mjs";

let fixture;
const service = await serve({port: 0, speed: 4, prepareRoom:room=>fixture?.(room)});
let browser;
try {
  const game = service.fresh();
  const cmd = {seq:1, ids:[1], x:18, y:36};
  for (const bad of [null, {}, {...cmd,ids:[]}, {...cmd,ids:[1,1]}, {...cmd,ids:[1,51]},
    {...cmd,ids:[12]}, {...cmd,ids:[51]}, {...cmd,seq:0}, {...cmd,x:18.2},
    {...cmd,y:-1}, {...cmd,x:64}, {...cmd,x:45}, {...cmd,y:32}]) {
    assert.equal(game.order(0,bad),false);
  }
  const {gridB,gridC,denseState:e} = game.rt;
  for (let y=0;y<64;y++) for(let x=0;x<32;x++) {
    const c=gridC[y][x];
    assert.equal(gridB[y][x],gridB[63-y][63-x]);
    assert.equal(gridC[63-y][63-x],c>0 ? c+50 : c===-1 || c===-2 ? c-30 : c);
  }
  for(let id=1;id<=11;id++) {
    for(const offset of [505,1010,1414,1515,1616,1717,1919,2020,2121,2727,2828,3737,6464,6565,6767,
      6969,7070,7171,7272,7373,7474,7575]) assert.equal(e[offset+id],e[offset+id+50]);
  }
  for(const seat of [0,1]) {
    const opening=game.view(seat);
    assert.deepEqual([opening.food,opening.wood,opening.stone,opening.bones],[10,20,10,5]);
    assert.equal(opening.actors.filter(actor=>actor.cargo).length,11);
    assert.deepEqual(game.rt.duel.explored[seat],new Set(opening.visible));
    assert.ok(!game.rt.duel.explored[seat].has(seat?32*64+18:31*64+45));
  }
  assert.deepEqual(game.view(0).visible.sort(),game.view(1).visible.map(k=>4095-k).sort());
  assert.ok(game.order(0,cmd));
  assert.equal(game.order(0,cmd),false);
  for (let i=0;i<450;i++) game.step();
  assert.ok(game.view(0).wood > 20);
  assert.equal(game.view(1).wood,20);
  assert.equal(game.order(0,cmd),false);
  assert.ok(game.order(1,{seq:1,ids:[51],x:45,y:27}));
  const midpoint = [];
  for (let i=0;i<2000;i++) {
    game.step();
    for (const id of [1,51]) assert.notEqual(e[2828+id],77);
    if (i===999) for(const seat of [0,1]) midpoint.push(game.view(seat).wood);
  }
  for (const seat of [0,1]) {
    const view = game.view(seat);
    assert.ok(view.wood > 30 && view.wood > midpoint[seat]);
    assert.equal(view.actors.length,11);
    assert.equal(view.buildings.length,2);
  }

  function both(room,seq,ids,x,y) {
    assert.ok(room.order(0,{seq,ids,x,y}));
    assert.ok(room.order(1,{seq,ids:ids.map(id=>id+50),x:63-x,y:63-y}));
  }
  for (const [id,x,y,resource] of [[7,18,36,"wood"],[5,21,28,"stone"]]) {
    const room=service.fresh(), timelines=[{},{}];
    both(room,1,[id],x,y);
    for(let i=1;i<=500;i++) {
      room.step();
      for(const seat of [0,1]) {
        const worker=id+50*seat,t=timelines[seat],state=room.rt.denseState;
        if(state[404+worker]) t.work??=i;
        if(state[3636+worker]) t.load??=i;
        if(room.rt.mainArrays.aShort[seat][resource==="wood"?2:3]>(resource==="wood"?20:10)) t.delivery??=i;
      }
    }
    console.log(resource,timelines);
    const [a,b]=timelines;
    assert.ok(a.work && a.load && a.delivery && b.delivery);
    assert.equal(a.work,b.work);
    assert.equal(a.load,b.load);
    assert.ok(Math.abs(a.delivery-b.delivery)<20);
  }
  const walking=service.fresh();
  both(walking,1,[1,2,3],23,32);
  for(let i=0;i<180;i++) walking.step();
  for(const seat of [0,1]) {
    const group=walking.view(seat).actors.filter(a=>a.cargo).slice(0,3);
    assert.equal(group.length,3);
    for(const {fields:[x,y]} of group) {
      assert.ok(Math.hypot(x-(seat?40:23),y-(seat?31:32))<=1);
    }
  }
  const split=service.fresh();
  both(split,1,[7,8,9],18,36);
  both(split,2,[4,5],21,28);
  split.step();
  for (const seat of [0,1]) {
    assert.equal(split.view(seat).ack,2);
    for (const id of [4,5,7,8,9]) assert.equal(split.rt.denseState[2828+id+50*seat],id<7?14:11);
  }
  for(let i=1;i<2000;i++) split.step();
  for(const seat of [0,1]) {
    const v=split.view(seat);
    assert.ok(v.wood>50 && v.stone>25);
    console.log("2000 ticks",seat,v.wood,v.stone);
  }
  console.log("PASS mirrored terrain, units, sight, chief bonus, independent orders and sustained harvesting");
  const encounter=service.fresh();
  for(const [seq,x] of [[1,23],[2,28],[3,30]]) {
    both(encounter,seq,[1],x,32);
    for(let i=0;i<120;i++) encounter.step();
    for(const seat of [0,1]) {
      const view=encounter.view(seat);
      assert.equal(view.actors.length,x===30?12:11);
      assert.equal(view.actors.find(a=>a.id===1+50*seat).fields[0],seat?63-x:x);
    }
  }
  console.log("PASS both scouts hold their ground");
  for(const kind of [2,0]) {
    const room = service.fresh();
    const site = {seq:1,ids:kind===2?[1]:[1,2],x:21,y:32,build:kind};
    for(const bad of [{...site,x:18}, {...site,x:25,y:35}, {...site,x:12,y:31},
        {...site,x:16,y:36}, {...site,x:43}, {...site,build:17}, {...site,ids:[51]}]) {
      assert.equal(room.order(0,bad),false,JSON.stringify(bad));
    }
    assert.ok(room.order(0,site));
    assert.equal(room.order(0,site),false);
    assert.ok(room.order(1,{...site,x:kind===2?41:40,y:30,ids:site.ids.map(id=>id+50)}));
    const finish=[];
    for(let i=1;i<=1400;i++) {
      room.step();
      for(const seat of [0,1]) {
        const v=room.view(seat);
        assert.equal(v.buildings.length,3);
        const [id,type,x,y,hp,max,plan]=v.buildings[2];
        assert.equal(id,3+30*seat);
        if(i===1) {
          assert.deepEqual([type,hp,plan,v.wood,v.stone],[kind===2?18:17,5,kind,20,10]);
          assert.equal(room.order(seat,{seq:2,ids:[3+50*seat],x,y,build:2}),false);
        }
        if(type===kind) {
          finish[seat]??=i;
          assert.equal(hp,max);
          assert.deepEqual([v.wood,v.stone],kind===2?[5,5]:[0,0]);
        }
        assert.ok(v.wood>=0 && v.stone>=0);
        assert.equal(v.actors.length+v.indoors.length,11);
      }
    }
    assert.ok(finish[0] && finish[1]);
    assert.equal(finish[0],finish[1]);
    console.log("PASS mirrored build",kind,finish);
  }
  checkResults(service.fresh);
  checkCombat(service.fresh);
  checkTraining(service.fresh);
  checkArmoury(service.fresh);
  checkConstruction(service.fresh);
  // A failed pickup leaves an idle owner in the original record. Reissue to the
  // same worker on seat 0 and a different one on seat 1 after restocking.
  const stalled=service.fresh();
  const plots=[{x:21,y:32},{x:41,y:30}];
  for(const seat of [0,1]) {
    stalled.rt.mainArrays.aShort[seat].fill(0,2,4);
    assert.ok(stalled.order(seat,{seq:1,ids:[3+50*seat],...plots[seat],build:2}));
  }
  for(let i=0;i<750;i++) stalled.step();
  for(const seat of [0,1]) {
    const v=stalled.view(seat);
    assert.deepEqual([v.buildings[2][4],v.wood,v.stone],[5,0,0]);
    stalled.rt.mainArrays.aShort[seat].set([20,10],2);
  }
  stalled.step();
  for(const seat of [0,1]) assert.ok(stalled.order(seat,{seq:2,ids:[seat?54:3],...plots[seat]}));
  for(let i=0;i<1850;i++) stalled.step();
  for(const seat of [0,1]) {
    const v=stalled.view(seat);
    assert.deepEqual([v.buildings[2][1],v.wood,v.stone],[2,5,5]);
  }
  const redirect=service.fresh();
  assert.ok(redirect.order(0,{seq:1,ids:[1],x:21,y:32,build:2}));
  assert.ok(redirect.order(0,{seq:2,ids:[1],x:18,y:35}));
  redirect.step();
  assert.equal(redirect.view(0).buildings.length,2);
  const manual=service.fresh();
  assert.ok(manual.order(1,{seq:1,ids:[53],x:40,y:30,build:0}));
  for(let i=0;i<400;i++) {
    manual.step();
    for(let id=51;id<=61;id++) if(id!==53)
      assert.ok(![56,76,77,78].includes(manual.rt.denseState[2828+id]));
  }
  assert.equal(manual.view(0).buildings.length,2);
  console.log("PASS construction shortage, replacement and manual recruitment");
  browser = await chromium.launch({channel:"chrome", headless:true});
  const errors = [];
  async function open(seat) {
    const width=390,height=844;
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,deviceScaleFactor:2});
    page.setDefaultTimeout(60000);
    page.on("pageerror",e=>{errors.push(e.message); console.error(e.stack)});
    page.on("console",m=>{if(m.type()==="error")console.error(m.text().slice(0,240))});
    const packets=[];
    page.on("websocket",ws=>{
      if(!ws.url().endsWith("/play")) return;
      let previous;
      ws.on("framereceived",({payload})=>{
        const data=JSON.parse(payload);
        packets.push(data.frame===undefined ? data : (previous=service.decodeView(data,previous)));
      });
    });
    page.on("requestfailed",r=>console.warn(r.url(),r.failure()?.errorText));
    await page.goto(service.url+(seat?"?lang=en":""));
    const last=()=>packets.at(-1);
    const wait=async (predicate,ms=35000)=>{
      const until=Date.now()+ms;
      while(!predicate(last())) {
        if(Date.now()>until) throw Error(JSON.stringify([seat,String(predicate),last()?.actors,last()?.ack,last()?.wood,await page.locator("#message").textContent()]));
        await page.waitForTimeout(60);
      }
    };
    const tap=(dx,dy)=>page.touchscreen.tap(width/2+dx*33,height/2+dy*24);
    const shot=async name=>{
      if(process.env.DUEL_SHOTS) await page.screenshot({path:process.env.DUEL_SHOTS+"/"+name+".png",scale:"css"});
    };
    const cdp=await page.context().newCDPSession(page);
    const box=async (x1,y1,x2,y2)=>{
      const sign=seat?-1:1;
      const finger=(type,x,y)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:
        type==="touchEnd"?[]:[{x:width/2+sign*x*33,y:height/2+sign*y*24}]});
      await finger("touchStart",x1,y1);
      await page.waitForTimeout(1240);
      await finger("touchMove",x2,y2);
      await finger("touchEnd");
    };
    const hold=async selector=>{
      const pos=await page.locator(selector).boundingBox();
      await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:pos.x+pos.width/2,y:pos.y+pos.height/2}]});
      await page.waitForTimeout(560);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    };
    return {page,wait,tap,shot,packets,last,box,hold};
  }
  const a=await open(0);
  await a.wait(v=>v?.waiting);
  await a.shot("waiting");
  const b=await open(1);
  for(const [seat,p] of [a,b].entries()) {
    await p.page.waitForSelector("#focus");
    await p.wait(v=>v?.seat===seat);
    assert.equal(p.last().actors.length,11);
    const {food,wood,stone,bones,buildings}=p.last();
    assert.deepEqual([food,wood,stone,bones],[10,20,10,5]);
    assert.deepEqual(buildings.map(b=>b[1]),[6,3]);
    assert.equal(p.last().actors[0].id,seat?51:1);
    assert.equal(p.last().wood,20);
    await p.shot("open"+seat);
  }
  const third=await open(2);
  await third.page.waitForFunction(()=>document.querySelector("#message").textContent.includes("Both seats"));
  await third.page.close();
  for(const x of [23,28,30,25,20,18]) {
    for (const p of [a,b]) {
      const own=p.last().actors.find(v=>v.cargo);
      await p.tap((p===a?x:63-x)-own.fields[0],0);
    }
    for(const p of [a,b]) await p.wait(v=>v?.actors?.length===(x===30?12:11) &&
      v.actors.find(actor=>actor.cargo).fields[0]===(p===a?x:63-x));
    await a.page.waitForTimeout(330);
    if(x===30) {
      await a.shot("met");
      await b.shot("met2");
    }
  }
  for(const [seat,p] of [a,b].entries()) {
    const chip=p.page.locator('[data-squad="1"]');
    await p.box(-2,2,2,2);
    await p.page.waitForSelector(".hud-member",{timeout:4000});
    assert.equal(await p.page.locator(".hud-member").count(),3);
    await p.shot("box"+seat);
    await chip.tap();
    assert.equal(await chip.getAttribute("aria-pressed"),"true");
    await p.page.locator("#squad .hud-sheet-close").tap();
    await chip.tap();
    assert.equal(await p.page.locator(".hud-member").count(),3);
    // Recall centers on the group, independent of screen order.
    await p.tap(0,seat?-2:2);
    await p.wait(v=>v?.actors?.filter(a=>a.cargo && a.fields[8]===11).length===3,4500);
    if (!seat) {
      assert.equal(await b.page.locator(".hud-squad:visible").count(),0);
      assert.equal(b.last().wood,20);
    }
  }
  for(const p of [a,b]) {
    await p.wait(v=>v?.wood>20);
    await p.shot(p===a?"wood":"wood2");
    await p.page.locator("#squad .hud-sheet-close").tap();
    await p.page.locator("#focus").tap();
    await p.box(-1,-1,1,-1);
    assert.equal(await p.page.locator(".hud-member").count(),2);
    await p.page.locator('[data-squad="1"]').tap();
    await p.page.locator("#squad .hud-sheet-close").tap();
    await p.page.locator('[data-squad="2"]').tap();
    await p.tap(p===a?3:-3,p===a?-4:4);
    await p.wait(v=>v?.actors?.filter(a=>a.cargo && a.fields[8]===14).length===2,4500);
    await p.shot(p===a?"split":"split2");
  }
  for(const p of [a,b]) {
    await p.wait(v=>v?.stone>10);
    await p.page.locator('[data-squad="1"]').tap();
    assert.equal(await p.page.locator(".hud-member").count(),3);
    await p.hold('[data-squad="2"]');
    await p.shot(p===a?"ask":"ask2");
    await p.page.locator("#squad .hud-sheet-tick").tap({timeout:4000});
    assert.equal(await p.page.locator(".hud-squad:visible").count(),1);
    await p.page.locator("#squad .hud-sheet-close").tap();
    await p.page.locator("#focus").tap();
    await p.box(0,0,0,0);
    await p.page.locator('[data-squad="1"]').tap();
    await p.page.locator("#squad .hud-sheet-tick").tap({timeout:4000});
    assert.equal(await p.page.locator(".hud-member").count(),1);
    assert.equal(await p.page.locator(".hud-member").getAttribute("data-id"),"1");
  }
  for(const p of [a,b]) for (const v of p.packets.filter(v=>v.actors)) {
    for (const actor of v.actors) {
      const [x,y]=actor.fields;
      assert.ok(v.visible.includes(64*y+x));
      assert.equal(!!actor.cargo,(actor.id<=50)===(p===a));
    }
    for (const [key] of v.terrain) assert.ok(v.visible.includes(key));
    for (const [,,x,y] of v.buildings) assert.ok(v.visible.includes(64*y+x));
  }
  await b.page.close();
  await a.page.waitForFunction(()=>document.querySelector("#message").textContent.includes("连接已结束"));
  await a.page.close();
  const first=await open(0);
  await first.wait(v=>v?.waiting);
  const second=await open(1);
  for(const [seat,p] of [first,second].entries()) {
    await p.page.waitForSelector(".hud-build-button");
    await p.page.locator(".hud-build-button").tap();
    const tick=p.page.locator("#build .hud-sheet-tick");
    await p.tap(0,0);
    assert.equal(await tick.isDisabled(),true);
    await p.shot("blocked"+seat);
    await p.page.locator("#build .hud-sheet-close").tap();
    assert.equal(p.last().ack,0);
    await p.page.locator(".hud-build-button").tap();
    await p.page.locator('#build [data-kind="'+(seat?0:2)+'"]').tap();
    await p.tap(seat?-4:4,seat?0:1);
    assert.equal(await tick.isEnabled(),true);
    await p.page.waitForTimeout(250);
    await p.shot("plan"+seat);
    await tick.tap();
    await p.wait(v=>v?.buildings?.length===3,4500);
    assert.equal(p.last().buildings[2][6],seat?0:2);
    if(!seat) assert.equal(second.last().buildings.length,2);
    await p.shot("site"+seat);
  }
  for(const [seat,p] of [first,second].entries()) {
    await p.wait(v=>v?.buildings?.[2]?.[1]===(seat?0:2),60000);
    assert.deepEqual([p.last().wood,p.last().stone],seat?[0,0]:[5,5]);
    assert.ok(p.packets.filter(v=>v.buildings).every(v=>v.buildings.every(([id])=>seat?id>30:id<=30)));
    // The WebSocket event precedes the next Pixi render. Wait for the browser
    // to paint the completed building, even on a throttled background tab.
    await p.page.bringToFront();
    await p.page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    await p.page.waitForTimeout(600);
    await p.shot("built"+seat);
  }
  console.log("PASS touch placement, cancellation, hidden sites, withdrawals and completion");
  await checkWeaponTouch(first,second);
  await second.page.close();
  await first.page.waitForFunction(()=>document.querySelector("#message").textContent.includes("连接已结束"));
  await first.page.close();
  const student = await open(0);
  await student.wait(v=>v?.waiting);
  const observer = await open(1);
  await checkTrainingTouch(student,observer);
  await observer.page.close();
  await student.page.waitForFunction(()=>document.querySelector("#message").textContent.includes("连接已结束"));
  await student.page.close();
  const left=await open(0);
  await left.wait(v=>v?.waiting);
  const right=await open(1);
  await checkCombatTouch(left,right);
  await right.page.close();
  await left.page.waitForFunction(()=>document.querySelector("#message").textContent.includes("连接已结束"));
  await left.page.close();
  const firstRaider=await open(0);
  await firstRaider.wait(v=>v?.waiting);
  const secondRaider=await open(1);
  await checkCampTouch(firstRaider,secondRaider);
  await secondRaider.page.close();
  await firstRaider.page.waitForFunction(()=>document.querySelector("#message").textContent.includes("连接已结束"));
  await firstRaider.page.close();
  await checkResultsTouch(open,prepare=>{fixture=prepare;});
  assert.deepEqual(errors,[]);
  console.log("PASS two browsers, capacity, movement, sight gained/lost, touch squads, harvesting and disconnect");
} finally {
  await browser?.close();
  await service.close();
}
