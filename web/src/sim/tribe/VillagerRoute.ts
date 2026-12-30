import { T_BUILDING } from "../../core/DataTables";
import { BLD_KIND, BLD_X, BLD_Y, UNIT_AGE, UNIT_CARRY_AMOUNT, UNIT_HP, UNIT_ORDER, UNIT_RECORD, UNIT_SPEED, UNIT_TARGET_X, UNIT_TARGET_Y, UNIT_TYPE, UNIT_Y } from "../../core/DenseLayout";
import { deriveLegacyEntityB } from "../units/LegacyEntityTypeChange";
import type { LegacyRuntimeState } from "../../core/LegacyRuntimeState";

// A* only smooths local segments. Builders can also drop closed loops on longer trips.
const LIMIT = 24;
const MAX_EXPANSIONS = 96;
const SIDE = 2 * LIMIT + 3; // include a border so an east/west step cannot wrap
const CENTER = LIMIT + 1;
const ORIGIN = CENTER * SIDE + CENTER;
const directions = [1, SIDE + 1, SIDE, SIDE - 1, -1, -SIDE - 1, -SIDE, 1 - SIDE];

// Synchronous scratch space, never part of the simulation or a save. Only entries marked
// in best are live (0 unseen, -1 closed, positive cost on the open list).
const best = new Int16Array(SIDE * SIDE);
const parent = new Int16Array(SIDE * SIDE);
const score = new Int16Array(SIDE * SIDE);

// A moving villager may still be waiting for their first turn to plan a route. Anticipate
// their departure only when following them, never on the very next step or at the endpoint.
function movingAhead(e: Int8Array, id: number, other: number, x: number, y: number, dx: number, dy: number): boolean {
  if (other < 1 || other > 100 || (other > 50) !== (id > 50) || e[UNIT_ORDER + other] !== 1) return false;
  const tx = e[UNIT_TARGET_X + other] - x;
  const ty = e[UNIT_TARGET_Y + other] - y;
  return tx * dx + ty * dy > 0;
}

// Region routes can visit a waypoint several times. Keep the last departure
// from each tile. No step is invented and the destination is unchanged.
function removeBuilderLoops(xs: Int8Array, ys: Int8Array, length: number): number {
  const last = new Map<number, number>();
  for (let i = 0; i < length; i++) last.set(xs[i] * 256 + ys[i], i);
  if (last.size === length) return length;
  let count = 0;
  for (let i = 0; i < length; i++) {
    i = last.get(xs[i] * 256 + ys[i])!;
    xs[count] = xs[i];
    ys[count] = ys[i];
    count++;
  }
  return count;
}

/** Bounded A* refinement after the original planner picks an endpoint. A failed search leaves
 * the original route intact. Actual movement still checks the next tile and reserves it as usual. */
export function shortenVillagerRoute(rt: LegacyRuntimeState, id: number, length: number): number {
  const { game, denseState: e, gridC } = rt;
  const team = rt.duel && id > 50 ? 1 : 0;
  if (length < 3 || game.bTeam !== team || id < 1 || id > 50+team*50 || e[UNIT_AGE + id] < 12) return length;
  const type = e[UNIT_TYPE + id];
  if ((type === 0 || type === 1 || type === 5 || type === 6) && length <= LIMIT) {
    return approachEnemy(rt, id, length);
  }
  // Ordered walks, builders and laden wood/stone gatherers.
  const walking = type === 69 && e[UNIT_ORDER + id] === 1;
  const pickup = type === 38 || type === 39 || type === 42;
  const unload = (type === 21 || type === 24) && e[UNIT_CARRY_AMOUNT + id] > 0;
  if (!walking && !pickup && !unload && type !== 77 && type !== 56) return length;
  const xs = rt.subsystemArrays.a[0][id], ys = rt.subsystemArrays.a[1][id];
  const sx = e[id], sy = e[UNIT_Y + id];
  if (length > xs.length) return length;
  if (type === 77 || type === 56) {
    length = removeBuilderLoops(xs, ys, length);
  }
  if (length < 3 || length > LIMIT) return length;
  const gx = xs[length - 1], gy = ys[length - 1];
  if (gridC[gy]?.[gx] !== 0 || (gx === sx && gy === sy)) return length;

  // The animation tables give the travel time of a straight and a diagonal step.
  const speed = e[UNIT_SPEED + id] - e[7777 + id];
  if (speed < 2 || speed > 8) return length;
  const straight = rt.packedBytes[rt.packedOffsets[15] + speed];
  const diagonal = rt.packedBytes[rt.packedOffsets[15] + 9 + speed];
  // Loading and unloading use distance to the whole store (table 28 = 83), not just the corner
  // chosen when leaving the site. Keep the same store and every assigned construction slot.
  let left = gx, top = gy, right = gx, bottom = gy;
  const building = e[UNIT_RECORD + id];
  if ((pickup || unload) && building > 0 && e[BLD_KIND + building] === 6 &&
      rt.packedBytes[rt.packedOffsets[28] + type] === 83 && rt.subsystemArrays.bField8 === 1) {
    const table = rt.packedOffsets[T_BUILDING] + 6;
    left = e[BLD_X + building] - 1;
    top = e[BLD_Y + building] - 1;
    right = left + rt.packedBytes[table + 104] + 1;
    bottom = top + rt.packedBytes[table + 130] + 1;
    if (gx < left || gx > right || gy < top || gy > bottom) return length;
  }
  const remaining = (x: number, y: number) => {
    const dx = Math.max(left - x, x - right, 0), dy = Math.max(top - y, y - bottom, 0);
    return straight * Math.abs(dx - dy) + diagonal * Math.min(dx, dy);
  };
  let cost = 0;
  for (let i = 0; i < length; i++) {
    const dx = xs[i] - (i ? xs[i - 1] : sx), dy = ys[i] - (i ? ys[i - 1] : sy);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) return length;
    cost += dx && dy ? diagonal : straight;
  }
  const lowerBound = remaining(sx, sy);
  if (lowerBound === 0 || cost <= lowerBound) return length;

  return refineRoute(rt, id, length, straight, diagonal, cost, remaining);
}

// A moving enemy is not a walkable destination. Find a free tile in the
// weapon's actual attack range and leave hit and movement checks to the game.
function approachEnemy(rt: LegacyRuntimeState, id: number, length: number): number {
  const { denseState: e, gridC, packedBytes: bytes, packedOffsets: offsets } = rt;
  const enemy = e[UNIT_RECORD + id];
  if (enemy < 1 || enemy > 100 || (enemy > 50) === (id > 50) || e[UNIT_HP + enemy] <= 0 || e[UNIT_ORDER + id] > 1) return length;
  const tx = e[enemy], ty = e[UNIT_Y + enemy], sx = e[id], sy = e[UNIT_Y + id];
  const side = id > 50 ? 1 : 0;
  if (gridC[ty]?.[tx] !== enemy || (rt.duel ? !rt.duel.visible[side].has(ty*64+tx) : rt.occupancyClass(tx, ty) !== 0)) return length;
  const range = rt.subsystemArrays.bField8;
  const speed = e[UNIT_SPEED + id] - e[7777 + id];
  if (range < 1 || range > 10 || speed < 2 || speed > 8) return length;
  const straight = bytes[offsets[15] + speed], diagonal = bytes[offsets[15] + 9 + speed];
  const xs = rt.subsystemArrays.a[0][id], ys = rt.subsystemArrays.a[1][id];
  const inRange = (x: number, y: number, radius = range) => {
    const dx = x - tx, dy = y - ty;
    return Math.abs(dx) <= radius && Math.abs(dy) <= radius &&
      Math.trunc(bytes[offsets[53] + (12 + dy) * 25 + 12 + dx] / 10) <= radius;
  };
  if (inRange(sx, sy)) return length;
  // Other fighters may be on their way to the same tile. Keep existing
  // approaches ahead of later arrivals without reserving any terrain.
  let taken: Set<number> | undefined;
  const data = { state: e, packedBytes: bytes, packedOffsets: offsets, shortTableB: rt.saveOffsets };
  for (let other = 1+side*50; other <= 50+side*50; other++) {
    if (other === id || e[UNIT_RECORD + other] !== enemy || e[UNIT_HP + other] <= 0 || e[UNIT_ORDER + other] > 1) continue;
    const t = e[UNIT_TYPE + other];
    if (range === 1 ? t !== 0 && t !== 1 : t !== 5 && t !== 6) continue;
    const radius = deriveLegacyEntityB(data, other, t);
    if (radius < 1 || radius > 12) continue;
    const ox = rt.subsystemArrays.a[0][other], oy = rt.subsystemArrays.a[1][other];
    for (let j = e[707 + other]; j < e[808 + other]; j++) {
      if (inRange(ox[j], oy[j], radius)) {
        taken ??= new Set<number>();
        taken.add(oy[j] * 256 + ox[j]);
        break;
      }
    }
  }
  if (!taken) return length;
  let cost = 0;
  for (let i = 0; i < length; i++) {
    const dx = xs[i] - (i ? xs[i - 1] : sx), dy = ys[i] - (i ? ys[i - 1] : sy);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) return length;
    cost += dx && dy ? diagonal : straight;
    if (inRange(xs[i], ys[i])) {
      // Stop costing at first contact. A contested tile allows a detour
      // of less than two straight steps, otherwise require a faster route.
      if (taken.has(ys[i] * 256 + xs[i])) cost += 2 * straight;
      break;
    }
  }
  const remaining = (x: number, y: number) => {
    const dx = Math.max(0, Math.abs(x - tx) - range), dy = Math.max(0, Math.abs(y - ty) - range);
    if (dx === 0 && dy === 0) return inRange(x, y) && !taken.has(y * 256 + x) ? 0 : straight;
    return straight * Math.abs(dx - dy) + diagonal * Math.min(dx, dy);
  };
  if (cost <= remaining(sx, sy)) return length;
  return refineRoute(rt, id, length, straight, diagonal, cost, remaining);
}

function refineRoute(
  rt: LegacyRuntimeState, id: number, length: number, straight: number, diagonal: number, cost: number,
  remaining: (x: number, y: number) => number,
): number {
  const sx = rt.denseState[id], sy = rt.denseState[UNIT_Y + id];
  const xs = rt.subsystemArrays.a[0][id], ys = rt.subsystemArrays.a[1][id];
  const end = findLocalGoal(rt, id, straight, diagonal, cost, remaining);
  if (end < 0) return length;
  let count = 0;
  for (let p = end; p !== ORIGIN; p = parent[p]) count++;
  if (count > length) return length;
  for (let p = end, i = count - 1; i >= 0; p = parent[p], i--) {
    xs[i] = sx + p % SIDE - CENTER;
    ys[i] = sy + Math.floor(p / SIDE) - CENTER;
  }
  return count;
}

/** Compare reachable unloading edges before the automatic delivery order binds a store.
 * Only divert a worker if the nearest store is surrounded and another is reachable. */
export function chooseDeliveryStore(rt: LegacyRuntimeState, id: number, preferred: number, stores: readonly number[]): number {
  const e = rt.denseState;
  const type = e[UNIT_TYPE + id];
  if (id < 1 || id > (rt.duel ? 100 : 50) || e[UNIT_AGE + id] < 12 || (type !== 21 && type !== 24) ||
      e[UNIT_CARRY_AMOUNT + id] <= 0 || rt.packedBytes[rt.packedOffsets[28] + type] !== 83) return preferred;
  const speed = e[UNIT_SPEED + id] - e[7777 + id];
  if (speed < 2 || speed > 8) return preferred;
  const straight = rt.packedBytes[rt.packedOffsets[15] + speed];
  const diagonal = rt.packedBytes[rt.packedOffsets[15] + 9 + speed];
  const table = rt.packedOffsets[T_BUILDING] + 6;
  const width = rt.packedBytes[table + 104], height = rt.packedBytes[table + 130];
  const sx = e[id], sy = e[UNIT_Y + id];
  const distance = (store: number, x: number, y: number) => {
    const bx = e[BLD_X + store], by = e[BLD_Y + store];
    const dx = Math.max(bx - 1 - x, x - bx - width, 0);
    const dy = Math.max(by - 1 - y, y - by - height, 0);
    return straight * Math.abs(dx - dy) + diagonal * Math.min(dx, dy);
  };
  // Most trips need no extra search. Keep the nearest store while it has a free
  // edge, including the worker's current tile. A reserved tile is not free.
  const bx = e[BLD_X + preferred], by = e[BLD_Y + preferred];
  for (let y = by - 1; y <= by + height; y++) {
    for (let x = bx - 1; x <= bx + width; x++) {
      if (rt.gridC[y]?.[x] === 0 || (x === sx && y === sy)) return preferred;
    }
  }
  // Keep the same distance and expansion limits as route refinement.
  const budget = LIMIT * straight;
  const alternatives = stores.filter(b => b !== preferred && distance(b, sx, sy) < budget);
  if (!alternatives.length) return preferred;
  const remaining = (x: number, y: number) => {
    let estimate = budget;
    for (const store of alternatives) estimate = Math.min(estimate, distance(store, x, y));
    return estimate;
  };
  const end = findLocalGoal(rt, id, straight, diagonal, budget, remaining);
  if (end < 0) return preferred;
  const x = sx + end % SIDE - CENTER, y = sy + Math.floor(end / SIDE) - CENTER;
  return alternatives.find(b => distance(b, x, y) === 0) ?? preferred;
}

function findLocalGoal(
  rt: LegacyRuntimeState, id: number, straight: number, diagonal: number, cost: number,
  remaining: (x: number, y: number) => number,
): number {
  const { game, denseState: e, gridC } = rt;
  const sx = e[id], sy = e[UNIT_Y + id];
  const explored = rt.duel?.explored[id > 50 ? 1 : 0];
  best.fill(0);
  const open = [ORIGIN];
  score[ORIGIN] = remaining(sx, sy);
  for (let expanded = 0; open.length && expanded < MAX_EXPANSIONS; expanded++) {
    let index = 0;
    for (let i = 1; i < open.length; i++) {
      if (score[open[i]] < score[open[index]]) index = i;
    }
    const cell = open[index];
    open[index] = open[open.length - 1];
    open.pop();
    const x = sx + cell % SIDE - CENTER, y = sy + Math.floor(cell / SIDE) - CENTER;
    if ((cell === ORIGIN || !gridC[y][x]) && remaining(x, y) === 0) return cell;
    const walked = best[cell];
    best[cell] = -1;
    for (let d = 0; d < 8; d++) {
      const next = cell + directions[d];
      if (best[next] === -1) continue;
      const nx = sx + next % SIDE - CENTER, ny = sy + Math.floor(next / SIDE) - CENTER;
      if (nx < 0 || ny < 0 || nx >= game.mapWidth || ny >= game.mapHeight ||
          Math.abs(nx - sx) > LIMIT || Math.abs(ny - sy) > LIMIT) continue;
      if (explored ? !explored.has(ny * game.mapWidth + nx)
        : !((rt.mainArrays.aInt[0][nx >> 5][ny] >>> (nx & 31)) & 1)) continue;
      if ((d & 1) && gridC[y][nx] && gridC[ny][x]) continue;
      const occupant = gridC[ny][nx];
      if (occupant && (cell === ORIGIN || !movingAhead(e, id, occupant, nx, ny, nx - x, ny - y))) continue;
      const value = walked + (d & 1 ? diagonal : straight) + (occupant ? straight : 0);
      if (best[next] && best[next] <= value) continue;
      const estimate = value + remaining(nx, ny);
      if (estimate >= cost) continue;
      if (!best[next]) open.push(next);
      best[next] = value;
      parent[next] = cell;
      score[next] = estimate;
    }
  }
  return -1;
}
