import { UNIT_AGE, UNIT_MODE, UNIT_ORDER, UNIT_TARGET_X, UNIT_TARGET_Y, UNIT_TYPE, UNIT_Y } from "../../core/DenseLayout";
import type { LegacySubsystemEntityPathStepInput as Step } from "./LegacySubsystemEntityPathStep";

function walking(e: Int8Array, id: number): boolean {
  return id > 0 && id <= 50 && e[UNIT_AGE + id] >= 12 &&
    e[UNIT_TYPE + id] === 69 && e[UNIT_ORDER + id] === 1;
}

// Return the lateral offset of the other walker's exit. A diagonal exit
// needs its own free tile, so the waiting villager must take the opposite side.
function crossing(input: Step, x: number, y: number, dx: number, dy: number, entering: boolean): number | undefined {
  const { state: e, gridC, route } = input;
  const nx = x + dx, ny = y + dy;
  const building = (v: number) => v < 0 && v >= -60;
  if (!building(gridC[ny - dx]?.[nx + dy]) || !building(gridC[ny + dx]?.[nx - dy])) return;
  for (let d = 0; d <= 7; d++) {
    const other = gridC[y + d * dy]?.[x + d * dx];
    if (other === 0 || other === -128 || other === input.id) continue;
    if (!walking(e, other)) return;
    const cursor = e[707 + other], length = e[808 + other];
    // An order issued on the same tick can still be waiting for its first route.
    // Its destination may prompt a sidestep, but never keep someone waiting.
    if (entering && d > 1 && length === 0 && e[UNIT_MODE + other] === 16) {
      const tx = e[UNIT_TARGET_X + other] - x, ty = e[UNIT_TARGET_Y + other] - y;
      if (tx * dx + ty * dy < 0 && tx * dy + ty * dx === 0) return 0;
    }
    if (cursor <= 0 || cursor > length || (e[UNIT_MODE + other] & 255) > 7) return;
    const xs = route[0][other], ys = route[1][other];
    // The cursor advances at reservation time. The last two waypoints may
    // still be the occupied tile and the one the walker is stepping onto.
    if (d === 0) return 0;
    for (let i = Math.max(0, cursor - 2); i < length - 1 && i <= cursor + d; i++) {
      if (xs[i] !== nx || ys[i] !== ny) continue;
      const ex = xs[i + 1] - x, ey = ys[i + 1] - y;
      if (ex * dx + ey * dy !== 0 || (i + 2 === length && !ex && !ey)) return;
      return ex * dy + ey * dx;
    }
    return;
  }
}

/** A passing place is two ordinary waypoints. Recheck traffic at the side
 * each tick so a cancelled or redirected order immediately releases the gap. */
export function yieldAtEntrance(input: Step): boolean {
  const { state: e, gridC, route, id } = input;
  if (input.team !== 0 || !walking(e, id) || (e[UNIT_MODE + id] & 255) > 7) return false;
  const xs = route[0][id], ys = route[1][id];
  const i = e[707 + id], length = e[808 + id];
  if (!xs || !ys || i < 0 || length > xs.length || length > ys.length) return false;
  const x = e[id], y = e[UNIT_Y + id], dx = xs[i] - x, dy = ys[i] - y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return false;
  if (i > 0 && i + 1 < length && xs[i - 1] === x && ys[i - 1] === y) {
    const ax = xs[i + 1] - xs[i], ay = ys[i + 1] - ys[i];
    if (Math.abs(ax) + Math.abs(ay) === 1 && ax * dx + ay * dy === 0 &&
        crossing(input, xs[i], ys[i], ax, ay, false) !== undefined) return true;
  }
  const traffic = crossing(input, x, y, dx, dy, true);
  if (traffic === undefined || length + 2 > xs.length) return false;
  for (const side of [-1, 1]) {
    if (side === traffic) continue;
    const px = x + side * dy, py = y + side * dx;
    if (px < 0 || py < 0 || px >= input.mapWidth || py >= input.mapHeight ||
        gridC[py]?.[px] !== 0 || !((input.visibilityBits[0][px >> 5][py] >>> (px & 31)) & 1)) continue;
    xs.copyWithin(i + 2, i, length);
    ys.copyWithin(i + 2, i, length);
    xs[i] = px; ys[i] = py;
    xs[i + 1] = x; ys[i + 1] = y;
    e[808 + id] = length + 2;
    break;
  }
  return false;
}
