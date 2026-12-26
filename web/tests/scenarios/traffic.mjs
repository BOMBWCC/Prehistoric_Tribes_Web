// Both orders go out before the first tick. Reversing the ids changes which walker plans first.
function passing(orders, redirect = false) {
  return {
    name: `traffic: head-on ${orders.join("/")} ${redirect ? "redirect" : "pass"} (BUG-109)`,
    async run(t) {
      await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
      const result = await t.eval(([orders, redirect]) => {
        S.reveal = true;
        S.enter(11);
        S.step(4);
        S.building(6, 8, 20);
        S.building(6, 8, 24);
        S.look(10, 23);
        const ids = [S.villager(orders[0], 23), S.villager(orders[2], 23)];
        const goals = [orders[1], orders[3]];
        const map = __prehistoricRuntime.touchMap;
        function send(i) {
          map.select(ids[i]);
          map.order(goals[i], 23, false);
        }
        send(0);
        send(1);
        let yielded = false;
        for (let tick = 1; tick <= 140; tick++) {
          S.step();
          const pair = ids.map(id => T.villager(id));
          const [a, b] = pair;
          if (a.x === b.x && a.y === b.y) throw new Error("shared tile");
          if (pair.some(v => Math.abs(v.y - 23) > 1)) throw new Error("detour around store");
          if (pair.some(v => v.y !== 23 && v.x >= 8 && v.x <= 10)) throw new Error("entered wall");
          if (!yielded && a.y !== 23) {
            yielded = true;
            if (redirect) {
              goals[1] = 15;
              send(1);
            }
          }
          if (pair.every((v, i) => v.x === goals[i] && v.y === 23)) return { tick, yielded };
        }
        throw new Error("missed destination");
      }, [orders, redirect]);
      if (process.env.ROUTE_REPORT) console.log(JSON.stringify({ orders, redirect, ...result }));
      if (redirect) t.expect.ok(result.yielded, "changed the order while the other walker gave way");
      t.expect.ok(result.tick <= 120, `arrived at ${result.tick}`);
      if (process.env.ROUTE_SHOTS && !redirect && orders[0] === 6) {
        await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
        await t.page.screenshot({ path: `${process.env.ROUTE_SHOTS}/passing.png` });
      }
    },
  };
}

const building = {
  name: "traffic: two sites sharing one store",
  async run(t) {
    const result = await t.eval(() => {
      S.reveal = true;
      S.enter(11);
      S.step(4);
      S.stock(150);
      const store = S.buildingNear(6, 15, 37);
      const sites = [S.siteNear(2, 21, 31), S.siteNear(2, 25, 30)];
      const rt = __prehistoricRuntime, e = rt.denseState;
      const ids = T.villagers().filter(v => v.age >= 14 && !v.inside && v.id !== T.ui().chief).slice(0, 2).map(v => v.id);
      const loads = [[], []], deliveries = [[], []];
      ids.forEach((id, i) => {
        const site = T.building(sites[i]);
        rt.touchMap.select(id);
        rt.touchMap.order(site.x + 1, site.y + 1, false);
      });
      for (let tick = 1; tick <= 1200; tick++) {
        const cargo = ids.map(id => e[3636 + id]);
        const sources = ids.map(id => e[4444 + id]);
        S.step();
        ids.forEach((id, i) => {
          if (!cargo[i] && e[3636 + id]) {
            if (sources[i] !== store) throw new Error("different store");
            loads[i].push(tick);
          }
          if (cargo[i] && !e[3636 + id]) {
            if (e[4444 + id] !== sites[i] || e[4646 + id] < 0) throw new Error("wrong site");
            deliveries[i].push(tick);
          }
        });
        if (sites.every(id => e[8749 + id] === 2)) return { tick, loads, deliveries, stock: T.stock() };
      }
      throw new Error("unfinished sites");
    });
    if (process.env.ROUTE_REPORT) console.log(JSON.stringify(result));
    t.expect.deepEqual([result.stock.wood, result.stock.stone], [120, 140]);
    for (const trips of [...result.loads, ...result.deliveries]) t.expect.equal(trips.length, 3);
    t.expect.ok(Math.max(...result.deliveries.flat()) <= 458, "no delay vs single-file pickup baseline");
  },
};

function gather(resource, count, first, minimum, blocked = false) {
  return {
    name: `traffic: ${count} villagers delivering ${resource}${blocked ? " with nearest store blocked (BUG-114)" : ""}`,
    async run(t) {
      const result = await t.eval(([resource, count, blocked]) => {
        S.reveal = true;
        S.enter(11);
        S.step(4);
        S.stock(150);
        const backup = S.buildingNear(6, 15, 37);
        const rt = __prehistoricRuntime, e = rt.denseState;
        if (blocked) {
          for (let y = 45; y <= 49; y++) for (let x = 9; x <= 13; x++) {
            if (rt.gridC[y][x] === 0) rt.gridC[y][x] = -128;
          }
        }
        const ids = T.villagers().filter(v => v.age >= 14 && !v.inside && v.id !== T.ui().chief).slice(0, count).map(v => v.id);
        const targets = [];
        rt.gridC.forEach((row, y) => row.forEach((cell, x) => {
          if (cell === (resource === "wood" ? -124 : -125)) targets.push([x, y]);
        }));
        const distance = ([x, y]) => Math.hypot(x - 15, y - 42);
        targets.sort((a, b) => distance(a) - distance(b));
        ids.forEach((id, i) => {
          rt.touchMap.select(id);
          rt.touchMap.order(...targets[i], false);
        });
        // Count planner calls, not animation frames. Record each worker's mode
        // on each tick separately: standing still can mean productive work.
        const original = rt.stepSubsystemP;
        let plans = 0;
        rt.stepSubsystemP = function(id) {
          if (ids.includes(id)) plans++;
          return original.call(this, id);
        };
        const time = { gather: 0, unload: 0, outward: 0, returning: 0, transition: 0, other: 0 };
        const first = [];
        let total = 0;
        for (let tick = 1; tick <= 1700; tick++) {
          const cargo = ids.map(id => e[3636 + id]);
          S.step();
          ids.forEach((id, i) => {
            const mode = e[2929 + id] & 255;
            const type = e[2828 + id];
            if (![11, 14, 21, 24].includes(type)) time.other++;
            else if (mode === 21) time.gather++;
            else if (mode === 22) time.unload++;
            else if (mode < 8) time[type === 21 || type === 24 ? "returning" : "outward"]++;
            else if (mode === 9) time.transition++;
            else time.other++;
            if (!cargo[i] || e[3636 + id]) return;
            if (blocked && e[4444 + id] !== backup) throw new Error("wrong store");
            total += cargo[i];
            first[i] ??= tick;
          });
          if (T.stock()[resource] !== 150 + total) throw new Error("stock and loads differ at " + tick);
        }
        rt.stepSubsystemP = original;
        // A faster early load can still change later work cycles and lower sustained yield.
        let sustained;
        if (count === 4 && !blocked) {
          S.step(1700);
          sustained = T.stock()[resource] - 150;
        }
        return { total, first, plans, time, sustained };
      }, [resource, count, blocked]);
      if (process.env.ROUTE_REPORT) console.log(JSON.stringify({ resource, count, blocked, ...result }));
      if (!blocked && (count === 1 || count === 4)) {
        const previous = count === 1 ? 26 : resource === "wood" ? 103 : 99;
        t.expect.ok(result.plans < previous, `replanned ${result.plans} times, previously ${previous}`);
      }
      if (count === 4 && !blocked) {
        const baseline = resource === "wood" ? 176 : 155;
        t.expect.ok(result.sustained >= baseline, `only ${result.sustained} ${resource} after 3400 ticks`);
      }
      t.expect.equal(result.first.filter(Boolean).length, count);
      t.expect.ok(Math.min(...result.first) <= first, "first load arrived on time");
      t.expect.ok(result.total >= minimum, `delivered ${result.total} ${resource}`);
    },
  };
}

const builderLoop = {
  name: "traffic: builder does not double back between regions (BUG-112)",
  async run(t) {
    await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
    const result = await t.eval(() => {
      S.reveal = true;
      S.enter(11);
      S.step(4);
      S.stock(150);
      S.buildingNear(6, 15, 37);
      const sites = [S.siteNear(2, 21, 39), S.siteNear(2, 25, 38)];
      const rt = __prehistoricRuntime, e = rt.denseState;
      const ids = T.villagers().filter(v => v.age >= 14 && !v.inside && v.id !== T.ui().chief).slice(0, 2).map(v => v.id);
      ids.forEach((id, i) => {
        const site = T.building(sites[i]);
        rt.touchMap.select(id);
        rt.touchMap.order(site.x + 1, site.y + 1, false);
      });
      const worker = ids[1], path = [], deliveries = [];
      S.look(24, 37);
      for (let tick = 1; tick <= 1800; tick++) {
        const carried = e[3636 + worker];
        S.step();
        if (e[2828 + worker] === 77 && !deliveries.length) {
          const tile = e[worker] + "/" + e[101 + worker];
          if (tile !== path.at(-1)) path.push(tile);
        }
        if (carried && !e[3636 + worker] && e[2828 + worker] === 56) {
          if (e[4444 + worker] !== sites[1] || e[4646 + worker] < 0) throw new Error("wrong destination");
          deliveries.push(tick);
        }
        if (sites.every(site => e[8749 + site] === 2)) {
          return { path, deliveries, tick, stock: T.stock() };
        }
      }
      throw new Error("construction stalled");
    });
    if (process.env.ROUTE_REPORT) console.log(JSON.stringify(result));
    t.expect.equal(new Set(result.path).size, result.path.length, "no repeated tile on the way to work");
    t.expect.ok(result.path.length >= 2 && result.path.length <= 25);
    t.expect.equal(result.deliveries.length, 3);
    t.expect.ok(result.deliveries[0] < 548 && result.deliveries[2] < 1026, "earlier first and final deliveries");
    t.expect.deepEqual([result.stock.wood, result.stock.stone], [120, 140]);
    if (process.env.ROUTE_SHOTS) {
      await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
      await t.page.screenshot({ path: `${process.env.ROUTE_SHOTS}/builder.png` });
    }
  },
};

export default [builderLoop,
  passing([6, 12, 14, 4]), passing([7, 11, 13, 5]), passing([7, 11, 14, 4]),
  passing([14, 4, 7, 11]), passing([6, 12, 14, 4], true), building,
  gather("wood", 1, 261, 18), gather("wood", 2, 235, 29),
  gather("wood", 3, 253, 42), gather("wood", 4, 281, 57),
  gather("stone", 1, 362, 19), gather("stone", 2, 309, 25),
  gather("stone", 3, 309, 38), gather("stone", 4, 307, 51),
  gather("wood", 4, 300, 47, true), gather("stone", 4, 361, 31, true),
];
