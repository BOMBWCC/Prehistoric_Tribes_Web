import type { LegacyRuntimeState } from "../core/LegacyRuntimeState";
import {
  BLD_HP, BLD_KIND, BLD_X, BLD_Y, UNIT_CARRY_AMOUNT, UNIT_FLAGS, UNIT_HELD_ITEM,
  UNIT_ORDER, UNIT_TYPE,
} from "../core/DenseLayout";
import { available } from "./WorkOrders";
import { members } from "./TouchSquads";
import { orderStorePickup } from "./LegacyZAg";

/** True when a group command was handled, even if nobody can take this item.
 * Falling through to the legacy group command would order everyone. */
export function equipGroup(rt: LegacyRuntimeState, code: number): boolean {
  const g = rt.game, e = rt.denseState, store = g.qCounter;
  if (g.loopMode !== 1 || g.barMode !== 2 || g.choosingChief || g.kByte ||
      store < 1 || store > 30 || e[BLD_KIND + store] !== 6 || e[BLD_HP + store] <= 0 ||
      !rt.mainArrays.aByte[g.selectionGroup]?.[0]) return false;

  // The panel only offers stocked items. Do not reserve any en route.
  for (const id of members(rt, g.selectionGroup)) {
    const type = e[UNIT_TYPE + id];
    if (!available(rt, id) || (type >= 44 && type <= 50) ||
        (e[UNIT_FLAGS + id] & 96) || e[UNIT_ORDER + id] === 2) continue;
    const loaded = e[UNIT_CARRY_AMOUNT + id] > 0;
    if (code === 29 ? !loaded : loaded || e[UNIT_HELD_ITEM + id] !== 9) continue;
    orderStorePickup(e, id, e[BLD_X + store], e[BLD_Y + store], code, true);
  }
  return true;
}
