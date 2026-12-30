import type { LegacyRuntimeState } from "../src/core/LegacyRuntimeState";
import { UNIT_RANGED_SKILL, UNIT_MELEE_SKILL, UNIT_HP, UNIT_MAX_HP, UNIT_FOOD, UNIT_ENERGY,
  UNIT_HAPPINESS, UNIT_PORTRAIT, UNIT_CARRY_CAPACITY, UNIT_GATHER_SKILL, UNIT_SORCERY_SKILL,
  UNIT_BUILD_SKILL, UNIT_SCOUT_SKILL } from "../src/core/DenseLayout";
import { footprint, roster, SIZE } from "./shared";

export const seats = [0, 1] as const;
// The second opening record on each side is its one starting camp.
export const camps = [2,32] as const;
const spawn = [[0,0], [-1,1], [1,1], [-1,-1], [1,-1], [-2,0], [0,2], [-2,2], [2,2], [-2,-2], [2,-2]];
// Random traits and the original computer's bonuses. Keep record links and destinations local.
const traits = [UNIT_RANGED_SKILL, UNIT_MELEE_SKILL, UNIT_HP, UNIT_MAX_HP, UNIT_FOOD, UNIT_ENERGY,
  UNIT_HAPPINESS, UNIT_PORTRAIT, UNIT_CARRY_CAPACITY, 5151, UNIT_GATHER_SKILL, 7070, 7171, 7272,
  UNIT_SORCERY_SKILL, UNIT_BUILD_SKILL, UNIT_SCOUT_SKILL];

export function opening(rt: LegacyRuntimeState) {
  const e = rt.denseState;

  // Complete the ground first. A grove can extend across the middle column.
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE/2; x++) {
    rt.gridB[y][x] = rt.gridB[SIZE-1-y][SIZE-1-x] = ((x * 17 + y * 19 + x * y) % 13) % 3;
  }
  for (const seat of seats) {
    const turn = (n: number, width = 1) => seat ? SIZE - n - width : n;
    const stock = rt.mainArrays.aShort[seat];
    stock.set([10,20,10,5],1);
    for (const [slot,[kind, left, top]] of [[6,13,31], [3,16,25]].entries()) {
      const {w,h} = footprint(rt,kind);
      const x = turn(left,w), y = turn(top,h);
      const id = rt.placeEntity(rt.gridC, seat, kind, x, y, 1, true, -1, rt.buildingPlacementOptions());
      if (id !== slot + seat*30 + 1) throw new Error("Unexpected building slot");
    }
    for (const [n, [dx,dy]] of spawn.entries()) {
      const x = turn(18+dx), y = turn(32+dy);
      const id = rt.allocateRecord(rt.gridC, seat, x, y, 20, 0, {...rt.recordOptions(), aw:2});
      if (id !== roster[seat][n] || rt.gridC[y][x] !== id) throw new Error("Invalid spawn");
      if (seat) for (const offset of traits) e[offset+id] = e[offset+id-50];
    }
    stock[17] = roster[seat][0];

    // Leave the central approach open. Secondary groves reward exploring beyond camp.
    function patch(cx: number, cy: number, kind: -124 | -125, cells: number[][]) {
      for (const [i,[dx,dy]] of cells.entries()) {
        const x = turn(cx+dx), y = turn(cy+dy);
        if (rt.gridC[y][x]) throw new Error("Overlapping resource");
        rt.gridC[y][x] = kind;
        rt.gridB[y][x] = kind === -124 ? 183 + (i === 0 ? 1 : i % 16) : 66 + i % 10;
      }
    }
    const grove = [[0,0],[-2,0],[2,0],[-1,1],[1,1],[3,1],[-3,1],[-2,2],[0,2],[2,2],[-4,2],[4,2],[-3,3],[-1,3],[1,3],[3,3]];
    const rocks = [[0,0],[0,2],[1,1],[1,-1],[2,0],[2,2],[2,-2],[1,-3]];
    for (const [x,y] of [[18,36],[10,23],[7,46],[17,12],[27,42],[28,19],[23,53]])
      patch(x,y,-124,grove);
    for (const [x,y] of [[21,28],[8,36],[13,50],[24,11],[28,36]])
      patch(x,y,-125,rocks);
  }
}
