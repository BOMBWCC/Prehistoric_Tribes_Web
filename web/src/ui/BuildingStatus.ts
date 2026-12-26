import type { LegacyRuntimeState } from "../core/LegacyRuntimeState";
import { T_BUILDING } from "../core/DataTables";

const table = (rt: LegacyRuntimeState, row: number, index: number) =>
  rt.packedBytes[rt.packedOffsets[row] + index];

/** A footprint can belong to several buildings. Use the same card as WorldRuntime. */
export function previewKind(rt: LegacyRuntimeState): number {
  const kind = rt.mainArrays.r[rt.game.menuCursor];
  return kind >= 0 && kind < 12 && table(rt, T_BUILDING, 416 + kind) === rt.game.cSInt ? kind : -1;
}

/** Wood, stone, bones. Upgrades use rows 13..15 in LegacyEntityResourceCost. */
export function price(rt: LegacyRuntimeState, column: number, upgrade = false): number[] {
  return [0, 1, 2].map(i => table(rt, T_BUILDING, ((upgrade ? 13 : 10) + i) * 26 + column));
}

/** Building card artwork, indexed by building kind. */
export const BUILDING_ICONS = ["armoury", "gym", "hut", "chiefs-hut", "kitchen", "range", "store", "disco", "sanctuary", "pia-center", "nursery", "tower"];
