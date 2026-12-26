import type { LegacyRuntimeState } from "../core/LegacyRuntimeState";
import { UNIT_HP, UNIT_SELECTION } from "../core/DenseLayout";
import type { Tile } from "../TouchMap";

export type SquadRow = 2 | 3;
export const SQUADS = [2, 3] as const;

// The saved rows are authoritative. The selection mark can temporarily be 4
// even for a squad member, so it cannot tell us whom a transfer will affect.
export function members(rt: LegacyRuntimeState, row: number): number[] {
  return [...new Set(rt.mainArrays.aByte[row] ?? [])].filter(id =>
    id > 0 && id <= 50 && rt.denseState[UNIT_HP + id] > 0);
}

export function inBox(rt: LegacyRuntimeState, a: Tile, b: Tile): number[] {
  const ids = new Set<number>();
  for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) {
    for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) {
      const id = rt.gridC[y]?.[x] ?? 0;
      if (id > 0 && id <= 50 && rt.denseState[UNIT_HP + id] > 0) ids.add(id);
    }
  }
  return [...ids];
}

export function restoreSquadMarks(rt: LegacyRuntimeState) {
  const rows = rt.mainArrays.aByte;
  for (const row of SQUADS) {
    for (const id of rows[row]) if (id > 0) rt.denseState[UNIT_SELECTION + id] = row;
  }
  // A disband during a temporary selection must preserve the selection rings.
  for (const id of rows[4]) if (id > 0) rt.denseState[UNIT_SELECTION + id] = 4;
}

/** Commit only after a tap on a free slot or explicit confirmation. An empty
 * replacement disbands the squad without touching any member's orders. */
export function writeSquad(rt: LegacyRuntimeState, target: SquadRow, ids: number[]) {
  const rows = rt.mainArrays.aByte;
  const other = target === 2 ? 3 : 2;
  const remaining = members(rt, other).filter(id => !ids.includes(id));
  for (const id of rows[target]) {
    if (id > 0 && rt.denseState[UNIT_SELECTION + id] === target) rt.denseState[UNIT_SELECTION + id] = 0;
  }
  rows[target].fill(0);
  rows[target].set(ids);
  if (ids.length) {
    rows[other].fill(0);
    rows[other].set(remaining);
    rows[4].fill(0);
  }
  restoreSquadMarks(rt);
}
