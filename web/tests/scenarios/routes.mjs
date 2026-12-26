// Map 11. Issue touch-map orders on the same game tick so display timing cannot change the traffic.
function corridor(moving) {
  return {
    name: `routes: one-tile gap with a ${moving ? "departing" : "stationary"} villager (BUG-108)`,
    async run(t) {
      await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
      const result = await t.eval(moving => {
        S.reveal = true;
        S.enter(11);
        S.step(4);
        const rt = __prehistoricRuntime;
        const stores = [S.building(6, 8, 20), S.building(6, 8, 24)];
        const first = S.villager(9, 23), second = S.villager(7, 23);
        S.look(10, 23);
        if (moving) {
          rt.touchMap.select(first);
          rt.touchMap.order(14, 23, false);
        }
        rt.touchMap.select(second);
        rt.touchMap.order(13, 23, false);
        const path = [[7, 23]];
        for (let tick = 1; tick <= 150; tick++) {
          S.step();
          const a = T.villager(first), b = T.villager(second);
          if (a.x === b.x && a.y === b.y) throw new Error("villagers overlapped");
          const [x, y] = path.at(-1);
          if (x !== b.x || y !== b.y) path.push([b.x, b.y]);
          if (b.x === 13 && b.y === 23) return { tick, path, stores, leader: [a.x, a.y] };
        }
        throw new Error("blocked at the stores");
      }, moving);
      t.expect.ok(result.stores.every(id => id > 0));
      if (moving) {
        t.expect.deepEqual(result.path, Array.from({ length: 7 }, (_, i) => [7 + i, 23]));
        t.expect.ok(result.tick <= 60, `follow through the gap in ${result.tick} ticks`);
      } else {
        t.expect.deepEqual(result.leader, [9, 23]);
        t.expect.ok(result.path.some(([, y]) => Math.abs(y - 23) >= 4), "go around a blocked passage");
      }
      if (process.env.ROUTE_SHOTS) {
        await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
        await t.page.screenshot({ path: `${process.env.ROUTE_SHOTS}/gap-${moving}.png` });
      }
    },
  };
}

// Offsets relative to the chief's hut, then time to unload the last batch on 7e1d12a.
// The site may move slightly because placement checks its footprint and work positions.
const layouts = [
  [12, 14, 942], [-12, 9, 353], [1, -12, 702], [15, 1, 644],
  [9, 7, 653], [10, 10, 680], [8, 4, 382], [-6, 4, 781],
  [8, -4, 285], [3, 11, 352], [5, 6, 361], [6, 1, 331],
];

function delivery([dx, dy, before]) {
  return {
    name: `routes: collect and deliver hut materials at offset ${dx},${dy}`,
    async run(t) {
      const result = await t.eval(([dx, dy]) => {
        S.reveal = true;
        S.enter(11);
        S.step(4);
        S.stock(150);
        const rt = __prehistoricRuntime, e = rt.denseState;
        const hut = T.building(1);
        if (S.buildingNear(6, hut.x + 1, hut.y + 1) < 1) throw new Error("missing second store");
        const site = T.building(S.siteNear(2, hut.x + dx, hut.y + dy));
        const worker = T.villagers().find(v => v.age >= 14 && !v.inside && v.id !== T.ui().chief);
        const id = worker.id, trips = [];
        rt.touchMap.select(id);
        rt.touchMap.order(site.x + 1, site.y + 1, false);
        for (let tick = 1; tick <= 2400; tick++) {
          const carried = e[3636 + id];
          S.step();
          if (!carried && e[3636 + id]) trips.push({ pickup: tick });
          if (carried && !e[3636 + id]) {
            if (e[4444 + id] !== site.id || e[4646 + id] < 0) throw new Error("unloaded outside the site");
            trips.at(-1).delivery = tick;
          }
          if (e[8749 + site.id] === 2) {
            const { wood, stone } = T.stock();
            return { site: [site.x, site.y], trips, finish: tick, wood, stone };
          }
        }
        throw new Error("hut not completed");
      }, [dx, dy]);
      if (process.env.ROUTE_REPORT) console.log(JSON.stringify(result));
      t.expect.deepEqual([result.wood, result.stone], [135, 145], "15 wood and 5 stone spent");
      t.expect.equal(result.trips.length, 3, "three loads");
      const delivered = result.trips.at(-1).delivery;
      t.expect.ok(delivered <= before, `last delivery at ${delivered}, previously ${before}`);
      if (dx === 8 && dy === 4) t.expect.ok(delivered <= 350, "use the closer store edge");
    },
  };
}

export default [corridor(true), corridor(false), ...layouts.map(delivery)];
