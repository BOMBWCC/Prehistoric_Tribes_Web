import type { LegacyRuntimeState } from "../../core/LegacyRuntimeState";
import {
  BLD_HP, BLD_KIND, BLD_OWNER, BLD_WORK, UNIT_HP, UNIT_ORDER, UNIT_RECORD, UNIT_SLOT,
  UNIT_TARGET_X, UNIT_TARGET_Y, UNIT_TYPE, UNIT_X, UNIT_Y,
} from "../../core/DenseLayout";

// The simulation calls this at the door, after checking the building, owner,
// level and capacity. An approach or a tap never reserves a spot.
export class BuildingAdmission {
  private readonly patients = new Map<number, Set<number>>();

  clear() { this.patients.clear(); }

  decide(rt: LegacyRuntimeState, id: number, record: number, available: boolean) {
    const e = rt.denseState;
    const base = rt.duel && id > 50 ? 30 : 0;
    if ((id > 50 && !rt.duel) || record <= base || record > base+30 || e[BLD_HP + record] <= 0 || e[BLD_WORK + record]) return;
    const kind = e[BLD_KIND + record], type = e[UNIT_TYPE + id];
    if ((kind === 1 && type === 61) || (kind === 5 && type === 72) || (kind === 9 && type === 100)) {
      if (available) return;
      // Do not retry the door or move to a second school. Let idle AI
      // resume the previous job or walk back to the villager's home tile.
      rt.selectEntityTypeAfterQ(id);
      return "leave";
    }
    if (id > 50 || kind !== 8 || type !== 51) return;
    if (!e[BLD_OWNER + record]) {
      this.patients.delete(record);
      return;
    }
    const waiting = this.patients.get(record) ?? new Set<number>();
    this.patients.set(record, waiting);
    // Only live patients still waiting on their approach tile can block
    // the next patient. Redirects and exits release it.
    for (const unit of waiting) {
      if (e[UNIT_TYPE + unit] !== 51 || e[UNIT_RECORD + unit] !== record ||
          e[UNIT_HP + unit] <= 0 || e[UNIT_SLOT + unit] >= 0 || e[UNIT_ORDER + unit] >= 2 ||
          e[UNIT_X + unit] !== e[UNIT_TARGET_X + unit] || e[UNIT_Y + unit] !== e[UNIT_TARGET_Y + unit])
        waiting.delete(unit);
    }
    waiting.add(id);
    if (!available || waiting.values().next().value !== id) return "wait";
    waiting.delete(id);
  }
}
