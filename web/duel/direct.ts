import { Peer, type DataConnection } from "peerjs";
import EventEmitter from "eventemitter3";
import type { OriginalResources } from "../src/ResourceBootstrap";
import { roomDirectory } from "./rooms.mjs";
import { Clearing, encodeView, TICK } from "./world";

declare global { const __DUEL_P2P__: boolean; }
export type Channel=WebSocket|DirectLink;

// The renderer uses the same messages with either transport. Only a guest
// gets a resume credential: refreshing the host destroys the actual simulation.
class DirectLink extends EventTarget {
  readyState:number=WebSocket.CONNECTING;
  onopen:(()=>void)|null=null;
  onmessage:((event:MessageEvent)=>void)|null=null;
  onclose:((event:CloseEvent)=>void)|null=null;
  send: (text:string)=>void=()=>{};
  dispose: (code:number)=>void=()=>{};
  constructor() {
    super();
    this.addEventListener("message",e=>this.onmessage?.(e as MessageEvent));
    this.addEventListener("close",e=>this.onclose?.(e as CloseEvent));
  }
  open() {
    this.readyState=WebSocket.OPEN;
    this.onopen?.();
  }
  receive(text:string) {
    if (this.readyState===WebSocket.OPEN) this.dispatchEvent(new MessageEvent("message",{data:text}));
  }
  close(code=1000,_reason?:string) {
    if (this.readyState===WebSocket.CLOSED) return;
    this.readyState=WebSocket.CLOSED;
    this.dispose(code);
    this.dispatchEvent(new CloseEvent("close",{code}));
  }
}

// Adapt a local player or a data channel to the small interface used by rooms.
class Endpoint extends EventEmitter {
  readyState:number=WebSocket.OPEN;
  constructor(readonly send:(text:string)=>void,private end:(code:number)=>void,
    private remote?:DataConnection) { super(); }
  get bufferedAmount() { return this.remote?.dataChannel?.bufferedAmount ?? 0; }
  terminate() { this.close(1006); }
  close(code:number) {
    if (this.readyState!==WebSocket.OPEN) return;
    this.readyState=WebSocket.CLOSED;
    this.emit("close",code);
    this.end(code);
  }
}

const prefix="pt-web-v1-";
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0];
const timeout=20000;

export function directLink(path:string,data:OriginalResources):DirectLink {
  const link=new DirectLink();
  if (typeof RTCPeerConnection==="undefined") {
    queueMicrotask(()=>link.close(4013));
    return link;
  }
  const host=path==="/friends/create", resume=path==="/friends/resume";
  const code=host ? String(100000+random()%900000) :
    resume ? String(history.state?.resume).split(".")[0] : path.slice("/friends/".length);
  const id=host ? prefix+code : prefix+"guest-"+random()+"-"+random();
  // PeerServer only introduces the browsers. Explicitly omit TURN relays.
  const peer=new Peer(id,{secure:true,config:{iceServers:[{urls:"stun:stun.l.google.com:19302"}]}});
  const timer=window.setTimeout(()=>link.close(4013),timeout);
  let directory:ReturnType<typeof roomDirectory>|undefined;
  let remote:DataConnection|undefined;
  let retry=0;
  // Navigation must not clear a guest's history credential on refresh.
  const leave=()=>{
    link.onclose=null;
    link.close(4000);
  };
  window.addEventListener("pagehide",leave);
  link.dispose=code=>{
    window.removeEventListener("pagehide",leave);
    clearTimeout(timer);
    clearTimeout(retry);
    directory?.shutdown();
    // Let ordered data (especially the verdict) reach the other browser.
    if (host && code===4003) window.setTimeout(()=>peer.destroy(),1500);
    else peer.destroy();
  };
  function opened() {
    clearTimeout(timer);
    link.open();
  }
  peer.on("error",err=>{
    if (link.readyState===WebSocket.OPEN && (host || remote?.open)) return;
    link.close(err.type==="peer-unavailable" ? 4004 : 4013);
  });
  peer.on("disconnected",()=>{
    // Existing RTC channels survive loss of signaling. The host still needs
    // its ID for a new guest or an interrupted guest returning to the match.
    if (!host || peer.destroyed || link.readyState!==WebSocket.OPEN) return;
    clearTimeout(retry);
    retry=window.setTimeout(()=>{ if (!peer.destroyed && peer.disconnected) peer.reconnect(); },1500);
  });
  peer.on("call",call=>call.close());
  peer.on("connection",conn=>{
    if (!host || !directory || conn.label!=="tribes-v1" || link.readyState!==WebSocket.OPEN) return conn.close();
    conn.on("error",()=>conn.close());
    conn.once("open",()=>{
      const seat=new Endpoint(text=>{ if (conn.open) conn.send(text); },status=>{
        if (!conn.open) return;
        conn.send({end:status});
        window.setTimeout(()=>conn.close(),1500);
      },conn);
      conn.on("close",()=>seat.terminate());
      conn.on("data",packet=>{
        if (typeof packet!=="string" || packet.length>512) return seat.terminate();
        seat.emit("message",packet,false);
      });
      directory!.connect(seat,conn.metadata?.resume===true ? "/friends/resume" : "/friends/"+code);
    });
  });
  peer.once("open",()=>{
    if (host) {
      directory=roomDirectory({fresh:()=>new Clearing(data),encodeView,tick:TICK,speed:1,
        makeCode:()=>code,maxRooms:1,waitingMs:600000,prepareRoom:undefined,onTick:undefined});
      const local=new Endpoint(text=>{
        const packet=JSON.parse(text);
        delete packet.resume;
        if (packet.frame!==undefined) packet.localHost=true;
        link.receive(JSON.stringify(packet));
      },status=>link.close(status));
      link.send=text=>local.emit("message",text,false);
      opened();
      directory.connect(local,"/friends/create");
    } else {
      const conn=remote=peer.connect(prefix+code,{label:"tribes-v1",reliable:true,metadata:{resume}});
      conn.on("error",()=>link.close(4013));
      conn.on("close",()=>link.close(1006));
      conn.on("data",packet=>{
        if (typeof packet!=="string") {
          const end=(packet as {end?:number})?.end;
          return link.close(typeof end==="number" ? end : 4013);
        }
        const view=JSON.parse(packet);
        if (view.resume) view.resume=code+"."+view.resume;
        link.receive(view.resume ? JSON.stringify(view) : packet);
      });
      link.send=text=>{
        if (!conn.open) return;
        if (resume) {
          const request=JSON.parse(text);
          if (request.resume) {
            request.resume=request.resume.slice(code.length+1);
            text=JSON.stringify(request);
          }
        }
        conn.send(text);
      };
      conn.once("open",opened);
    }
  });
  return link;
}
