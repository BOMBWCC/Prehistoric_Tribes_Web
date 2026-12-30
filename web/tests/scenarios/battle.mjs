// Fixed map and spawn order. Only the initial loadout and health are staged.
// BATTLE_MATRIX=1 includes the longer comparison across distances and weapons.
// BATTLE_TIMING=1 separates approach, attack and damage across five RNG offsets.
const timing = process.env.BATTLE_TIMING === "1";
const report = timing || process.env.BATTLE_REPORT || process.env.BATTLE_MATRIX;

function engagement(count, weapon, distance = 9, wall = false, offset = 0) {
  const name = `${count} ${weapon === 0 ? "clubs" : weapon === 2 ? "spears" : "mixed"} at ${distance}${wall ? " around store" : ""}`
    + (timing ? " offset " + offset : "");
  return {
    name: "battle: " + name,
    async run(t) {
      await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
      const result = await t.eval(([count, weapon, distance, wall, offset]) => {
        S.reveal = true;
        S.enter(11);
        S.step(4);
        S.stock(200);
        const rt = __prehistoricRuntime, e = rt.denseState;
        if (wall && S.building(6, 10, 22) <= 0) throw new Error("missing obstruction");
        const ids = Array.from({ length: count }, (_, i) =>
          S.villager(7 - Math.floor(i / 3), 23 + [0, 1, -1][i % 3]));
        const enemy = S.enemy(7 + distance, 23);
        if (enemy <= 50 || ids.some(id => id <= 0)) throw new Error("missing fighter");
        ids.forEach((id, i) => {
          e[6565 + id] = weapon < 0 ? (i % 2) * 2 : weapon;
          e[1616 + id] = e[1717 + id] = 6;
        });
        e[1919 + enemy] = e[6767 + enemy] = 110;
        e[6565 + enemy] = 0;
        for (let i = 0; i < offset; i++) rt.random.nextInt();
        const plan = rt.stepSubsystemP;
        let plans = 0;
        rt.stepSubsystemP = function(id) {
          if (ids.includes(id)) plans++;
          return plan.call(this, id);
        };
        for (const id of ids) {
          rt.touchMap.select(id);
          rt.touchMap.order(e[enemy], e[101 + enemy], false);
        }
        S.look(12, 23);
        let firstAdjacent = null, firstAttack = null, firstHit = 0, maxAdjacent = 0;
        const attacks = new Set();
        for (let tick = 1; tick <= 220; tick++) {
          const hp = e[1919 + enemy];
          S.step();
          if (!firstHit && e[1919 + enemy] < hp) firstHit = tick;
          if (e[1919 + enemy] <= 0) break;
          const seen = new Set([e[enemy] * 256 + e[101 + enemy]]);
          let adjacent = 0;
          for (const id of ids) {
            if (e[1919 + id] <= 0) continue;
            const x = e[id], y = e[101 + id], cell = x * 256 + y;
            if (seen.has(cell)) throw new Error("shared tile at " + tick);
            if (wall && x >= 10 && x <= 12 && y >= 22 && y <= 24) throw new Error("entered store");
            seen.add(cell);
            if (Math.max(Math.abs(x - e[enemy]), Math.abs(y - e[101 + enemy])) <= 1) adjacent++;
            const mode = e[2929 + id] & 255;
            if (mode >= 24 && mode <= 39 && e[4444 + id] === enemy) {
              firstAttack ??= tick;
              attacks.add(id);
            }
          }
          if (adjacent) firstAdjacent ??= tick;
          maxAdjacent = Math.max(maxAdjacent, adjacent);
        }
        rt.stepSubsystemP = plan;
        return { firstAdjacent, firstAttack, firstHit, maxAdjacent, attacks: attacks.size, plans, damage: 110 - Math.max(0, e[1919 + enemy]),
          losses: ids.filter(id => e[1919 + id] <= 0).length };
      }, [count, weapon, distance, wall, offset]);
      if (report) console.log(JSON.stringify({ name, ...result }));
      t.expect.ok(result.firstHit > 0 && result.damage > 0, name);
      if (weapon === 0 && count === 4) {
        t.expect.ok(result.firstAdjacent && result.firstAdjacent <= result.firstHit, "melee contact before damage");
        t.expect.ok(result.firstAttack && result.firstAttack <= result.firstHit, "attack before damage");
      }
      // The original layout thresholds below are for the unshifted sequence.
      if (offset !== 0) return;
      if (count === 4 && distance === 9 && !wall) {
        if (weapon === 0) {
          t.expect.ok(result.maxAdjacent >= 3, "separate melee positions");
          t.expect.ok(result.firstHit < 177, "earlier melee hit");
        } else {
          t.expect.equal(result.attacks, 4);
          t.expect.equal(result.maxAdjacent, 0, "spears stay at range");
          t.expect.ok(result.firstHit < 97, "earlier ranged hit");
        }
      }
      if (wall && count === 4 && weapon === 0 && distance === 13) {
        t.expect.equal(result.maxAdjacent, 4);
        t.expect.equal(result.attacks, 4);
      }
      if (process.env.BATTLE_SHOTS && count === 4 && distance === 9 && !wall) {
        await t.eval(() => {
          S.look(33, 23);
          S.step(2);
          __prehistoricPixiMap.update();
          __prehistoricPixiMap.render();
        });
        await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
        await t.page.screenshot({ path: `${process.env.BATTLE_SHOTS}/battle-${weapon}.png` });
      }
    },
  };
}

function command(action, weapon = 0) {
  return {
    name: `battle: ${action} with ${weapon === 0 ? "club" : "spear"}`,
    async run(t) {
      const result = await t.eval(([action, weapon]) => {
        S.reveal = true;
        S.enter(11);
        S.step(4);
        S.stock(200);
        const rt = __prehistoricRuntime, e = rt.denseState;
        const id = S.villager(7, 23);
        e[6565 + id] = weapon;
        e[1616 + id] = e[1717 + id] = 6;
        const enemy = S.enemy(action === "nearest" ? 10 : 16, 23);
        const other = action === "nearest" ? S.enemy(10, 24) : action === "switch" ? S.enemy(10, 20) : 0;
        for (const v of [enemy, other].filter(Boolean)) {
          e[1919 + v] = e[6767 + v] = 110;
          e[6565 + v] = 0;
        }
        const order = (x, y) => { rt.touchMap.select(id); rt.touchMap.order(x, y, false); };
        if (action !== "nearest") order(e[enemy], e[101 + enemy]);
        S.look(12, 23);
        const change = action === "switch" ? 30 : weapon === 0 ? 24 : 50;
        let arrived = 0, changed = 0, oldX, oldY;
        for (let tick = 1; tick <= 240; tick++) {
          if (tick === change && action !== "nearest") {
            if (e[4444 + id] !== enemy) throw new Error("not chasing original target");
            if (action === "switch") {
              oldX = e[other]; oldY = e[101 + other];
              order(oldX, oldY);
            } else order(4, 23);
          }
          S.step();
          if (action === "nearest") {
            if (e[4444 + id] > 50) return { nearest: e[4444 + id] === enemy, tick };
          } else if (action === "switch") {
            if (tick >= change && !changed && e[6161 + id] !== 2) {
              if (e[other] === oldX && e[101 + other] === oldY) throw new Error("target did not move");
              if (e[4444 + id] !== other || e[2828 + id] !== 0) throw new Error("lost selected enemy");
              changed = tick;
            }
            if (e[1919 + other] < 110) return { changed, hit: tick };
          } else if (tick > change) {
            if (e[id] === 4 && e[101 + id] === 23) arrived ||= tick;
            else if (arrived) throw new Error("walked back after retreat at " + tick);
          }
        }
        return { arrived };
      }, [action, weapon]);
      if (report) console.log(JSON.stringify({ action, weapon, ...result }));
      if (action === "nearest") t.expect.equal(result.nearest, true);
      else if (action === "switch") t.expect.ok(result.changed > 30 && result.changed <= 38 && result.hit <= 220);
      else t.expect.ok(result.arrived > 0 && result.arrived < 180);
    },
  };
}

// Additional target lifecycle checks in the extended matrix. Use normal combat
// for removal so that the world clears the unit's grid cell and record.
function interrupt(reason) {
  return {
    name: "battle: end pursuit on " + reason,
    async run(t) {
      const result = await t.eval(reason => {
        S.reveal = true;
        S.enter(11);
        S.step(4);
        S.stock(200);
        const rt = __prehistoricRuntime, e = rt.denseState;
        const id = S.villager(7, 23);
        const defeat = reason === "defeat";
        e[6565 + id] = defeat ? 2 : 0;
        e[1616 + id] = e[1717 + id] = 6;
        const enemy = S.enemy(defeat ? 9 : 16, 23);
        const other = defeat ? 0 : S.enemy(19, 20);
        const order = (x, y) => { rt.touchMap.select(id); rt.touchMap.order(x, y, false); };
        if (defeat) e[1919 + enemy] = 3;
        order(e[enemy], e[101 + enemy]);
        S.look(12, 23);
        if (defeat) {
          S.step(15);
          return e[1919 + enemy] <= 0 && e[4444 + id] !== enemy && rt.gridC[23][9] !== enemy;
        }
        S.step(29);
        const x = e[other], y = e[101 + other];
        order(x, y);
        S.step();
        if (e[6161 + id] !== 2) throw new Error("expected a pending order");
        if (reason === "newer order") {
          order(4, 23);
          S.step(125);
          return e[id] === 4 && e[101 + id] === 23;
        }
        S.reveal = false;
        for (let tick = 31; tick <= 35; tick++) {
          rt.mainArrays.aInt[1][0].fill(0);
          S.step();
        }
        return (e[other] !== x || e[101 + other] !== y) && rt.occupancyClass(e[other], e[101 + other]) !== 0 &&
          e[6161 + id] !== 2 && e[4444 + id] !== other && e[3131 + id] === x && e[3232 + id] === y;
      }, reason);
      t.expect.ok(result, reason);
    },
  };
}

const standard = [[4, 0], [4, 2], [4, 0, 13, true]];
const extra = [[1, 0], [1, 2], [6, -1], [4, 0, 9, true], [1, 0, 9, true], [1, 2, 9, true], [4, 2, 9, true],
  [4, 0, 4], [4, 2, 4], [1, 0, 4], [1, 2, 4], [4, 0, 6], [4, 2, 6], [6, -1, 6],
  [4, 2, 13, true], [1, 0, 13, true], [1, 2, 13, true]];
export default timing ? [0, 1, 2, 3, 4].flatMap(offset =>
  [[4, false], [6, false], [9, false], [9, true], [13, true]].map(([distance, wall]) =>
    engagement(4, 0, distance, wall, offset))) : [
  command("nearest"), command("switch"), command("retreat"), command("retreat", 2),
  ...standard.map(args => engagement(...args)),
  ...(process.env.BATTLE_MATRIX ? [
    interrupt("defeat"), interrupt("newer order"), interrupt("lost visibility"),
    ...extra.map(args => engagement(...args)),
  ] : []),
];
