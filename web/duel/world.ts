import { canTrain, school } from "./training";
import { canEquip, changeQueue, eligible, forge, release, stock } from "./armoury";
import { orderStorePickup } from "../src/ui/LegacyZAg";
import { stepDemolitionDust, stepHitEffects } from "../src/sim/world/MapUpkeep";
import { stepBuildingEconomy } from "../src/sim/world/WorldRuntime";
import { loadOriginalResources, type OriginalResources } from "../src/ResourceBootstrap";
import { available, siteCrew } from "../src/ui/WorkOrders";
import { UNIT_ORDER, UNIT_WORK_TARGET, UNIT_RECORD, BLD_X, BLD_Y, BLD_KIND, BLD_OWNER, BLD_HP, BLD_MAX_HP, BLD_PLANNED_KIND, UNIT_HOME_X, UNIT_HOME_Y, UNIT_SCOUT_SKILL, UNIT_JOB_TYPE, UNIT_BUILD_SKILL, UNIT_SPEED, UNIT_SAVED_TYPE, UNIT_TYPE, UNIT_MODE, UNIT_OFFSET_X, UNIT_OFFSET_Y, UNIT_X, UNIT_Y, UNIT_HP, UNIT_FOOD, UNIT_ENERGY, UNIT_HAPPINESS } from "../src/core/DenseLayout";
import { blankMap, visibleFootprint, buildKinds, trainingKinds, footprint, siteType, index, load, pose, roster, SIZE, type Order, type Seat, type View, type MatchResult, type TribeSummary } from "./shared";
import { camps, opening, seats } from "./opening";

export { loadOriginalResources };
export { TICK } from "./shared";
export { encodeView, decodeView } from "./wire";
const inside = (v: number) => Number.isInteger(v) && v >= 2 && v < SIZE - 2;
type Task = {attack?:boolean; pickup?:number; seq: number; id: number; x: number; y: number; cell: number};

export class Clearing {
  readonly rt;
  private result?: MatchResult;
  get finished() { return this.result !== undefined; }
  private plans: (Order | undefined)[] = [];
  private pending = [new Map<number,Task>(), new Map<number,Task>()];
  private afterPickup = new Map<number, {x:number; y:number; cell:number}>();
  private latest = [0,0];
  private receipts: View["receipt"][] = [];
  private ack = [0,0];
  private readonly sight;
  // Remember the last observation, never sample current terrain behind the fog on resume.
  private known = [new Map<number, View["terrain"][number]>(), new Map<number, View["terrain"][number]>()];
  private dirty = [new Set<number>(), new Set<number>()];

  constructor(data: OriginalResources) {
    this.rt = blankMap(data);
    this.sight = this.rt.duel!.visible;
    opening(this.rt);
    this.reveal();
  }

  private active(id: number) {
    const e = this.rt.denseState;
    return e[UNIT_HP+id] > 0 && this.rt.gridC[e[UNIT_Y+id]]?.[e[UNIT_X+id]] === id;
  }

  private reveal() {
    const e = this.rt.denseState;
    for (const seat of seats) {
      const seen = this.sight[seat];
      seen.clear();
      function circle(cx: number, cy: number, radius: number) {
        for (let y = Math.ceil(cy-radius); y <= cy+radius; y++) for (let x = Math.ceil(cx-radius); x <= cx+radius; x++) {
          if (x >= 0 && y >= 0 && x < SIZE && y < SIZE && (cx-x)**2 + (cy-y)**2 <= radius**2)
            seen.add(index(x,y));
        }
      }
      for (const id of roster[seat]) if (this.active(id)) circle(e[UNIT_X+id],e[UNIT_Y+id],e[UNIT_SCOUT_SKILL+id] >= 5 ? 8 : 6);
      for (let id = 1+seat*30; id <= 30+seat*30; id++) {
        if (e[BLD_HP+id] <= 0) continue;
        const {w,h} = footprint(this.rt,e[BLD_KIND+id]);
        circle(e[BLD_X+id]+(w-1)/2, e[BLD_Y+id]+(h-1)/2,4);
      }
      const explored = this.rt.duel!.explored[seat];
      const known = this.known[seat];
      for (const key of seen) {
        explored.add(key);
        const x=key%SIZE, y=Math.floor(key/SIZE);
        const tile=this.rt.gridB[y][x], cell=this.rt.gridC[y][x];
        const obstacle=cell===-124 || cell===-125 ? cell : 0;
        const old=known.get(key);
        if (!old || old[1]!==tile || old[2]!==obstacle) {
          known.set(key,[key,tile,obstacle]);
          this.dirty[seat].add(key);
        }
      }
    }
  }

  private canBuild(seat: Seat, kind: number, x: number, y: number) {
    if (!buildKinds.includes(kind)) return false;
    const rt = this.rt, type = siteType(rt,kind), {w,h} = footprint(rt,type);
    for (let j=y; j<y+h; j++) for (let i=x; i<x+w; i++) {
      if (!inside(i) || !inside(j) || !this.sight[seat].has(index(i,j))) return false;
    }
    // The original terrain class is tied to seat 0. Visibility was checked above.
    return rt.canPlaceFootprint(rt.gridC,x,y,type,false);
  }

  private assignSite(seat: Seat, cmd: Order, site: number) {
    const {crew,free} = siteCrew(this.rt,site);
    const e = this.rt.denseState;
    const applicants = cmd.ids.filter(id => !crew.has(id) && this.active(id));
    applicants.sort((a,b) => e[UNIT_BUILD_SKILL+b]-e[UNIT_BUILD_SKILL+a] || a-b);
    let count = 0;
    for (const id of applicants) {
      if (count >= free || (this.pending[seat].get(id)?.seq ?? 0) > cmd.seq) continue;
      this.pending[seat].set(id,{seq:cmd.seq,id,cell:-site,x:cmd.x,y:cmd.y});
      count++;
    }
    // Release a stranded foreman only when a replacement is actually sent.
    if (count && !crew.has(e[BLD_OWNER+site])) e[BLD_OWNER+site] = 0;
    if (this.latest[seat] === cmd.seq)
      this.receipts[seat] = {x:cmd.x,y:cmd.y,cell:-site,count};
  }

  private build(seat: Seat, cmd: Order) {
    const rt = this.rt, {x,y} = cmd, kind = cmd.build!;
    if (this.canBuild(seat,kind,x,y)) {
      const site = rt.placeEntity(rt.gridC,seat,siteType(rt,kind),x,y,1,true,-1,{
        ...rt.buildingPlacementOptions(),teamZeroSlotValue:kind,teamOneSlotValue:kind,
      });
      if (site > 0) {
        this.assignSite(seat,cmd,site);
        return;
      }
    }
    this.receipts[seat] = {x,y,cell:0,count:0};
  }

  private workingForge(seat: Seat, id: number) {
    const e = this.rt.denseState;
    return this.rt.mainArrays.aByte3[seat].some(row => row[11] > 0 && e[BLD_OWNER+row[11]] === id);
  }

  private weaponOrder(seat: Seat, cmd: Order, building: number): boolean {
    const {seq,ids,arms} = cmd, rt = this.rt, e = rt.denseState, pending = this.pending[seat];
    if (!arms || cmd.build !== undefined || building <= seat*30 || building > seat*30+30 ||
        e[BLD_HP+building] <= 0) return false;
    const kind = e[BLD_KIND+building], x = e[BLD_X+building], y = e[BLD_Y+building];
    const cell = -building;
    if (arms.action === "equip") {
      const code = arms.code;
      if (kind !== 6 || ![0,1,2].includes(code) || stock(rt,seat)[code] <= 0) return false;
      const crew = ids.filter(id => canEquip(rt,id));
      if (!crew.length) return false;
      // No reservation. Every eligible villager makes one trip, including
      // late arrivals who find that the stock has run out.
      for (const id of crew) pending.set(id,{id,seq,x,y,cell,pickup:code});
      this.receipts[seat] = {x,y,cell,count:crew.length};
    } else {
      if (kind !== 0) return false;
      const state = forge(rt,seat,building);
      if (!state) return false;
      if (arms.action === "staff") {
        if (state.worker || [...pending.values()].some(task => task.cell === cell)) return false;
        const id = ids.find(id => eligible(rt,id));
        if (!id) return false;
        pending.set(id,{id,seq,x,y,cell});
        this.receipts[seat] = {x,y,cell,count:1};
      } else if (arms.action === "release") {
        if (!state.canRelease || ids.length !== 1 || ids[0] !== state.worker) return false;
        release(rt,building,state.worker);
      } else if (arms.action === "add" || arms.action === "remove") {
        if (ids.length || !changeQueue(rt,seat,building,state,arms.code,arms.action === "add" ? 1 : -1)) return false;
      } else return false;
    }
    this.latest[seat] = seq;
    return true;
  }

  private train(seat: Seat, cmd: Order, building: number) {
    const {seq,ids,x,y} = cmd, rt = this.rt, e = rt.denseState;
    if (cmd.arms !== undefined || cmd.build !== undefined || !ids.length ||
        building <= seat*30 || building > seat*30+30 || e[BLD_HP+building] <= 0) return false;
    const kind = e[BLD_KIND+building];
    if (!trainingKinds.includes(kind)) return false;
    const {capacity,members} = school(rt,seat,building);
    if (cmd.train === "leave") {
      if (ids.length !== 1 || !members.some(m=>m.id === ids[0] && m.canLeave)) return false;
      release(rt,building,ids[0]);
    } else if (cmd.train === "join") {
      const pending = this.pending[seat], cell = -building;
      const assigned = new Set(members.map(m=>m.id));
      for (const task of pending.values()) if (task.cell === cell) assigned.add(task.id);
      let count = 0;
      for (const id of ids) {
        if (assigned.size >= capacity) break;
        if (assigned.has(id) || this.workingForge(seat,id) || !canTrain(rt,kind,id)) continue;
        pending.set(id,{seq,id,x:e[BLD_X+building],y:e[BLD_Y+building],cell});
        assigned.add(id);
        count++;
      }
      if (!count) return false;
      this.receipts[seat] = {x,y,cell,count};
    } else return false;
    this.latest[seat] = seq;
    return true;
  }

  // A signed map id disambiguates an attack from walking to a vacated tile.
  private attack(seat: Seat, cmd: Order, cell: number) {
    const {x,y,seq,ids} = cmd, rt = this.rt, e = rt.denseState;
    if (cmd.arms !== undefined || cmd.train !== undefined || cmd.build !== undefined) return false;
    if (cell > 0) {
      if (!roster[1-seat].includes(cell) || !this.active(cell)) return false;
    } else {
      const building = -cell, base = 30*(1-seat);
      if (building <= base || building > base+30 || e[BLD_HP+building] <= 0) return false;
    }
    const crew = ids.filter(id => available(rt,id) && !this.workingForge(seat,id));
    if (!crew.length) return false;
    for (const id of crew) this.pending[seat].set(id,{id,seq,cell,x,y,attack:true});
    this.receipts[seat] = {x,y,cell,count:crew.length,attack:true};
    this.latest[seat] = seq;
    return true;
  }

  // The native fighter can otherwise follow a moving record into the fog.
  // Disengage on the current tile. Explicit new commands always take priority.
  private stopBlindChase(seat: Seat, id: number) {
    const rt = this.rt, e = rt.denseState, type = e[UNIT_TYPE+id], order = e[UNIT_ORDER+id];
    let enemy: number;
    if (order === 2 || order === 4) enemy = e[UNIT_WORK_TARGET+id];
    else if (type === 0 || type === 1 || type === 5 || type === 6) enemy = e[UNIT_RECORD+id];
    else return;
    if (!roster[1-seat].includes(enemy) || !this.active(id)) return;
    if (this.active(enemy) && this.sight[seat].has(index(e[enemy],e[UNIT_Y+enemy]))) return;
    rt.stepLegacyA2(id,0,{x:e[id],y:e[UNIT_Y+id],run:false});
  }

  // One pending action per villager. Tapping with a different squad in the same tick
  // must not cancel the first squad. Never trust a client's team or target type.
  order(seat: Seat, input: Order) {
    if (this.finished || !input || !Number.isSafeInteger(input.seq) || input.seq <= this.latest[seat]) return false;
    const {x, y, seq} = input;
    const group = input.ids;
    if (!Array.isArray(group) || group.length > roster[seat].length ||
        new Set(group).size !== group.length || group.some(id => !roster[seat].includes(id))) return false;
    const seen = this.sight[seat];
    if (!inside(x) || !inside(y) || !seen.has(index(x,y))) return false;
    if (input.attack !== undefined) {
      return input.attack === this.rt.gridC[y][x] && this.attack(seat,input,input.attack);
    }
    if (input.train !== undefined) return this.train(seat,input,-this.rt.gridC[y][x]);
    if (input.arms !== undefined) return this.weaponOrder(seat,input,-this.rt.gridC[y][x]);
    const ids = group.filter(id => this.active(id) && !this.workingForge(seat,id));
    if (!ids.length) return false;
    if (input.build !== undefined) {
      if (this.plans[seat] || !this.canBuild(seat,input.build,x,y)) return false;
      this.plans[seat] = {x,y,ids,seq,build:input.build};
      this.latest[seat] = seq;
      return true;
    }
    const cell = this.rt.gridC[y][x];
    if (cell < -30*seat && cell >= -30*(seat+1) && this.rt.denseState[BLD_KIND-cell] >= 12) {
      if (this.plans[seat] || !siteCrew(this.rt,-cell).free) return false;
      this.plans[seat] = {x,y,ids,seq};
      this.latest[seat] = seq;
      return true;
    }
    if (cell !== 0 && cell !== -124 && cell !== -125) return false;

    // Closest matching visible resource (or free tile) first. Rotate tie breaks
    // with the map, then send the nearest available worker to each destination.
    const sign = seat ? -1 : 1;
    const targets = [];
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const tx = x + sign*dx, ty = y + sign*dy, d = dx*dx+dy*dy;
      if (d <= 9 && inside(tx) && inside(ty) && seen.has(index(tx,ty)) && this.rt.gridC[ty][tx] === cell)
        targets.push({x:tx, y:ty, d});
    }
    const free = [...ids].sort((a,b) => a-b), e = this.rt.denseState;
    for (const t of targets.sort((a,b) => a.d-b.d)) {
      if (!free.length) break;
      const distance = (id: number) => (e[UNIT_X+id]-t.x)**2 + (e[UNIT_Y+id]-t.y)**2;
      const id = free.reduce((a,b) => distance(b) < distance(a) ? b : a);
      free.splice(free.indexOf(id),1);
      this.pending[seat].set(id,{seq,id,x:t.x,y:t.y,cell});
    }
    this.receipts[seat] = {x,y,cell,count:ids.length-free.length};
    this.latest[seat] = seq;
    return true;
  }

  private summary(seat:Seat): TribeSummary {
    const e=this.rt.denseState;
    const camp=Math.max(0,e[BLD_HP+camps[seat]]);
    const villagers=roster[seat].filter(id=>e[UNIT_HP+id]>0).length;
    let buildings=0;
    for (let id=30*seat+1;id<=30*(seat+1);id++) {
      if (e[BLD_HP+id]>0 && e[BLD_KIND+id]<12) buildings++;
    }
    return {camp,villagers,buildings};
  }

  step() {
    if (this.finished) return;
    const rt = this.rt, e = rt.denseState;
    stepDemolitionDust(rt);
    stepHitEffects(rt);
    // Recheck collisions on the simulation tick and alternate placement priority.
    for (const seat of (rt.game.missionFrame & 1 ? [1,0] as const : seats)) {
      const plan = this.plans[seat];
      if (!plan) continue;
      this.plans[seat] = undefined;
      // If a later tap redirected the entire crew, do not leave an empty site.
      if (plan.ids.every(id => (this.pending[seat].get(id)?.seq ?? 0) > plan.seq)) continue;
      if (plan.build !== undefined) this.build(seat,plan);
      else this.assignSite(seat,plan,-rt.gridC[plan.y][plan.x]);
    }
    rt.duel!.fighting = false;
    for (const seat of seats) {
      for (const id of roster[seat]) {
        if (e[UNIT_HP+id] > 0 && e[UNIT_TYPE+id] >= 0 && e[UNIT_TYPE+id] < 10) rt.duel!.fighting = true;
        e[UNIT_FOOD+id] = e[UNIT_ENERGY+id] = e[UNIT_HAPPINESS+id] = 99;
        const cmd = this.pending[seat].get(id);
        if (!cmd) this.stopBlindChase(seat,id);
        // Duel practice disables autonomous idle decisions. Restore just the
        // interrupted job (or starting tile) once, unless the player redirected it.
        const back = this.afterPickup.get(id);
        if (back && (cmd || e[UNIT_TYPE+id] < 44 || e[UNIT_TYPE+id] > 49)) {
          this.afterPickup.delete(id);
          if (!cmd && this.active(id) && e[UNIT_TYPE+id] === 69 && rt.gridC[back.y]?.[back.x] === back.cell)
            rt.stepLegacyA2(id,back.cell,{x:back.x,y:back.y,run:false});
        }
        if (cmd && this.active(id) && rt.gridC[cmd.y][cmd.x] === cmd.cell) {
          if (cmd.attack) rt.duel!.fighting = true;
          if (cmd.pickup !== undefined) {
            orderStorePickup(e,id,cmd.x,cmd.y,cmd.pickup,true);
            const job = e[UNIT_JOB_TYPE+id];
            const cell = job === 11 ? -124 : job === 14 ? -125 : 0;
            this.afterPickup.set(id,{x:e[UNIT_HOME_X+id],y:e[UNIT_HOME_Y+id],cell});
            continue;
          }
          const workplace = cmd.cell < -30*seat && cmd.cell >= -30*(seat+1) &&
            (e[BLD_KIND-cmd.cell] === 0 || trainingKinds.includes(e[BLD_KIND-cmd.cell]));
          if (workplace &&
              e[UNIT_SAVED_TYPE+id] === 69 && [83,84,85].includes(e[UNIT_TYPE+id])) {
            rt.changeEntityType(id,69);
          }
          // Interrupt cosmetic idle animations for stationary villagers only.
          // Otherwise their remaining frames can decide a race for a busy entrance.
          if (cmd.cell < 0 && cmd.cell >= -60 && e[UNIT_TYPE+id] === 69 &&
              e[UNIT_OFFSET_X+id] === 0 && e[UNIT_OFFSET_Y+id] === 0) {
            if (workplace) e[5050+id] = e[UNIT_SPEED+id];
            e[UNIT_MODE+id] = 8;
            e[3030+id] = 0;
          }
          rt.stepLegacyA2(id, cmd.cell, {x:cmd.x, y:cmd.y, run:false});
        }
      }
      this.ack[seat] = this.latest[seat];
      this.pending[seat].clear();
    }
    rt.stepFrame({map: rt.gridC, updateSubsystem: () => {
      stepBuildingEconomy(rt);
      rt.stepSubsystemFrame();
    }});
    this.reveal();
    // Decide only after BOTH teams acted. Destruction sets HP to -1 while
    // the dust is still visible. Waiting for slot removal would allow extra hits.
    // With both camps standing a surviving villager (including one indoors)
    // can still act. Once both rosters are empty the duel cannot progress.
    const destroyed=e[BLD_HP+camps[0]]<=0 || e[BLD_HP+camps[1]]<=0;
    if (!destroyed && roster.some(side=>side.some(id=>e[UNIT_HP+id]>0))) return;
    const a=this.summary(0), b=this.summary(1);
    const winner=!destroyed ? "draw" : a.camp ? 0 : b.camp ? 1 : "draw";
    this.result={winner,tribes:[a,b]};
  }

  // Terrain is remembered by this seat only. Actors are replaced on every packet.
  view(seat: Seat, snapshot=false, catchUp=false): View {
    const rt = this.rt, e = rt.denseState, seen = this.sight[seat], known = this.known[seat];
    const [,food,wood,stone,bones] = rt.mainArrays.aShort[seat];
    const packet: View = {frame:rt.game.missionFrame, seat, ack:this.ack[seat],
      food,wood,stone,bones, weapons:stock(rt,seat), armouries:{}, schools:{}, visible:[...seen], actors:[], indoors:[], buildings:[], terrain:[], hits:[], dust:[]};
    if (this.result) packet.result=this.result;
    if (this.receipts[seat] && this.ack[seat] === this.latest[seat]) {
      packet.receipt = this.receipts[seat];
      this.receipts[seat] = undefined;
    }
    const dirty=this.dirty[seat];
    if (snapshot) {
      // An accepted order may still be waiting for the next simulation step.
      packet.accepted=this.latest[seat];
      packet.terrain=Array.from(known.values());
      dirty.clear();
    } else {
      // A scout may have moved back before a slow client received the tile.
      // Only use the last observation, never read a hidden tile from the map.
      for (const key of dirty) if (catchUp || seen.has(key)) {
        packet.terrain.push(known.get(key)!);
        dirty.delete(key);
      }
    }
    for (let id=1; id<=60; id++) {
      if (e[BLD_HP+id] <= 0) continue;
      const x=e[BLD_X+id], y=e[BLD_Y+id], kind=e[BLD_KIND+id];
      const own = (id > 30 ? 1 : 0) === seat;
      // Rotation swaps the near and far corners. Either player can see a
      // building when any part of its footprint is visible.
      if (!own && !visibleFootprint(rt,seen,kind,x,y)) continue;
      if (own && trainingKinds.includes(kind)) packet.schools[id] = school(rt,seat,id);
      if (own && kind === 0) {
        const state = forge(rt,seat,id);
        if (state) packet.armouries[id] = state;
      }
      // The exclamation mark on a site asks for a worker. Include the dispatched
      // crew even before arrival, without revealing its identity to the opponent.
      const owner = !own ? 0 : kind >= 12 ? siteCrew(rt,id).crew.values().next().value ?? 0 : e[BLD_OWNER+id];
      packet.buildings.push([id,kind,x,y,e[BLD_HP+id],e[BLD_MAX_HP+id],
        own && kind >= 12 ? e[BLD_PLANNED_KIND+id] : -1, owner]);
    }
    for (const side of seats) for (const id of roster[side]) {
      const active = this.active(id);
      if (!active && seat === side && e[UNIT_HP+id] > 0) {
        packet.indoors.push(id);
        // A fresh page has no prior portrait/HP for an indoor squad member.
        if (snapshot || catchUp) (packet.indoorPoses??=[]).push([id,pose.map(offset=>e[offset+id])]);
      }
      if (active && seen.has(index(e[UNIT_X+id],e[UNIT_Y+id]))) {
        const actor: View["actors"][number] = {id, fields: pose.map(offset => e[offset + id])};
        if (seat === side) actor.cargo = load.map(offset => e[offset+id]);
        packet.actors.push(actor);
      }
    }
    // Only transmit effects attached to visible records. A hit on a building
    // also has a tile offset that may be outside the recipient's sight.
    const {d:hit,e:dust} = rt.mainArrays;
    for (let i=0;i<40;i++) {
      if (!hit[0][i]) continue;
      const id = hit[5][i], offset=hit[2][i], unit=hit[6][i]===1;
      if (unit) {
        if (!packet.actors.some(a=>a.id===id)) continue;
      } else if (!packet.buildings.some(b=>b[0]===id) ||
          !seen.has(index(e[BLD_X+id]+(offset&15),e[BLD_Y+id]+((offset>>4)&15)))) continue;
      packet.hits.push([unit?id:-id,offset,hit[0][i],hit[1][i]]);
    }
    for (let i=0;i<30;i++) {
      const id=dust[0][i];
      if (!id || dust[2][i]!==3) continue;
      if ((id>30 ? 1 : 0)===seat || visibleFootprint(rt,seen,e[BLD_KIND+id],e[BLD_X+id],e[BLD_Y+id]))
        packet.dust.push([id,dust[1][i]]);
    }
    return packet;
  }
}
