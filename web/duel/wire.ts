import type { View } from "./shared";

// Only compare already-filtered views from the SAME seat and socket. WebSocket
// preserves order, but speed-up, a final hit or a reconnect can change frame gaps.
type SightChange = {add:number[]; remove:number[]};
type Actor = View["actors"][number];
type Patch = [id:number, mask:number, ...values:number[]];
type ActorChange = {left:number[]; joined:Actor[]; updates:Patch[]};
type Update = Omit<View,"visible"|"actors"> & {
  base?:number;
  visible?:number[]|SightChange;
  actors?:Actor[]|ActorChange;
};

function visibility(before:number[],now:number[]):Update["visible"] {
  if (before.length===now.length && before.every((k,i)=>k===now[i])) return;
  const old=new Set(before), current=new Set(now);
  const add=now.filter(k=>!old.has(k)), remove=before.filter(k=>!current.has(k));
  if (!add.length && !remove.length) return;
  return add.length+remove.length+4>=now.length ? now : {add,remove};
}

function actors(before:Actor[],now:Actor[]):ActorChange|undefined {
  const old=new Map(before.map(a=>[a.id,a]));
  const joined:Actor[]=[], updates:Patch[]=[];
  for (const actor of now) {
    const {id,fields,cargo}=actor;
    const prior=old.get(id);
    old.delete(id);
    // On entry (including return from fog) always send a fresh filtered record.
    // Bits 0..14 cover pose, 15..16 carry amount and kind for own units only.
    if (!prior || fields.length!==prior.fields.length || cargo?.length!==prior.cargo?.length ||
        fields.length+(cargo?.length??0)>31) {
      joined.push(actor);
      continue;
    }
    let patch:Patch|undefined;
    for (let i=0;i<fields.length+(cargo?.length??0);i++) {
      const j=i-fields.length;
      const value=j<0 ? fields[i] : cargo![j];
      if (value===(j<0 ? prior.fields[i] : prior.cargo![j])) continue;
      patch??=[id,0];
      patch[1]|=1<<i;
      patch.push(value);
    }
    if (patch) updates.push(patch);
  }
  if (old.size || joined.length || updates.length) return {left:[...old.keys()],joined,updates};
}

function applyActors(before:Actor[],diff:ActorChange):Actor[] {
  const records=new Map(before.map(a=>[a.id,a]));
  for (const id of diff.left) records.delete(id);
  for (const actor of diff.joined) records.set(actor.id,actor);
  for (const patch of diff.updates) {
    const [id,mask]=patch;
    const old=records.get(id);
    if (!old) throw Error("Missing actor baseline");
    // Keep the previous frame intact for damage detection and selection cleanup.
    const actor={...old,fields:old.fields.slice()};
    if (old.cargo) actor.cargo=old.cargo.slice();
    let next=2;
    for (let i=0;i<31 && mask>>>i;i++) {
      if (!(mask & (1<<i))) continue;
      if (i<actor.fields.length) actor.fields[i]=patch[next++];
      else actor.cargo![i-actor.fields.length]=patch[next++];
    }
    records.set(id,actor);
  }
  return [...records.values()].sort((a,b)=>a.id-b.id);
}

export function encodeView(now:View, previous?:View):Update {
  if (!previous) return now;
  if (now.seat!==previous.seat) throw Error("Mismatched view seats");
  return {...now,base:previous.frame,visible:visibility(previous.visible,now.visible),
    actors:actors(previous.actors,now.actors)};
}

export function decodeView(data:Update, previous?:View):View {
  if (data.base===undefined) {
    if (!Array.isArray(data.visible) || !Array.isArray(data.actors)) throw Error("Incomplete view");
    return data as View;
  }
  if (!previous || previous.frame!==data.base || previous.seat!==data.seat)
    throw Error("Missing view baseline");
  const {base,visible,actors,...rest}=data;
  const result:View={...rest,visible:previous.visible,actors:previous.actors};
  if (Array.isArray(visible)) result.visible=visible;
  else if (visible) {
    const cells=new Set(previous.visible);
    for (const k of visible.remove) cells.delete(k);
    for (const k of visible.add) cells.add(k);
    result.visible=[...cells];
  }
  if (actors) result.actors=Array.isArray(actors) ? actors : applyActors(previous.actors,actors);
  return result;
}
