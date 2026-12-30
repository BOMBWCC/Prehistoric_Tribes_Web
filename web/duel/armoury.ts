import type { LegacyRuntimeState } from "../src/core/LegacyRuntimeState";
import { BLD_OWNER, UNIT_CARRY_AMOUNT, UNIT_FLAGS, UNIT_HELD_ITEM, UNIT_JOB_TYPE,
  UNIT_ORDER, UNIT_RECORD, UNIT_TYPE, UNIT_WORK_TARGET, UNIT_Y } from "../src/core/DenseLayout";
import { available } from "../src/ui/WorkOrders";
import { stepLegacyEntityRecordCancel } from "../src/sim/units/LegacyEntityRecordCancel";
import { adjustWeaponCount } from "../src/ui/LegacyZAe";
import { forgeCodes, roster, type Forge, type Seat } from "./shared";

export function stock(rt: LegacyRuntimeState, seat: Seat) {
  const pool = rt.mainArrays.aShort[seat];
  return [pool[5], Math.floor(pool[3]/5), pool[7]];
}

// Do not divert an armourer carrying materials or finished goods, or a builder
// on a supply run. Gatherers with empty hands can resume their job after pickup.
export function eligible(rt: LegacyRuntimeState, id: number) {
  const e = rt.denseState, type = e[UNIT_TYPE+id];
  return available(rt,id) && !e[UNIT_CARRY_AMOUNT+id] && !(e[UNIT_FLAGS+id]&96) &&
    e[UNIT_ORDER+id] !== 2 && !(type >= 44 && type <= 50) &&
    ![56,58,78].includes(e[UNIT_JOB_TYPE+id]) && type !== 77 && type !== 58;
}

export function canEquip(rt: LegacyRuntimeState, id: number) {
  return eligible(rt,id) && rt.denseState[UNIT_HELD_ITEM+id] === 9;
}

export function forge(rt: LegacyRuntimeState, seat: Seat, building: number): Forge | undefined {
  const row = rt.mainArrays.aByte3[seat].find(r => r[11] === building);
  if (!row) return;
  const e = rt.denseState, owner = e[BLD_OWNER+building];
  const worker = owner || roster[seat].find(id =>
    (e[UNIT_ORDER+id] === 2 && e[UNIT_WORK_TARGET+id] === -building) ||
    (e[UNIT_TYPE+id] === 58 && e[UNIT_RECORD+id] === building)) || 0;
  const busy = owner && e[UNIT_TYPE+owner] !== 58 ? row[10] : -1;
  const canRelease = !!owner && busy === -1 && e[UNIT_RECORD+owner] === building &&
    rt.gridC[e[UNIT_Y+owner]][e[owner]] !== owner;
  return {worker,busy,canRelease,counts:Array.from(row.subarray(0,3))};
}

export function changeQueue(rt: LegacyRuntimeState, seat: Seat, building: number, state: Forge,
  code: number, delta: -1 | 1) {
  if (!forgeCodes.includes(code)) return false;
  const row = rt.mainArrays.aByte3[seat].find(r => r[11] === building)!;
  // A committed item stays on the order until the worker deposits it.
  if (delta < 0 && row[code] <= Number(state.busy === code)) return false;
  if (delta > 0 && row[code] >= 9) return false;
  adjustWeaponCount(row,code,undefined,code,9,delta);
  return true;
}

export function release(rt: LegacyRuntimeState, building: number, worker: number) {
  stepLegacyEntityRecordCancel(rt.denseState, rt.gridC, worker, building, true, true,
    record => rt.completeEntityRecord(record));
}
