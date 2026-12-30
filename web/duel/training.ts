import type { LegacyRuntimeState } from "../src/core/LegacyRuntimeState";
import { T_BUILDING, T_ITEM_CLASS } from "../src/core/DataTables";
import { BLD_KIND, BLD_LEVEL, UNIT_GENDER, UNIT_HELD_ITEM, UNIT_HP, UNIT_MELEE_SKILL,
  UNIT_ORDER, UNIT_RANGED_SKILL, UNIT_RECORD, UNIT_SCOUT_SKILL, UNIT_SLOT,
  UNIT_TYPE, UNIT_WORK_TARGET } from "../src/core/DenseLayout";
import { eligible } from "./armoury";
import { roster, type School, type Seat } from "./shared";

const skill = (kind:number) => kind===1 ? UNIT_MELEE_SKILL : kind===5 ? UNIT_RANGED_SKILL : UNIT_SCOUT_SKILL;

export function canTrain(rt:LegacyRuntimeState, kind:number, id:number) {
  const e = rt.denseState;
  if (!eligible(rt,id) || e[skill(kind)+id] >= 5) return false;
  const weapon = rt.packedBytes[rt.packedOffsets[T_ITEM_CLASS]+e[UNIT_HELD_ITEM+id]];
  return kind === 9 || (kind === 1 ? weapon === -1 : weapon >= 0);
}

// The door still decides admission. Include orders already sent and walkers
// here so that a second tap cannot dispatch a queue before the first arrival.
export function school(rt:LegacyRuntimeState, seat:Seat, building:number): School {
  const e = rt.denseState, kind = e[BLD_KIND+building];
  const capacity = rt.packedBytes[rt.packedOffsets[T_BUILDING]+(e[BLD_LEVEL+building]-1)*26+kind];
  const members: School["members"] = [];
  for (const id of roster[seat]) {
    if (e[UNIT_HP+id] <= 0) continue;
    const type = e[UNIT_TYPE+id];
    const ordered = e[UNIT_ORDER+id] === 2 && e[UNIT_WORK_TARGET+id] === -building;
    const here = e[UNIT_RECORD+id] === building;
    const inside = here && e[UNIT_SLOT+id] >= 0;
    const walking = here && type === (kind===1 ? 61 : kind===5 ? 72 : 100);
    if (!ordered && !inside && !walking) continue;
    members.push({id,level:e[skill(kind)+id],gender:e[UNIT_GENDER+id],
      inside,canLeave:inside && type !== 59 && type !== 87 && e[UNIT_ORDER+id] < 2});
  }
  return {capacity,members};
}
