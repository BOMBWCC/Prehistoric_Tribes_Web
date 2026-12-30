import type { Channel } from "./direct";
import { ui } from "../src/text/UiText";
import { get } from "./selection";

// The current tab's history entry survives reload. An invite, copied URL or new
// visit to the lobby must never carry the seat credential.
export function reconnect(connect:(path:string)=>Channel, pause:()=>void, expired:()=>void) {
  const banner=get("#room-net"), app=get("#app");
  const silenceMs=6000;
  let token="", silentAt=0, deadline=0, nextTry=0, attempts=0, timer=0;
  let peer:Channel|undefined;
  function message(value:string) {
    banner.hidden=!value;
    if (banner.textContent!==value) banner.textContent=value;
  }
  function stop() {
    if (token) history.replaceState(null,"");
    token="";
    peer=undefined;
    deadline=0;
    window.clearInterval(timer);
    timer=0;
    app.inert=false;
    message("");
  }
  function interrupt() {
    if (!deadline) {
      deadline=Date.now()+60000;
      attempts=0;
      nextTry=Date.now()+400;
      app.inert=true;
      pause();
    }
  }
  function tick() {
    if (!token) return;
    const now=Date.now();
    // A silent connection may never emit close when the phone switches networks.
    if (peer && now>=silentAt) {
      peer.onmessage=peer.onclose=peer.onopen=null;
      peer.close();
      peer=undefined;
      interrupt();
    }
    if (!deadline) return;
    if (now>=deadline) {
      if (peer) {
        peer.onmessage=peer.onclose=peer.onopen=null;
        peer.close();
      }
      stop();
      expired();
      return;
    }
    message(ui("duel.reconnecting",{n:Math.ceil((deadline-now)/1000)}));
    if (peer || now<nextTry) return;
    const ws=peer=connect("/friends/resume");
    silentAt=now+silenceMs;
    attempts++;
    ws.onopen=()=>{ if (peer===ws && token) ws.send(JSON.stringify({resume:token,flow:true})); };
  }
  function watch() {
    if (!timer) timer=window.setInterval(tick,250);
  }
  function wake() {
    if (!token || document.hidden) return;
    nextTry=0;
    tick();
  }
  window.addEventListener("online",wake);
  document.addEventListener("visibilitychange",wake);
  window.addEventListener("pageshow",wake);

  return {
    restore(saved:string) {
      token=saved;
      interrupt();
      nextTry=0;
      watch();
      tick();
    },
    expectSnapshot(ws:Channel,bytes:number) {
      if (peer!==ws || !deadline || !Number.isSafeInteger(bytes) || bytes<=0) return;
      // After authenticated response allow 600 B/s plus one second of jitter.
      // No extra time for a silent handshake, normal play or the overall retry budget.
      const transferMs=1000+Math.ceil(bytes*1000/600);
      silentAt=Math.min(deadline,Date.now()+Math.max(silenceMs,transferMs));
    },
    frame(ws:Channel,data:{resume?:string;away?:number;localHost?:boolean}) {
      if (data.localHost) {
        peer=ws;
        message(data.away ? ui("duel.opponentAway",{n:data.away}) : "");
        return;
      }
      if (data.resume && data.resume!==token) {
        token=data.resume;
        history.replaceState({resume:token},"");
        watch();
      }
      if (!token) return;
      silentAt=Date.now()+silenceMs;
      peer=ws;
      deadline=0;
      app.inert=false;
      message(data.away ? ui("duel.opponentAway",{n:data.away}) : "");
    },
    retry(code:number) {
      if (!token || [4000,4001,4004,4008].includes(code)) return false;
      peer=undefined;
      interrupt();
      nextTry=Date.now()+Math.min(3000,400*2**attempts);
      tick();
      return true;
    },
    leave() {
      if (peer?.readyState===WebSocket.OPEN) peer.send(JSON.stringify({leave:true}));
      peer?.close(4000,"leave");
      stop();
    },
    stop,
  };
}
