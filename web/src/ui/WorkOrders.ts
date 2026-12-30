import type { LegacyRuntimeState } from "../core/LegacyRuntimeState";
import { T_BUILDING } from "../core/DataTables";
import {
  BLD_HP, BLD_KIND, BLD_LEVEL, BLD_OWNER, BLD_PLANNED_KIND, BLD_WORKERS, BLD_X, BLD_Y,
  UNIT_AGE, UNIT_BUILD_SKILL, UNIT_CARRY_AMOUNT, UNIT_FLAGS, UNIT_HAPPINESS, UNIT_HELD_ITEM,
  UNIT_HOME_X, UNIT_HOME_Y, UNIT_HP, UNIT_JOB_TYPE, UNIT_ORDER, UNIT_RECORD, UNIT_SAVED_TYPE,
  UNIT_SLOT, UNIT_TYPE, UNIT_WORK_TARGET, UNIT_X, UNIT_Y,
} from "../core/DenseLayout";

export function available(rt: LegacyRuntimeState, id: number): boolean {
  const e = rt.denseState;
  return e[UNIT_HP + id] > 0 && e[UNIT_AGE + id] >= 12 && e[UNIT_HAPPINESS + id] >= 10
    && rt.gridC[e[UNIT_Y + id]]?.[e[UNIT_X + id]] === id
    && ![109, 110, 111].includes(e[UNIT_TYPE + id]);
}

export function idle(rt: LegacyRuntimeState, id: number): boolean {
  const e = rt.denseState;
  const type = e[UNIT_TYPE + id];
  return (type === 69 || (type === 84 && e[UNIT_SAVED_TYPE + id] === 69))
    && e[UNIT_JOB_TYPE + id] === 69 && e[UNIT_ORDER + id] === 0 && e[UNIT_SLOT + id] < 0
    && e[UNIT_HELD_ITEM + id] === 9 && !e[UNIT_CARRY_AMOUNT + id] && !(e[UNIT_FLAGS + id] & 96);
}

export type WorkReceipt = { assigned: number[]; total: number; full: boolean };

/** A site has a limited number of places. Count workers fetching materials and
 * inbound orders too, before the simulation has added them to BLD_WORKERS. */
export function siteCrew(rt: LegacyRuntimeState, site: number) {
  const e = rt.denseState, kind = e[BLD_KIND + site];
  const table = rt.packedOffsets[T_BUILDING];
  const capacity = rt.packedBytes[table + (e[BLD_LEVEL + site] - 1) * 26 + kind];
  const finished = e[BLD_HP + site] >= rt.packedBytes[table + 182 + e[BLD_PLANNED_KIND + site]];
  const crew = new Set<number>();
  const base = site > 30 ? 50 : 0;
  for (let id = base+1; id <= base+50; id++) {
    if (e[UNIT_HP + id] <= 0) continue;
    // A failed material pickup leaves a stale owner and home on the site.
    // Duel workers have no automatic recruitment pass to wake them up.
    if (rt.duel && e[UNIT_ORDER + id] === 0 && [69,83,84].includes(e[UNIT_TYPE + id])) continue;
    const ordered = e[UNIT_ORDER + id] === 2 && e[UNIT_WORK_TARGET + id] === -site;
    const inbound = e[UNIT_TYPE + id] === 77 && e[UNIT_RECORD + id] === site;
    const builder = (e[UNIT_JOB_TYPE + id] === 56 || e[UNIT_JOB_TYPE + id] === 78)
      && e[UNIT_HOME_X + id] === e[BLD_X + site] && e[UNIT_HOME_Y + id] === e[BLD_Y + site];
    if (ordered || inbound || builder || id === e[BLD_OWNER + site]) crew.add(id);
  }
  const free = finished ? 0 : Math.max(0, capacity - Math.max(crew.size, e[BLD_WORKERS + site]));
  return { crew, free };
}

/** Touch only. A receipt means orders sent or already in progress, not production guaranteed. */
export function orderGroupWork(rt: LegacyRuntimeState, cell: number, x: number, y: number, run: boolean): WorkReceipt | null {
  const row = rt.mainArrays.aByte[rt.game.selectionGroup];
  if (!row || !row[1]) return null;
  const e = rt.denseState;
  const site = cell < 0 && cell >= -30 && e[BLD_KIND - cell] >= 12;
  const resource = cell === -124 || cell === -125 || (cell <= -61 && cell >= -110);
  if ((!site && !resource) || rt.occupancyClass(x, y) === 2) return null;

  const group = [...new Set(row)].filter(id => id > 0 && id <= 50 && e[UNIT_HP + id] > 0);
  let candidates = group.filter(id => available(rt, id));
  const assigned: number[] = [];
  let full = false;
  if (site) {
    const { crew, free } = siteCrew(rt, -cell);
    assigned.push(...group.filter(id => crew.has(id)));
    const distance = (id: number) => (x - e[UNIT_X + id]) ** 2 + (y - e[UNIT_Y + id]) ** 2;
    candidates = candidates.filter(id => !crew.has(id));
    full = candidates.length > free;
    candidates.sort((a, b) => Number(idle(rt, b)) - Number(idle(rt, a))
      || e[UNIT_BUILD_SKILL + b] - e[UNIT_BUILD_SKILL + a] || distance(a) - distance(b));
    candidates = candidates.slice(0, free);
  }
  for (const id of candidates) {
    rt.stepLegacyA2(id, cell, { x, y, run });
    assigned.push(id);
  }
  return { assigned, total: group.length, full };
}
