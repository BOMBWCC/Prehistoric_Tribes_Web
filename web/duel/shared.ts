import { LegacyRuntimeState } from "../src/core/LegacyRuntimeState";
import { T_BUILDING } from "../src/core/DataTables";
import { TouchMap } from "../src/TouchMap";
import type { OriginalResources } from "../src/ResourceBootstrap";
import {
  UNIT_X, UNIT_Y, UNIT_OFFSET_X, UNIT_OFFSET_Y, UNIT_DIRECTION, UNIT_SPEED, UNIT_AGE,
  UNIT_GENDER, UNIT_TYPE, UNIT_MODE, UNIT_HELD_ITEM, UNIT_HP, UNIT_MAX_HP, UNIT_CARRY_AMOUNT, UNIT_CARRY_KIND,
} from "../src/core/DenseLayout";

export const SIZE = 64;
export const TICK = 120;
export const POPULATION = 11;
export const roster = [0, 50].map(base => Array.from({length: POPULATION}, (_, i) => base+i+1));
export const swapSeat = (id: number, seat: Seat) => seat === 0 ? id : id > 50 ? id-50 : id+50;
export const swapBuilding = (id: number, seat: Seat) => seat === 0 ? id : id > 30 ? id-30 : id+30;
export type Seat = 0 | 1;
// The level-one armoury makes clubs and spears. Throwing stones come from raw stone.
export const forgeCodes = [0,2];
export const weaponArt = ["club","stone","spear"];
export type ArmsAction = { action:"staff" | "release" } | { action:"add" | "remove" | "equip"; code:number };
export type Forge = { worker:number; busy:number; counts:number[]; canRelease:boolean };
export type School = { capacity:number; members:{
  id:number; level:number; gender:number; inside:boolean; canLeave:boolean;
}[] };
export type Order = { attack?: number; train?: "join" | "leave"; arms?: ArmsAction; seq: number; ids: number[]; x: number; y: number; build?: number };
export const trainingKinds = [1,5,9];
export const buildKinds = [2,0,...trainingKinds];
export function siteType(rt: LegacyRuntimeState, kind: number) {
  return rt.packedBytes[rt.packedOffsets[T_BUILDING]+416+kind];
}
export function footprint(rt: LegacyRuntimeState, type: number) {
  const base = rt.packedOffsets[T_BUILDING]+type;
  return {w:rt.packedBytes[base+104], h:rt.packedBytes[base+130]};
}
export const index = (x: number, y: number) => y * SIZE + x;

export function visibleFootprint(rt: LegacyRuntimeState, seen: Set<number>, kind:number, x:number, y:number) {
  const {w,h} = footprint(rt,kind);
  for (let j=y;j<y+h;j++) for (let i=x;i<x+w;i++)
    if (seen.has(index(i,j))) return true;
  return false;
}

// Only the pose crosses the wire. Never send an order, path or worker record to an opponent.
// 1111 and 3030 are the animation counters used by MapScene.walkingBody.
export const pose = [UNIT_X, UNIT_Y, UNIT_OFFSET_X, UNIT_OFFSET_Y, UNIT_DIRECTION, UNIT_SPEED,
  UNIT_AGE, UNIT_GENDER, UNIT_TYPE, UNIT_MODE, UNIT_HELD_ITEM, 1111, 3030, UNIT_HP, UNIT_MAX_HP];
export const load = [UNIT_CARRY_KIND, UNIT_CARRY_AMOUNT];
export type TribeSummary = {camp:number; villagers:number; buildings:number};
export type MatchResult = {winner:Seat | "draw"; tribes:[TribeSummary,TribeSummary]};
export type View = {
  result?: MatchResult;
  accepted?: number;
  indoorPoses?: [id:number, fields:number[]][];
  frame: number; seat: Seat; food: number; wood: number; stone: number; bones: number; ack: number;
  receipt?: {attack?: boolean; x: number; y: number; cell: number; count: number};
  schools: Record<number,School>;
  weapons: number[]; armouries: Record<number,Forge>;
  hits: [cell:number,offset:number,frame:number,phase:number][];
  dust: [building:number,phase:number][];
  indoors: number[]; visible: number[]; terrain: [key: number, tile: number, obstacle: number][];
  buildings: [id: number, kind: number, x: number, y: number, hp: number, max: number, plan: number, owner: number][];
  actors: {id: number; fields: number[]; cargo?: number[]}[];
};

// Reuse the original map allocation and graphic tables, but none of its starting armies.
// A viewer starts with blank terrain and never advances a second copy of the world.
export function blankMap(data: OriginalResources) {
  const rt = new LegacyRuntimeState("duel");
  rt.touchMap = new TouchMap(rt);
  rt.withPackedData(data.pd0).withMaResource(data.ma).withTableA(data.tableA)
    .withLanguageResources(data.languageS, data.languageT, data.languageD0)
    .withLanguageTables(data.languageTables).loadLanguageResource(0).initializeOriginalLoop();
  rt.game.mission = 11;
  rt.stepMapEntry(11);
  rt.resetMapEntryAllocation(11);
  rt.game.missionFrame = 0;
  rt.game.loopMode = 1;
  rt.game.digitKey = -1;
  for (const row of rt.gridB) row.fill(0);
  for (const row of rt.gridC) row.fill(0);
  for (const layer of rt.mainArrays.aInt) for (const column of layer) column.fill(0);
  return rt;
}
