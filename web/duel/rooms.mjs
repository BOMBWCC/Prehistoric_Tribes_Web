// Shared by the local Node server and the browser hosting a direct match.
const OPEN=1;
const newCode=()=>String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
function seatToken() {
  const bytes=crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_");
}

// The empty key is the original automatic two-window practice session.
// Friend invitations reserve no rights once a game has started.
export function roomDirectory({fresh,prepareRoom,speed,tick,graceMs=60000,onTick,encodeView,maxRooms=Infinity,waitingMs=0,makeCode=newCode}) {
  const rooms=new Map(), tickets=new Map();
  const handshakes=new Set();
  // A phone can lag far behind while the server's TCP buffer is empty.
  // Track only frame numbers on this connection, never a queue of stale views.
  const streams=new WeakMap();
  const maxInFlight=3;

  function close(room, code=4001, reason="ended") {
    if (rooms.get(room.key)!==room) return;
    rooms.delete(room.key);
    clearInterval(room.timer);
    clearTimeout(room.waiting);
    for (const [seat,peer] of room.peers.entries()) {
      const token=room.tokens?.[seat];
      if (token) {
        tickets.delete(token);
        // Release the simulation immediately. Keep only the end screen in case
        // the final packet was lost or this seat was offline at the last hit.
        if (code===4003) {
          const {frame,result,ack}=room.game.view(seat);
          const until=room.deadlines[seat] || Date.now()+graceMs;
          const timer=setTimeout(()=>tickets.delete(token),Math.max(0,until-Date.now()));
          tickets.set(token,{final:{seat,frame,result,ack},until,timer});
        }
      }
      peer?.close(code,reason);
    }
    room.peers.length=0;
  }

  function expired(room) {
    if (!room.deadlines?.some(t=>t && t<=Date.now())) return false;
    close(room,4008,"expired");
    return true;
  }

  function sendView(room,seat,snapshot=false) {
    const peer=room.peers[seat], stream=streams.get(peer);
    if (stream && stream.pending.length>=maxInFlight && !room.game.finished) {
      stream.skipped=true;
      return;
    }
    // Don't consume receipts or dirty terrain until this seat can receive them.
    const view=room.game.view(seat,snapshot,stream?.skipped);
    const message=encodeView(view,snapshot ? undefined : room.previous[seat]);
    if (room.tokens) {
      if (message.frame===0 || snapshot) message.resume=room.tokens[seat];
      const until=room.deadlines[1-seat];
      if (until) message.away=Math.max(1,Math.ceil((until-Date.now())/1000));
    }
    const payload=JSON.stringify(message);
    // The browser cannot report partial progress on a single WebSocket message.
    if (snapshot && stream) peer.send(JSON.stringify({snapshotBytes:new TextEncoder().encode(payload).length}));
    // A host applies its own view synchronously and can acknowledge inside send().
    if (stream) {
      stream.pending.push(view.frame);
      stream.skipped=false;
    }
    room.previous[seat]=view;
    peer.send(payload);
  }

  function publish(room) {
    for (const [seat,peer] of room.peers.entries()) {
      if (!peer) continue;
      if (peer.readyState!==OPEN || peer.bufferedAmount>256*1024) {
        if (room.tokens) {
          if (peer.readyState===OPEN) peer.terminate();
          continue;
        }
        close(room);
        return false;
      }
      if (room.game) sendView(room,seat);
      else peer.send(JSON.stringify(!room.key ? {waiting:true} :
        {lobby:true,code:room.key,seat,count:room.peers.length,ready:room.ready,revision:room.revision}));
    }
    return true;
  }

  function start(room) {
    clearTimeout(room.waiting);
    room.previous=[];
    const game=room.game=fresh();
    prepareRoom?.(game);
    if (room.key) {
      room.deadlines=[0,0];
      room.tokens=room.peers.map((_,seat)=>{
        const token=seatToken();
        tickets.set(token,{room,seat});
        return token;
      });
    }
    if (!publish(room)) return;
    room.timer=setInterval(()=>{
      if (expired(room)) return;
      const begin=onTick ? performance.now() : 0;
      for (let i=0;i<speed && !game.finished;i++) game.step();
      const simulated=onTick ? performance.now() : 0;
      publish(room);
      if (onTick) onTick(simulated-begin,performance.now()-begin);
      if (game.finished) close(room,4003,"finished");
    },tick);
  }

  function bind(room,seat,peer) {
    room.peers[seat]=peer;
    peer.on("close",code=>{
      if (room.peers[seat]!==peer) return;
      if (room.tokens && code!==4000) {
        room.peers[seat]=null;
        room.previous[seat]=undefined;
        room.deadlines[seat]=Date.now()+graceMs;
      } else if (seat===1 && room.key && !room.game) {
        room.peers.pop();
        room.ready=[false,false];
        room.revision++;
        publish(room);
      } else close(room);
    });
    peer.on("message",(payload,binary)=>{
      if (room.peers[seat]!==peer || binary || expired(room)) return;
      let command;
      try { command=JSON.parse(payload.toString()); } catch { return; }
      if (!room.game) {
        // A delayed confirmation for the previous guest cannot start a new match.
        if (!room.key || room.peers.length!==2 || command?.revision!==room.revision ||
            typeof command.ready!=="boolean") return;
        if (command.flow===true) streams.set(peer,{pending:[],skipped:false});
        room.ready[seat]=command.ready;
        if (room.ready.every(Boolean)) start(room);
        else publish(room);
        return;
      }
      if (room.tokens && command?.leave===true) return close(room);
      if (command?.seen!==undefined) {
        const stream=streams.get(peer);
        if (stream && stream.pending[0]===command.seen) stream.pending.shift();
        return;
      }
      if (!room.game.order(seat,command)) peer.send(JSON.stringify({
        rejected:true,attack:command?.attack!==undefined,train:command?.train!==undefined,
        arms:command?.arms!==undefined,build:command?.build!==undefined,
      }));
    });
  }

  function resume(peer) {
    // Authenticate in the first message. Never put a seat token in the invite or URL.
    handshakes.add(peer);
    const timer=setTimeout(()=>peer.close(4004,"missing"),5000);
    function done() { clearTimeout(timer); handshakes.delete(peer); }
    peer.once("close",done);
    peer.once("message",(payload,binary)=>{
      done();
      let request;
      try { if (!binary) request=JSON.parse(payload.toString()); } catch {}
      const ticket=tickets.get(request?.resume);
      if (!ticket) return peer.close(4004,"missing");
      if (ticket.final) {
        if (ticket.until<=Date.now()) return peer.close(4008,"expired");
        peer.send(JSON.stringify(ticket.final));
        return peer.close(4003,"finished");
      }
      const {room,seat}=ticket;
      if (expired(room)) return peer.close(4008,"expired");
      if (room.peers[seat]) return peer.close(4009,"occupied");
      if (request.flow===true) streams.set(peer,{pending:[],skipped:false});
      bind(room,seat,peer);
      room.deadlines[seat]=0;
      sendView(room,seat,true);
    });
  }

  function connect(peer,path) {
    peer.on("error",()=>peer.terminate());
    if (path==="/friends/resume") return resume(peer);
    let key=path==="/play" ? "" : path.slice("/friends/".length);
    if (key==="create") {
      if (rooms.size>=maxRooms) return peer.close(4012,"capacity");
      do { key=makeCode(); } while (rooms.has(key));
    } else if (key && !rooms.has(key)) return peer.close(4004,"missing");
    const room=rooms.get(key) ?? {key,peers:[],ready:[false,false],revision:0};
    if (room.peers.length===2) return peer.close(4002,"full");
    rooms.set(key,room);
    if (waitingMs && key && !room.peers.length)
      room.waiting=setTimeout(()=>close(room,4004,"expired"),waitingMs);
    const seat=room.peers.length;
    room.revision++;
    bind(room,seat,peer);
    if (!key && seat===1) start(room);
    else publish(room);
  }

  return {connect, shutdown() {
    for (const room of rooms.values()) close(room);
    for (const ticket of tickets.values()) clearTimeout(ticket.timer);
    tickets.clear();
    for (const peer of handshakes) peer.close(4001,"ended");
  }};
}
