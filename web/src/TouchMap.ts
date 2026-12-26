import { BuildingAdmission } from "./sim/tribe/BuildingAdmission";
import { T_BUILDING } from "./core/DataTables";
import { BLD_KIND, RES_KIND, UNIT_AGE } from "./core/DenseLayout";
import type { LegacyRuntimeState } from "./core/LegacyRuntimeState";
import { orderGroupWork, type WorkReceipt } from "./ui/WorkOrders";

export type Tile = { x: number; y: number };

/** Map gestures use absolute tiles. Only a visible preview or a live box
 * owns a position. An issued order keeps a read-only visual acknowledgement. */
export class TouchMap {
  readonly admission = new BuildingAdmission();
  preview: Tile | null = null;
  boxStart: Tile | null = null;
  boxEnd: Tile | null = null;
  feedback: { tx: number; ty: number; icon: number; at: number; work: WorkReceipt | null } | null = null;

  constructor(private readonly rt: LegacyRuntimeState) {}

  select(id: number): void {
    const g = this.rt.game;
    this.feedback = null;
    g.nInt = 0; // The keypad's double press selects the entire viewport.
    g.pendingP = false;
    this.rt.stepLegacyD(id);
  }

  order(x: number, y: number, run: boolean): void {
    const rt = this.rt, g = rt.game;
    if (g.barMode !== 1) return;
    const cell = rt.gridC[y]?.[x] ?? 0;
    if (cell > 0 && cell <= 50) return;
    g.pendingP = false;
    g.nInt = 0;
    g.animStep = 0;
    const work = orderGroupWork(rt, cell, x, y, run);
    if (!work) rt.stepLegacyE(cell, { x, y, run });
    const icon = cell === -124 ? 44 : cell === -125 ? 45
      : cell <= -61 && cell >= -110 ? (rt.denseState[RES_KIND - (cell + 61)] === 7 ? 46 : 43)
      : cell < 0 && cell >= -30 && rt.denseState[BLD_KIND - cell] !== 10 ? 41
      : cell >= 101 && cell <= 122 ? 43 : 35;
    this.feedback = rt.occupancyClass(x, y) === 2 ? null : { tx: x, ty: y, icon, at: performance.now(), work };
  }

  /** Weapons and spells aimed at people share bar 3, but have no draggable map tile. */
  get placing(): boolean {
    const g = this.rt.game;
    return g.loopMode === 1 && g.barMode === 3 && g.cSInt >= 3;
  }

  /** Recheck the footprint on confirmation, even if a finger moved after the last tick. */
  footprint() {
    const rt = this.rt, g = rt.game;
    if (!this.placing || !this.preview) return null;
    const { x, y } = this.preview;
    const kind = g.cSInt;
    if (kind === 3 || kind === 100) return { column: x, row: y, columns: 1, rows: 1 };
    const table = rt.packedOffsets[T_BUILDING] ?? 0;
    const columns = Math.max(1, rt.packedBytes[table + 104 + kind] ?? 1);
    const rows = Math.max(1, rt.packedBytes[table + 130 + kind] ?? 1);
    return { column: x - (columns >> 1), row: y - (rows >> 1), columns, rows };
  }

  validate(): boolean {
    const rt = this.rt, g = rt.game;
    const area = this.footprint();
    if (!area) return false;
    const { column: x, row: y } = area;
    if (g.cSInt === 100) return (rt.gridC[y]?.[x] ?? -1) >= 0 && rt.occupancyClass(x, y) !== 2;
    if (g.cSInt === 3) return true;
    return rt.canPlaceFootprint(rt.gridC, x, y, g.cSInt, true);
  }

  place(): void {
    const area = this.footprint();
    if (!area || !this.validate()) return;
    this.rt.game.cRFlag = true;
    this.rt.stepLegacyX({ x: area.column, y: area.row });
    if (this.rt.game.barMode !== 3) this.preview = null;
  }

  giveTo(x: number, y: number): void {
    const rt = this.rt, g = rt.game;
    if (g.barMode !== 3 || g.cSInt > 2) return;
    const id = rt.gridC[y]?.[x] ?? 0;
    if (id < 1 || id > 50 || (rt.denseState[UNIT_AGE + id] ?? 0) < 12) return;
    g.cRInt = id;
    g.cRFlag = true;
    rt.stepLegacyX({ x, y });
    if (g.barMode === 3) rt.stepLegacyL(-1);
  }
}
