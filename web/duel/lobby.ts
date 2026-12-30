import type { Channel } from "./direct";
import { ui } from "../src/text/UiText";
import { get } from "./selection";
import type { Seat } from "./shared";

declare const __DUEL_HOSTED__: boolean;

type Lobby = {code:string; seat:Seat; count:number; ready:[boolean,boolean]; revision:number};

export function friendLobby(connect:(path:string)=>Channel, recovery:{restore:(token:string)=>void;leave:()=>void}) {
  const query=new URLSearchParams(location.search);
  const active=__DUEL_P2P__ || __DUEL_HOSTED__ || query.has("friends") || query.has("room");
  const panel=get("#friends"), home=get("#room-home"), wait=get("#room-wait");
  const status=get("#room-status"), entry=get("#friends-entry") as HTMLAnchorElement;
  const input=get("#room-input") as HTMLInputElement, link=get("#invite-url") as HTMLInputElement;
  const ready=get("#ready") as HTMLButtonElement;
  const quit=get("#room-exit"), confirm=get("#exit-check") as HTMLDialogElement;
  const menu=new URL(location.href);
  menu.searchParams.delete("room");
  menu.searchParams.set("friends","1");
  entry.href=menu.href;
  const label=(selector:string,key:string)=>get(selector).setAttribute("aria-label",ui(key));
  get("#friends-entry span").textContent=get("#friends h1").textContent=ui("duel.friends");
  get("#host span").textContent=ui("duel.host");
  get("#invite span").textContent=ui("duel.copy");
  input.placeholder=ui("duel.code");
  label("#room-input","duel.code");
  label("#invite-url","duel.copy");
  label("#join","duel.join");
  label("#room-exit","duel.leave");
  label("#stay","a11y.cancel");
  label("#leave-match","duel.leave");
  get("#exit-check p").textContent=ui("duel.quit");
  let state:Lobby|undefined, socket:Channel|undefined, notice=0;
  function info(key:string) {
    clearTimeout(notice);
    status.textContent=key ? ui(key) : "";
  }
  function reset(key:string) {
    state=undefined;
    socket=undefined;
    home.hidden=false;
    wait.hidden=link.hidden=true;
    get("#leave-lobby").hidden=__DUEL_HOSTED__;
    label("#leave-lobby",__DUEL_P2P__?"a11y.back":"duel.practice");
    info(key);
  }
  function enter(code?:string) {
    if (socket) return;
    if (code!==undefined && !/^[0-9]{6}$/.test(code)) return info("duel.invalidCode");
    input.blur();
    home.hidden=true;
    info("duel.busy");
    get("#leave-lobby").hidden=false;
    label("#leave-lobby","duel.leave");
    socket=connect("/friends/"+(code ?? "create"));
  }
  function update(data:Lobby) {
    const departed=state?.count===2 && data.count===1;
    state=data;
    wait.hidden=false;
    get("#room-number").replaceChildren(...Array.from(data.code,n=>{
      const img=new Image();
      img.src="hd/ui/digit-"+n+".webp";
      img.alt=n;
      return img;
    }));
    get("#room-number").setAttribute("aria-label",ui("duel.code")+" "+data.code);
    const url=new URL(location.pathname,location.origin);
    url.searchParams.set("room",data.code);
    link.value=url.href;
    panel.querySelectorAll<HTMLElement>("#room-players div").forEach((player,i)=>{
      player.classList.toggle("vacant",i>=data.count);
      player.classList.toggle("confirmed",data.ready[i]);
      player.dataset.me=i===data.seat ? ui("duel.you") : "";
      player.setAttribute("aria-label",[
        ui("duel.seat"),i+1,player.dataset.me,data.ready[i]?ui("duel.ready"):"",
      ].join(" "));
    });
    const mine=data.ready[data.seat];
    ready.disabled=data.count<2;
    ready.setAttribute("aria-pressed",String(mine));
    get("#ready span").textContent=ui(mine?"duel.unready":"duel.ready");
    ready.querySelector("img")!.src="hd/ui/"+(mine?"btn-x":"btn-tick")+".webp";
    const keepOpen=__DUEL_P2P__ && data.seat===0 ? "duel.keepOpen" : "";
    info(departed?"duel.guestLeft":data.count===1?"duel.waitGuest":mine?"duel.waitingReady":keepOpen);
  }
  get("#host").onclick=()=>enter();
  get("#join-form").onsubmit=event=>{
    event.preventDefault();
    enter(input.value.trim());
  };
  ready.onclick=()=>{
    if (!state || socket?.readyState!==WebSocket.OPEN) return;
    ready.disabled=true;
    socket.send(JSON.stringify({ready:!state.ready[state.seat],revision:state.revision,flow:true}));
  };
  get("#invite").onclick=async()=>{
    const source=socket;
    try {
      await navigator.clipboard.writeText(link.value);
      if (socket!==source || !state) return;
      info("duel.copied");
      notice=window.setTimeout(()=>{ if (state) update(state); },1700);
    } catch {
      if (socket!==source || !state) return;
      link.hidden=false;
      link.select();
      info("duel.manual");
    }
  };
  get("#leave-lobby").onclick=()=>{
    if (socket) {
      socket.onmessage=null;
      socket.close(1000,"leave");
      reset("");
    } else if (__DUEL_P2P__) location.assign("./");
    else {
      menu.searchParams.delete("friends");
      location.assign(menu.href);
    }
  };
  quit.onclick=()=>confirm.showModal();
  get("#stay").onclick=()=>confirm.close();
  get("#leave-match").onclick=()=>{
    recovery.leave();
    location.replace(menu.href);
  };
  if (active) {
    panel.hidden=false;
    document.title=ui("duel.friends");
    reset("");
    const code=query.get("room");
    const saved=history.state?.resume;
    if (code===null && typeof saved==="string" && saved) {
      panel.hidden=true;
      quit.hidden=false;
      recovery.restore(saved);
    } else {
      history.replaceState(null,"",menu.href);
      if (code!==null) enter(code);
    }
  }
  return {
    active,update,
    get waiting() { return !panel.hidden; },
    started() {
      entry.hidden=panel.hidden=true;
      clearTimeout(notice);
      quit.hidden=!active;
    },
    ended() {
      quit.hidden=true;
      confirm.close();
    },
    closed(code:number) {
      if (!socket) return;
      reset(code===4013 ? "duel.directFailed" : code===4012 ? "duel.capacity" : code===4002 ? "duel.full" : code===4004 ? "duel.missing" :
        code===4001 ? "duel.closed" : "duel.offline");
    },
  };
}
