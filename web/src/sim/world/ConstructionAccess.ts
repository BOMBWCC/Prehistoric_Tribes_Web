import { T_BUILDING } from "../../core/DataTables";

export function mirroredWorkplace(kind:number) {
  return kind === 0 || kind === 1 || kind === 5 || kind === 9 || (kind >= 12 && kind <= 19);
}

type Tables = { packedBytes: Int8Array; packedOffsets: Int16Array };
type Approach = { dx: number; dy: number; facing: number };

/** In a duel both sides may use the original work positions and their 180°
 * counterparts. This changes access, never the number of jobs at a site. */
export function siteApproaches(data: Tables, kind: number, reverse: boolean): Approach[] {
  const at = (row: number, i: number) => data.packedBytes[data.packedOffsets[row]+i];
  const width = at(T_BUILDING,104+kind), height = at(T_BUILDING,130+kind);
  const result: Approach[] = [];
  // Resolve equal distances in the same order relative to each player's camp.
  for (const flip of [reverse, !reverse]) {
    for (let i=0; i<at(20,kind); i++) {
      const slot = kind*3+i;
      const dx = at(22,slot), dy = at(23,slot), facing = at(21,slot);
      result.push(flip ? {dx:width-1-dx, dy:height-1-dy, facing:(facing+4)&7} : {dx,dy,facing});
    }
  }
  return result;
}
