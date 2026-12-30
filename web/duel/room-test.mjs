import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { WebSocket } from "ws";
import { serve } from "./server.mjs";
import { lastHit } from "./result-test.mjs";

let fixture;
const service=await serve({port:Number(process.env.ROOM_TEST_PORT ?? 0),speed:4,prepareRoom:room=>fixture?.(room)});
const origin=new URL(service.url).origin;
const peers=[];
async function until(predicate, ms=10000) {
  const end=Date.now()+ms;
  while (!predicate()) {
    if (Date.now()>end) throw Error("Timeout: "+predicate);
    await sleep(25);
  }
}
async function open(code="create", expectedClose, token, flow=false) {
  const ws=new WebSocket(origin.replace("http:","ws:")+"/friends/"+code,{origin});
  peers.push(ws);
  const p={ws,send:obj=>ws.send(JSON.stringify(obj)),ready(value=true,revision=p.last.revision) {
    p.send({ready:value,revision,flow});
  }};
  if (token) ws.on("open",()=>p.send({resume:token,flow}));
  ws.on("message",raw=>{
    const packet=JSON.parse(raw);
    if (packet.snapshotBytes!==undefined) {
      p.expectedBytes=packet.snapshotBytes;
      return;
    }
    if (packet.accepted!==undefined && flow) assert.equal(raw.length,p.expectedBytes);
    p.last=packet;
    if (p.last.rejected) p.rejected=true;
    if (p.last.frame!==undefined) {
      if (!p.first && !p.last.result) {
        assert.ok(Array.isArray(p.last.visible) && Array.isArray(p.last.actors));
        assert.equal(p.last.base,undefined);
      }
      p.first??=p.last;
    }
  });
  ws.on("close",code=>p.closed=code);
  await until(()=>p.closed || (!expectedClose && p.last));
  assert.equal(p.closed,expectedClose);
  return p;
}

async function match() {
  const a=await open(), code=a.last.code, b=await open(code);
  await until(()=>a.last.count===2);
  a.ready();
  b.ready();
  await until(()=>a.first && b.first);
  return {a,b,code};
}

function checkMemory() {
  const game=service.fresh();
  const initial=game.view(0);
  assert.ok(game.order(0,{seq:7,ids:[1],x:23,y:32}));
  const pending=game.view(0,true);
  assert.deepEqual([pending.ack,pending.accepted],[0,7]);
  for (let i=0;i<150;i++) game.step();
  const scout=game.view(0,true);
  assert.equal(scout.ack,7);
  const tile=scout.terrain.find(([k])=>!initial.visible.includes(k));
  assert.ok(tile);
  assert.ok(game.order(0,{seq:8,ids:[1],x:18,y:32}));
  for (let i=0;i<150;i++) game.step();
  const [key,value]=tile;
  assert.ok(!game.view(0).visible.includes(key));
  game.rt.gridB[Math.floor(key/64)][key%64]=value+1;
  game.step();
  const restored=game.view(0,true);
  assert.deepEqual(restored.terrain.find(([k])=>k===key),tile);
  assert.deepEqual(new Set(restored.terrain.map(([k])=>k)),game.rt.duel.explored[0]);
  assert.ok(!restored.terrain.some(([k])=>k===31*64+45));
  assert.equal(game.view(0).terrain.length,0);
  // The same journey can happen wholly between two delivered frames.
  const slow=service.fresh();
  slow.view(0);
  for (const [seq,x] of [[7,23],[8,18]]) {
    assert.ok(slow.order(0,{seq,ids:[1],x,y:32}));
    for (let i=0;i<150;i++) slow.step();
  }
  slow.rt.gridB[Math.floor(key/64)][key%64]=value+1;
  slow.step();
  const merged=slow.view(0,false,true);
  assert.ok(!merged.visible.includes(key));
  assert.deepEqual(merged.terrain.find(([k])=>k===key),tile);
  assert.equal(slow.view(0,false,true).terrain.length,0);
  console.log("PASS full and merged remembered terrain behind fog, pending vs acknowledged sequence");
}

async function checkResume() {
  const {a,b,code}=await match();
  const key=a.first.resume, guestKey=b.first.resume;
  assert.equal(key.length,32);
  assert.notEqual(key,guestKey);
  await open("resume",4009,key);
  await open("resume",4004,code);
  const order={seq:7,ids:[1],x:18,y:36};
  a.send(order);
  await until(()=>a.last.ack===7);
  a.ws.terminate();
  await until(()=>b.last.away>0);
  assert.ok(b.last.away<=60 && !b.last.resume);
  await open(code,4002);
  const frame=b.last.frame;
  await until(()=>b.last.frame>frame);
  const host=await open("resume",undefined,key);
  assert.deepEqual([host.first.seat,host.first.ack,host.first.accepted],[0,7,7]);
  assert.ok(host.first.frame>frame && host.first.terrain.length>=host.first.visible.length);
  assert.ok(host.first.actors.every(v=>!!v.cargo===(v.id<=50)));
  assert.ok(host.first.buildings.every(([id])=>id<=30));
  host.send(order);
  await until(()=>host.rejected);
  host.send({...order,seq:8});
  await until(()=>host.last.ack===8 && !b.last.away);
  b.ws.terminate();
  await until(()=>host.last.away);
  host.ws.terminate();
  await sleep(150);
  const guest=await open("resume",undefined,guestKey);
  assert.equal(guest.first.seat,1);
  assert.ok(guest.first.away && guest.first.actors.every(v=>!!v.cargo===(v.id>50)));
  const hostAgain=await open("resume",undefined,key);
  await until(()=>!guest.last.away && hostAgain.last.frame>hostAgain.first.frame);
  hostAgain.send({leave:true});
  await until(()=>guest.closed===4001);
  await open("resume",4004,guestKey);

  fixture=game=>lastHit(game,0);
  const end=await match();
  fixture=undefined;
  end.b.ws.terminate();
  await until(()=>end.a.closed===4003);
  const final=await open("resume",4003,end.b.first.resume);
  assert.equal(final.last.seat,1);
  assert.equal(final.last.result.winner,0);
  assert.deepEqual(final.last.result,end.a.last.result);
  assert.ok(!final.last.actors && !final.last.terrain);
  await open(end.code,4004);
  fixture=game=>{
    for (const base of [0,50]) for (let n=1;n<=11;n++) game.rt.denseState[1919+base+n]=0;
    game.reveal();
  };
  const draw=await match();
  fixture=undefined;
  await until(()=>draw.a.closed===4003 && draw.b.closed===4003);
  assert.equal(draw.a.last.result.winner,"draw");
  assert.deepEqual(draw.a.last.result.tribes.map(t=>[t.villagers,t.camp]),[[0,120],[0,120]]);
  assert.deepEqual(draw.a.last.result,draw.b.last.result);
  await open(draw.code,4004);
  console.log("PASS occupied seat, both offline, repeat command, explicit leave, offline result and empty draw");
}

async function checkFlow() {
  let room;
  fixture=game=>room=game;
  const a=await open(), b=await open(a.last.code,undefined,undefined,true);
  await until(()=>a.last.count===2);
  a.ready();
  b.ready();
  await until(()=>a.first && a.last.frame>=24);
  fixture=undefined;
  // Frame 0 and two deltas exhaust this connection's window at speed 4.
  assert.equal(b.last.frame,8);
  b.send({seen:4});
  b.send({seen:9999});
  b.send({seq:1,ids:[52],x:45,y:27});
  const before=a.last.frame;
  await until(()=>a.last.frame>=before+12);
  assert.equal(b.last.frame,8);
  b.send({seen:0});
  b.send({seen:0});
  await until(()=>b.last.ack===1);
  const merged=b.last;
  assert.equal(merged.base,8);
  assert.ok(merged.frame>before && merged.receipt?.count===1);
  await until(()=>a.last.frame>=merged.frame+12);
  assert.equal(b.last.frame,merged.frame);
  assert.ok(!b.rejected);
  b.ws.terminate();
  await until(()=>a.last.away);
  const c=await open("resume",undefined,b.first.resume,true);
  await until(()=>a.last.frame>=c.first.frame+20);
  assert.equal(c.first.ack,1);
  assert.equal(c.last.frame,c.first.frame+8);
  // A full window must never suppress the result or hold a finished room.
  lastHit(room,0);
  await until(()=>a.closed===4003 && c.closed===4003);
  assert.equal(c.last.base,c.first.frame+8);
  assert.deepEqual(c.last.result,a.last.result);
  assert.equal(c.last.result.winner,0);
  console.log("PASS bounded window, invalid receipts, merged order, resume reset and final bypass");
}

async function checkChurn() {
  const {a,b}=await match(), slots=[a,b];
  for (let i=0;i<30;i++) {
    const seat=i%2, current=slots[seat], other=slots[1-seat];
    const frame=current.last.frame;
    current.ws.terminate();
    await until(()=>other.last.away);
    const next=slots[seat]=await open("resume",undefined,current.first.resume);
    assert.equal(next.first.seat,seat);
    assert.ok(next.first.frame>frame && next.first.accepted===0);
    assert.equal(next.first.terrain.length,next.first.visible.length);
    await until(()=>!other.last.away && next.last.frame>next.first.frame);
    assert.equal(next.last.base,next.first.frame);
  }
  slots[0].send({leave:true});
  await until(()=>slots[1].closed===4001);
  console.log("PASS 30 alternating connection losses, full snapshots and next deltas");
}

async function checkRooms() {
  await open("000000",4004);
  const a=await open(), b=await open();
  const code=a.last.code;
  assert.match(code,/^[1-9]\d{5}$/);
  assert.notEqual(b.last.code,code);
  const temp=await open(code);
  await open(code,4002);
  await until(()=>a.last.count===2);
  const previous=a.last.revision;
  const order={seq:1,ids:[1],x:18,y:36};
  a.send(order);
  a.ready();
  await until(()=>temp.last.ready[0]);
  temp.ws.close();
  await until(()=>a.last.count===1);
  assert.deepEqual(a.last.ready,[false,false]);
  const c=await open(code), d=await open(b.last.code);
  await until(()=>a.last.count===2 && b.last.count===2);
  a.ready(true,previous);
  c.ready();
  await until(()=>a.last.ready?.[1] || a.first);
  assert.deepEqual(a.last.ready,[false,true]);
  assert.equal(a.first,undefined);
  a.ready();
  await until(()=>a.first && c.first);
  assert.equal(b.first,undefined);
  b.ready();
  d.ready();
  await until(()=>b.first && d.first);
  assert.deepEqual([a,c,b,d].map(p=>p.first.seat),[0,1,0,1]);
  assert.ok([a,b,c,d].every(p=>p.first.ack===0 && p.first.frame===0));
  a.send(order);
  await until(()=>a.last.ack===1);
  assert.equal(c.last.ack,0);
  assert.equal(b.last.ack,0);
  await open(code,4002);
  c.ws.close(4000,"leave");
  await until(()=>a.closed===4001);
  await open(code,4004);
  const frame=b.last.frame;
  await until(()=>b.last.frame>frame && d.last.frame>frame);
  b.ws.close(4000,"leave");
  await until(()=>d.closed===4001);
  const host=await open(), guest=await open(host.last.code);
  host.ws.close();
  await until(()=>guest.closed===4001);
  await open(host.last.code,4004);
  console.log("PASS room isolation, slot changes, stale ready, shared start, independent commands and cleanup");
}

async function checkTouch(browser) {
  const errors=[];
  const shots=process.env.DUEL_SHOTS;
  async function shot(page,name) {
    if (shots) await page.screenshot({path:shots+"/room-"+name+".png",scale:"css"});
  }
  async function mobile() {
    const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true});
    page.setDefaultTimeout(30000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>{
      window.WebSocket=class extends WebSocket {
        constructor(...args) {
          super(...args);
          window.connection=this;
          this.addEventListener("message",event=>{
            if (this.stalled) return event.stopImmediatePropagation();
            const msg=JSON.parse(event.data);
            if (this.skip && msg.base!==undefined) {
              this.skip=false;
              return event.stopImmediatePropagation();
            }
            if (msg.frame===0 && msg.resume && sessionStorage.dropAtStart) {
              sessionStorage.removeItem("dropAtStart");
              this.close(4010,"test");
            }
          });
        }
      };
    });
    page.on("websocket",ws=>ws.on("framereceived",({payload})=>{
      const msg=JSON.parse(payload);
      if (msg.frame!==undefined) {
        page.first??=msg;
        page.last=msg;
        if (msg.accepted!==undefined) page.restored=msg;
      }
    }));
    return page;
  }
  const host=await mobile(), guest=await mobile();
  await host.context().grantPermissions(["clipboard-write","clipboard-read"],{origin});
  await host.goto(service.url);
  await host.waitForSelector("#friends-entry");
  await shot(host,"practice");
  await host.setViewportSize({width:320,height:340});
  const entry=await host.locator("#friends-entry").boundingBox();
  assert.ok(entry.y+entry.height < (await host.locator("#message").boundingBox()).y);
  await host.tap("#friends-entry");
  await host.setViewportSize({width:390,height:844});
  await host.waitForSelector("#host");
  await shot(host,"home");
  await host.tap("#host");
  await host.waitForSelector("#room-number img");
  assert.ok(await host.isDisabled("#ready"));
  await shot(host,"waiting");
  await host.tap("#invite");
  await host.waitForSelector('#room-status:text("邀请链接已复制")');
  const invite=await host.evaluate(()=>navigator.clipboard.readText());
  const code=new URL(invite).searchParams.get("room");
  assert.match(code,/^\d{6}$/);
  assert.equal(invite,service.url+"?room="+code);
  assert.ok((await host.getAttribute("#room-number","aria-label")).endsWith(code));
  await guest.goto(invite+"&lang=en");
  await guest.waitForSelector("#ready:enabled");
  await host.tap("#ready");
  await guest.waitForSelector("#room-players div:first-child.confirmed");
  await host.tap("#ready");
  await guest.waitForSelector("#room-players div:first-child:not(.confirmed)");
  await host.tap("#ready");
  await guest.waitForSelector("#room-players div:first-child.confirmed");
  await guest.setViewportSize({width:320,height:340});
  await guest.evaluate(()=>document.fonts.ready);
  await shot(guest,"small");
  await guest.tap("#leave-lobby");
  await host.waitForSelector("#ready:disabled");
  assert.equal(await host.getAttribute("#ready","aria-pressed"),"false");
  await guest.fill("#room-input","223");
  await guest.tap("#join");
  await guest.waitForSelector('#room-status:text("Enter six digits")');
  await guest.fill("#room-input","000000");
  await guest.tap("#join");
  await guest.waitForSelector('#room-status:text("Room not found")');
  await guest.fill("#room-input",code);
  await guest.tap("#join");
  await guest.waitForSelector("#ready:enabled");
  await guest.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:undefined}));
  await guest.tap("#invite");
  await guest.waitForSelector("#invite-url");
  assert.equal(await guest.inputValue("#invite-url"),invite);
  await shot(guest,"fallback");
  const panel=await guest.locator(".room-panel").boundingBox();
  assert.ok(panel.y>=0 && panel.y+panel.height<=340);
  assert.ok(await guest.isHidden(".room-logo"));
  await guest.setViewportSize({width:390,height:844});
  await guest.tap("#ready");
  await host.waitForSelector("#room-players div:last-child.confirmed");
  await shot(host,"ready");
  assert.equal(host.first,undefined);
  await host.tap("#ready");
  await Promise.all([host,guest].map(p=>p.waitForSelector("#focus")));
  assert.deepEqual([host.first.seat,guest.first.seat],[0,1]);
  assert.equal(host.first.frame,guest.first.frame);
  // Save a private three-person squad on the guest, then stall the host's
  // receive path without a close event to exercise the watchdog.
  const cdp=await guest.context().newCDPSession(guest);
  const touch=(type,x)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:
    type==="touchEnd" ? [] : [{x,y:422-2*24}]});
  await touch("touchStart",195+2*33);
  await guest.waitForTimeout(1240);
  await touch("touchMove",195-2*33);
  await touch("touchEnd");
  await shot(guest,"squad");
  await guest.tap('[data-squad="1"]',{timeout:4000});
  assert.equal(await guest.locator(".hud-member").count(),3);
  assert.equal(await host.locator(".hud-squad:visible").count(),0);
  const saved=await guest.evaluate(()=>history.state.local);
  assert.equal(saved.selection.squads[0].length,3);
  assert.equal(saved.selection.source,2);
  await host.evaluate(()=>{window.connection.skip=true;});
  await until(()=>host.restored);
  assert.ok(Array.isArray(host.restored.actors) && Array.isArray(host.restored.visible));
  assert.equal(host.restored.base,undefined);
  await until(()=>host.last.frame>host.restored.frame);
  assert.equal(host.last.base,host.restored.frame);
  console.log("PASS missing delta discarded and full state restored");
  host.restored=undefined;
  await host.evaluate(()=>{window.connection.stalled=true;});
  await until(()=>host.restored,15000);
  assert.equal(host.restored.seat,0);
  await guest.evaluate(()=>window.connection.close(4010,"test"));
  await guest.context().setOffline(true);
  await host.waitForSelector("#room-net");
  await guest.waitForSelector("#room-net");
  await shot(host,"opponent-away");
  await shot(guest,"reconnect");
  assert.ok(await guest.locator("#app").evaluate(el=>el.inert));
  const before=host.last.frame;
  await sleep(1400);
  assert.ok(host.last.frame>before);
  await guest.context().setOffline(false);
  await guest.waitForSelector("#room-net",{state:"hidden"});
  await host.waitForSelector("#room-net",{state:"hidden"});
  assert.equal(guest.restored.seat,1);
  assert.ok(!await guest.locator("#app").evaluate(el=>el.inert));
  assert.equal(await guest.locator(".hud-member").count(),3);
  await guest.evaluate(()=>window.connection.send(JSON.stringify({seq:9,ids:[52],x:45,y:27})));
  await until(()=>guest.last.ack===9);
  guest.restored=undefined;
  await guest.reload();
  await guest.waitForSelector("#focus");
  assert.equal(guest.restored.seat,1);
  assert.equal(guest.restored.ack,9);
  assert.deepEqual(await guest.evaluate(()=>history.state.local),saved);
  assert.ok(!guest.url().includes(guest.first.resume));
  assert.equal(await guest.getAttribute('[data-squad="1"]',"aria-pressed"),"true");
  assert.equal(await guest.locator(".hud-member").count(),3);
  await guest.tap("#squad .hud-sheet-close");
  await guest.tap("#focus");
  await guest.touchscreen.tap(195-3*33,422);
  await until(()=>guest.last.ack===10);
  console.log("PASS silent stall, Chrome offline retry, reload with squad and touch order after sequence 9");
  await guest.setViewportSize({width:320,height:340});
  const quit=await guest.locator("#room-exit").boundingBox();
  const dock=await guest.locator(".hud-squads").boundingBox();
  assert.ok(quit.x+quit.width < dock.x-52 || quit.y+quit.height < dock.y);
  await guest.tap("#room-exit");
  await shot(guest,"exit");
  await guest.tap("#stay");
  await guest.waitForSelector("#exit-check",{state:"hidden"});
  await guest.tap("#room-exit");
  await guest.tap("#leave-match");
  await guest.waitForSelector("#host");
  await host.waitForSelector("#friends-entry");
  assert.equal(await host.textContent("#message"),"连接已断开，本局结束。");
  await host.tap("#friends-entry");
  await host.tap("#host");
  await host.waitForSelector("#room-number img");
  const next=new URL(await host.inputValue("#invite-url")).searchParams.get("room");
  await guest.fill("#room-input",next);
  await guest.tap("#join");
  await guest.waitForSelector("#ready:enabled");
  fixture=room=>lastHit(room,0);
  await guest.evaluate(()=>{sessionStorage.dropAtStart="1";});
  await guest.tap("#ready");
  await host.tap("#ready");
  for (const p of [host,guest]) {
    await p.waitForSelector("#outcome");
    assert.ok(await p.isHidden("#room-exit"));
  }
  assert.equal(await guest.getAttribute("#outcome","data-verdict"),"lost");
  assert.equal(await guest.evaluate(()=>history.state),null);
  await open(next,4004);
  await guest.tap("#replay");
  await guest.waitForSelector("#host");
  assert.deepEqual(errors,[]);
  console.log("PASS final result, room release and return to lobby");
  console.log("PASS touch create, link, join by code, copy fallback, ready/cancel, leave and match exit");
}

let browser;
try {
  checkMemory();
  await checkRooms();
  await checkResume();
  await checkFlow();
  await checkChurn();
  const timeout=await match();
  const droppedAt=Date.now();
  timeout.b.ws.terminate();
  browser=await chromium.launch({channel:"chrome",headless:true});
  await checkTouch(browser);
  await browser.close();
  browser=undefined;
  await until(()=>timeout.a.closed,65000);
  assert.equal(timeout.a.closed,4008);
  const elapsed=Date.now()-droppedAt;
  assert.ok(elapsed>=60000);
  await open("resume",4004,timeout.b.first.resume);
  await open(timeout.code,4004);
  console.log("PASS 60-second expiry and seat release",elapsed,"ms");
} finally {
  for (const ws of peers) ws.terminate();
  await browser?.close();
  await service.close();
}
