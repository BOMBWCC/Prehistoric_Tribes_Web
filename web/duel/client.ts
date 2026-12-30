import { directLink, type Channel } from "./direct";
import { decodeView } from "./wire";
import { reconnect } from "./reconnect";
import { friendLobby } from "./lobby";
import { showResult } from "./result";
import { trainingPanel } from "./training-panel";
import { weapons } from "./weapons";
import "../src/styles.css";
import "./style.css";
import { LogicalCanvas } from "../src/platform/Canvas";
import { WideScreen } from "../src/WideScreen";
import { PixiMap } from "../src/render/PixiMap";
import { hdArt } from "../src/render/HdArt";
import { loadOriginalResources } from "../src/ResourceBootstrap";
import { loadUiTexts, ui } from "../src/text/UiText";
import { BLD_X, BLD_Y, BLD_KIND, BLD_OWNER, BLD_HP, BLD_MAX_HP, BLD_LEVEL, BLD_PLANNED_KIND, UNIT_HP, UNIT_THOUGHT, UNIT_SLOT, UNIT_Y, UNIT_CARRY_AMOUNT } from "../src/core/DenseLayout";
import { construction } from "./construction";
import { blankMap, footprint, trainingKinds, visibleFootprint, swapBuilding, swapSeat, load, pose, SIZE, type View, type ArmsAction } from "./shared";

import { inBox } from "../src/ui/TouchSquads";
import { get, selection } from "./selection";
const message = get("#message");
let timeout = 0;
function say(key: string, ms = 0) {
  clearTimeout(timeout);
  message.hidden = !key;
  message.textContent = key ? ui(key) : "";
  if (ms) timeout = window.setTimeout(() => { message.hidden = true; }, ms);
}

function digits(selector: string, n: number, label: string) {
  const span = get(selector);
  if (span.dataset.n === String(n)) return;
  span.dataset.n = String(n);
  span.parentElement!.setAttribute("aria-label", ui(label) + " " + n);
  span.replaceChildren(...Array.from(String(n), digit => {
    const img = new Image();
    img.alt = digit;
    img.src = "hd/ui/digit-" + digit + ".webp";
    return img;
  }));
}

async function start() {
  let language = new URLSearchParams(location.search).get("lang");
  if (!language) {
    try { language = localStorage.getItem("pt.language"); } catch { /* private browsing */ }
  }
  document.documentElement.lang = language === "en" ? "en" : "zh-CN";
  await loadUiTexts(() => document.documentElement.lang);
  document.title = ui("duel.title");
  say("duel.loading");
  const [data] = await Promise.all([loadOriginalResources(), hdArt.preloadAll()]);
  const rt = blankMap(data), e = rt.denseState;
  const screen = new WideScreen(rt, new LogicalCanvas());
  const app = get("#app"), canvas = screen.element, focus = get("#focus");
  canvas.className = "screen";
  canvas.setAttribute("aria-label", ui("duel.title"));
  focus.setAttribute("aria-label", ui("duel.focus"));
  app.prepend(canvas);
  const map = new PixiMap(rt, screen);
  await map.start(app, canvas);
  let socket: Channel;
  function connect(path:string) {
    if (__DUEL_P2P__) socket=directLink(path,data);
    else {
      const url=new URL(path,location.href);
      url.protocol=location.protocol==="https:" ? "wss:" : "ws:";
      socket=new WebSocket(url);
    }
    socket.onmessage=receive;
    socket.onclose=disconnected;
    return socket;
  }
  let seq = 0, view: View | undefined;
  let following = true, finished = false;
  const receipt = get("#receipt");
  let nextAlarm = 0;
  let expires = 0, mark: View["receipt"];
  const buildButton = get(".hud-build-button");
  function send({x,y}: {x:number;y:number}, build?: number, attack?: number) {
    if (!view || socket.readyState !== WebSocket.OPEN) return;
    const seat = view.seat;
    const ids = selected.ids.map(id => swapSeat(id,seat));
    say("");
    socket.send(JSON.stringify({seq:++seq,ids,x,y,build,attack}));
  }
  const selected = selection(rt, follow => {
    following = follow;
    buildButton.hidden = !selected.ids.length;
    say("");
    redraw();
  });
  const occupied: [number, number][] = [];
  const redraw = () => {
    screen.updateView();
    if (following) {
      const group = selected.ids.length ? selected.ids : [selected.firstAlive() ?? 1];
      const center = (offset: number) => group.reduce((sum,id) => sum+e[offset+id],0) / group.length;
      screen.centerOn(center(0),center(UNIT_Y));
    }
    digits("#load", selected.ids.reduce((sum,i) => sum+e[UNIT_CARRY_AMOUNT+i],0), "duel.cargo");
    map.update();
    building.update();
  };
  const building = construction(rt,screen,redraw,send,
    short => say(short ? "duel.shortage" : "",3000), () => view);
  const arms = weapons(rt, selected, say, (x:number,y:number,arms:ArmsAction,ids:number[]) => {
    if (!view || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({seq:++seq,ids:ids.map(id=>swapSeat(id,view!.seat)),x,y,arms}));
  });
  const training = trainingPanel(rt,say,(x,y,train,ids) => {
    if (!view || socket.readyState !== WebSocket.OPEN) return;
    const seat = view.seat;
    socket.send(JSON.stringify({seq:++seq,ids:ids.map(id=>swapSeat(id,seat)),x,y,train}));
  });
  buildButton.onclick = () => {
    if (!view || selected.asking || !selected.ids.length) return;
    following = false;
    say("");
    building.open();
  };
  function update(packet: View) {
    const first = !view;
    const previous = view;
    view = packet;
    const [explored, visible] = rt.mainArrays.aInt;
    if (packet.visible!==previous?.visible) {
      for (const word of visible) word.fill(0);
      for (const key of packet.visible) {
        const x = key % SIZE, y = Math.floor(key / SIZE);
        for (const plane of [explored, visible]) plane[x >> 5][y] |= 1 << (x & 31);
      }
    }
    // A worker inside a site keeps their squad membership, but has no map sprite.
    for (const [x,y] of occupied) {
      const local = rt.gridC[y][x];
      if (!packet.indoors.includes(swapSeat(local,packet.seat))) e[UNIT_HP+local] = 0;
      rt.gridC[y][x] = 0;
    }
    occupied.length = 0;
    for (const [key,tile,obstacle] of packet.terrain) {
      const y = Math.floor(key/SIZE), x = key%SIZE;
      rt.gridB[y][x] = tile;
      explored[x >> 5][y] |= 1 << (x & 31);
      // A resume also repeats remembered tiles under out-of-sight buildings.
      if (rt.gridC[y][x]>=0 || rt.gridC[y][x]<-60) rt.gridC[y][x] = obstacle;
    }
    // Remove a destroyed building when its footprint comes back into sight,
    // or when the server reuses its slot elsewhere. Keep fog memories intact.
    const seen = new Set(packet.visible);
    for (let id=1;id<=60;id++) {
      if (e[BLD_HP+id] <= 0) continue;
      const x=e[BLD_X+id], y=e[BLD_Y+id], kind=e[BLD_KIND+id];
      const now = packet.buildings.find(b=>b[0]===swapBuilding(id,packet.seat));
      if (now && now[1]===kind && now[2]===x && now[3]===y) continue;
      if (!now && id>30 && !visibleFootprint(rt,seen,kind,x,y)) continue;
      const {w,h} = footprint(rt,kind);
      for (let j=y;j<y+h;j++) for (let i=x;i<x+w;i++)
        if (rt.gridC[j][i]===-id) rt.gridC[j][i]=0;
      e[BLD_HP+id]=0;
    }
    // Apply the visible record in place. Rendering never allocates a construction
    // slot or recruits a second worker on the client.
    for (const [serverId,kind,x,y,hp,max,plan,owner] of packet.buildings) {
      const id = swapBuilding(serverId,packet.seat);
      e[BLD_X+id] = x;
      e[BLD_Y+id] = y;
      e[BLD_HP+id] = hp;
      e[BLD_MAX_HP+id] = max;
      e[BLD_KIND+id] = kind;
      // Receiving the record means at least one tile is visible. The original
      // renderer otherwise drops details if the top-left corner is still dark.
      e[9176+id] = 4;
      e[BLD_OWNER+id] = owner ? swapSeat(owner,packet.seat) : 0;
      e[BLD_LEVEL+id] = kind >= 12 ? 3 : 1;
      e[BLD_PLANNED_KIND+id] = Math.max(0,plan);
      const {w,h} = footprint(rt,kind);
      for (let row=y; row<y+h; row++) rt.gridC[row].fill(-id,x,x+w);
    }
    // PixiMap uses local ids 1..50 for the friendly palette. Server ids never change.
    for (const [serverId,fields] of packet.indoorPoses ?? []) {
      const id=swapSeat(serverId,packet.seat);
      pose.forEach((offset,i)=>{ e[offset+id]=fields[i]; });
    }
    for (const actor of packet.actors) {
      const id = swapSeat(actor.id,packet.seat);
      pose.forEach((offset, i) => { e[offset+id] = actor.fields[i]; });
      load.forEach((offset, i) => { e[offset+id] = actor.cargo?.[i] ?? 0; });
      const [x,y] = actor.fields;
      rt.gridC[y][x] = id;
      occupied.push([x,y]);
      // A zero thought is the hunger bubble in the original overlay.
      e[UNIT_THOUGHT+id] = e[UNIT_SLOT+id] = -1;
    }
    const {d:hit,e:dust} = rt.mainArrays;
    hit[0].fill(0);
    packet.hits.forEach(([cell,offset,frame,phase],i)=>{
      hit[0][i]=frame;
      hit[1][i]=phase;
      hit[2][i]=offset;
      hit[5][i]=cell>0 ? swapSeat(cell,packet.seat) : swapBuilding(-cell,packet.seat);
      hit[6][i]=cell>0 ? 1 : 3;
    });
    dust[0].fill(0);
    packet.dust.forEach(([record,phase],i)=>{
      const id=swapBuilding(record,packet.seat);
      if (!e[BLD_X+id]) return;
      dust[0][i]=id;
      dust[1][i]=phase;
      dust[2][i]=3;
    });
    rt.game.missionFrame = packet.frame;
    digits("#seat", packet.seat + 1, "duel.seat");
    for (const key of ["food","wood","stone","bones"] as const) digits("#"+key,packet[key],"a11y."+key);
    if (first) {
      rt.mainArrays.aShort[0][17] = 1;
      rt.mainArrays.aShort[1][17] = 51;
      const local=packet.accepted!==undefined && history.state?.local;
      if (local) {
        selected.restore(local.selection,local.following);
        if (!following) screen.centerOn(local.x,local.y);
      } else {
        const firstActive=selected.firstAlive();
        selected.pick(firstActive ? [firstActive] : [],-1,!!firstActive);
        if (!firstActive) screen.centerOn(e[BLD_X+2],e[BLD_Y+2]);
      }
      get(".hud-squads").hidden = false;
      if (packet.accepted===undefined) say("duel.hint", 4500);
      get("#cover").hidden = true;
      focus.hidden = get(".hud-bar").hidden = false;
    }
    arms.update(packet);
    training.update(packet);
    if (previous) {
      const lost = previous.actors.filter(a=>a.cargo && !packet.indoors.includes(a.id) &&
        !packet.actors.some(b=>b.id===a.id)).map(a=>swapSeat(a.id,packet.seat));
      for (const id of previous.indoors)
        if (!packet.indoors.includes(id) && !packet.actors.some(a=>a.id===id)) lost.push(swapSeat(id,packet.seat));
      if (lost.length) {
        for (const id of lost) e[UNIT_HP+id] = 0;
        selected.removeLost(lost);
        if (!selected.ids.length) building.dismiss();
      }
      if (performance.now() >= nextAlarm && (lost.length ||
          previous.actors.some(a=>a.cargo && packet.actors.some(b=>b.id===a.id && b.fields[13]<a.fields[13])) ||
          previous.buildings.some(b=>swapBuilding(b[0],packet.seat)<=30 &&
            (packet.buildings.find(c=>c[0]===b[0])?.[4] ?? 0)<b[4]))) {
        say("alerts.underAttack",1800);
        nextAlarm = performance.now()+10000;
      }
    }
    selected.updateWeapons();
    redraw();
    if (packet.receipt) {
      mark = packet.receipt;
      const {cell,count} = mark;
      if (!count) { say("duel.blocked",1800); expires = 0; return; }
      const icon = cell === -124 ? 44 : cell === -125 ? 45 : cell < 0 ? 41 : 35;
      const art = receipt.querySelector("img")!;
      const school = packet.schools[-cell];
      const kind = packet.buildings.find(b=>b[0]===-cell)?.[1];
      art.src = mark.attack ? "hd/ui/cmd-arms.webp" : school ? "hd/ui/"+(kind===1?"club":kind===5?"sk-spear":"sk-eyes")+".webp"
        : "hd/effects/"+icon+"-0.webp";
      digits("#receipt span",count,"hints.assigned");
      expires = performance.now()+900;
    }
  }

  function receive(event:MessageEvent) {
    if (finished || event.target!==socket) return;
    const data = JSON.parse(event.data);
    if (data.lobby) return lobby.update(data);
    if (data.snapshotBytes!==undefined) return recovery.expectSnapshot(socket,data.snapshotBytes);
    if (data.base!==undefined && (!view || view.frame!==data.base || view.seat!==data.seat)) {
      // Discard the stream and ask for an independent snapshot on reconnect.
      socket.onmessage=null;
      socket.close(4011,"missing baseline");
      return;
    }
    if (data.frame!==undefined) {
      if (!view) lobby.started();
      if (lobby.active) recovery.frame(socket,data);
      seq=Math.max(seq,data.ack,data.accepted ?? 0);
    }
    if (data.result) {
      recovery.stop();
      lobby.ended();
      finished = true;
      view = undefined;
      contacts.clear();
      cancel();
      say("");
      app.inert = true;
      showResult(data.seat,data.result);
    } else if (data.waiting) {
      get("#friends-entry").hidden=false;
      say("duel.waiting");
    }
    else if (data.rejected && data.attack) say("duel.noTarget",1600);
    else if (data.rejected && data.train) say("duel.cannotTrain",2600);
    else if (data.rejected) say(data.arms ? "duel.unavailable" : data.build ? "duel.blocked" : "duel.invalid", 1400);
    else {
      update(decodeView(data,view));
      if (lobby.active && socket.readyState===WebSocket.OPEN)
        socket.send(JSON.stringify({seen:data.frame}));
    }
  };
  function disconnected(event:CloseEvent) {
    if (finished || event.target!==socket) return;
    if (lobby.active && lobby.waiting) return lobby.closed(event.code);
    if (!recovery.retry(event.code)) endConnection(event.code);
  }
  function endConnection(code:number) {
    recovery.stop();
    lobby.ended();
    cancel();
    building.dismiss();
    training.dismiss();
    arms.dismiss();
    buildButton.hidden = true;
    view = undefined;
    get("#squad").hidden = get(".hud-squads").hidden = true;
    get("#cover").hidden = false;
    focus.hidden = get(".hud-bar").hidden = true;
    get("#friends-entry").hidden=false;
    say(code===4002 ? "duel.full" : code===4008 || code===4004 ? "duel.expired" :
      lobby.active ? "duel.matchEnded" : "duel.ended");
  };
  focus.onclick = () => {
    if (!selected.ids.length) {
      const first = selected.firstAlive();
      if (first) selected.pick([first],-1,true);
    }
    else { following = true; redraw(); }
  };
  const contacts = new Set<number>(), touch = rt.touchMap!;
  const arc = document.querySelector<SVGSVGElement>(".box-arc")!;
  const fill = arc.querySelector<SVGPathElement>(".fill")!;
  let drag: {x:number; y:number; moved:boolean; start:number} | undefined;
  function tile(cx: number, cy: number) {
    const box = canvas.getBoundingClientRect(), v = screen.viewTransform();
    const x = Math.floor(((cx-box.left)/v.cssPerGame + v.x)/22);
    const y = Math.floor(((cy-box.top)/v.cssPerGame + v.y)/16);
    return {x,y};
  }
  function cancel() {
    drag = undefined;
    arc.setAttribute("hidden","");
    touch.boxStart = touch.boxEnd = null;
    if (view) redraw();
  }
  canvas.oncontextmenu = event => event.preventDefault();
  canvas.onpointerdown = event => {
    if (!view || selected.asking || event.button !== 0) return;
    contacts.add(event.pointerId);
    canvas.setPointerCapture(event.pointerId);
    if (contacts.size !== 1) return cancel();
    const x = event.clientX, y = event.clientY, box = app.getBoundingClientRect();
    drag = {x,y,moved:false,start:performance.now()};
    arc.style.left = (x-box.left-40)+"px";
    arc.style.top = (y-box.top-72)+"px";
  };
  function hold() {
    if (training.active || arms.active || building.active || !drag || drag.moved || touch.boxStart) return;
    const elapsed = performance.now()-drag.start;
    // Match TouchControls: 700 ms hold, then a 450 ms arc.
    if (elapsed < 700) return;
    if (elapsed < 1150) {
      arc.removeAttribute("hidden");
      fill.style.strokeDasharray = (elapsed-700)/4.5+" 100";
      return;
    }
    following = false;
    arc.setAttribute("hidden","");
    touch.boxStart = touch.boxEnd = tile(drag.x,drag.y);
    redraw();
  }
  canvas.onpointermove = event => {
    if (!drag || !contacts.has(event.pointerId)) return;
    hold();
    if (touch.boxStart) {
      touch.boxEnd = tile(event.clientX,event.clientY);
      redraw();
      return;
    }
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx,dy) <= 8) return;
    following = false;
    arc.setAttribute("hidden","");
    drag = {...drag,x:event.clientX, y:event.clientY, moved:true};
    const k = screen.gamePixelsPerCssPixel();
    screen.panBy(-dx*k,-dy*k);
    redraw();
  };
  canvas.onpointercancel = canvas.onlostpointercapture = event => {
    if (contacts.delete(event.pointerId)) cancel();
  };
  canvas.onpointerup = event => {
    if (!contacts.delete(event.pointerId) || !drag) return;
    hold();
    const press = drag, start = touch.boxStart;
    const end = tile(event.clientX,event.clientY);
    cancel();
    if (!view || selected.asking || socket.readyState !== WebSocket.OPEN) return;
    if (start) {
      const list = inBox(rt,start,end);
      selected.pick(list, list.length ? 4 : -1);
      return;
    }
    if (press.moved || Math.hypot(event.clientX-press.x,event.clientY-press.y) > 8) return;
    const {x,y} = end, id = rt.gridC[y]?.[x];
    if (building.active) return building.preview(end);
    if (training.active) {
      training.dismiss();
      if (!id || id > 50 || id < -30) return;
    }
    if (id < 0 && id >= -30 && trainingKinds.includes(e[BLD_KIND-id])) {
      following = false;
      arms.dismiss();
      training.open(-id,view,selected.ids);
      return;
    }
    if (id < 0 && id >= -30 && [0,6].includes(e[BLD_KIND-id])) {
      following = false;
      arms.open(-id,view);
      return;
    }
    if (arms.active) return arms.tap(id,view);
    if (id > 0 && id <= 50) return selected.pick([id]);
    if (!selected.ids.length) return say("duel.hint",2200);
    if (id>50 && id<=100) return send(end,undefined,swapSeat(id,view.seat));
    if (id < -30 && id >= -60) return send(end,undefined,-swapBuilding(-id,view.seat));
    send(end);
  };
  const paint = () => {
    if (finished) return;
    hold();
    receipt.hidden = !view || !mark || performance.now() >= expires;
    if (!receipt.hidden && mark) {
      const at = screen.tileToCss(mark.x+.5,mark.y+.5);
      receipt.style.transform = `translate(${at.x}px,${at.y}px) translate(-50%,-50%)`;
    }
    screen.compose();
    map.render();
    requestAnimationFrame(paint);
  };
  const recovery=reconnect(connect,()=>{
    contacts.clear();
    cancel();
    building.dismiss();
    arms.dismiss();
    training.dismiss();
    say("");
  },()=>endConnection(4008));
  const lobby=friendLobby(connect,recovery);
  if (!lobby.active) connect("/play");
  else {
    const remember=()=>{
      if (!view || !history.state?.resume) return;
      const [x,y]=screen.centreTile();
      const local={x,y,following,selection:selected.save()};
      if (JSON.stringify(local)!==JSON.stringify(history.state.local))
        history.replaceState({resume:history.state.resume,local},"");
    };
    // By pagehide a reload may already have captured the old history state.
    get(".hud").addEventListener("click",remember);
    canvas.addEventListener("pointerup",remember);
    document.addEventListener("visibilitychange",()=>{ if (document.hidden) remember(); });
  }
  paint();
}
start().catch(error => { console.error(error); say("duel.ended"); });
