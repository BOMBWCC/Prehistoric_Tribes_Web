// Independent map loads. Measure game-step CPU separately from the browser's display frames.
// PERF_REPORT=1 npm run scenarios -- performance.mjs --jobs 1
const report = Boolean(process.env.PERF_REPORT);
const samples = report ? 360 : 90;

function stress(battle) {
  const name = battle ? "battle" : "village";
  return {
    name: "performance: dense " + name,
    async run(t) {
      await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
      const start = await t.eval(battle => {
        S.reveal = true;
        S.enter(11);
        S.step(4);
        S.stock(500);
        S.food(500);
        for (let i = 0; i < 14; i++) S.buildingNear(i % 4 ? 2 : 6, 8 + i % 5 * 4, 21 + Math.floor(i / 5) * 5);
        const rt = __prehistoricRuntime, ids = [];
        for (let i = 0; i < 24; i++) {
          const id = S.villager(9 + i % 8, 35 + Math.floor(i / 8));
          if (id > 0) ids.push(id);
        }
        const enemies = [];
        if (battle) {
          for (let i = 0; i < 10; i++) {
            const id = S.enemy(10 + i, 34);
            if (id > 0) enemies.push(id);
          }
        }
        ids.forEach((id, i) => {
          rt.touchMap.select(id);
          rt.touchMap.order(11 + i % 8, 32 - Math.floor(i / 8), false);
        });
        S.look(14, 32);
        S.step(4);
        return { people: T.villagers().length, buildings: T.buildings().length, enemies: enemies.length };
      }, battle);
      t.expect.ok(start.people >= 30 && start.buildings >= 12, JSON.stringify(start));
      if (battle) t.expect.ok(start.enemies > 0, "opposing villagers deployed");
      await t.page.waitForFunction(() => {
        const map = __prehistoricPixiMap;
        map.update();
        return !map.pendingObjects && map.placed.has("b1") && map.placed.size > 30;
      });
      await t.step(20);
      const cdp = report && await t.page.context().newCDPSession(t.page);
      async function heap() {
        if (!cdp) return;
        await cdp.send("HeapProfiler.collectGarbage");
        return Math.round((await cdp.send("Runtime.getHeapUsage")).usedSize / 1024);
      }
      const beforeKiB = await heap();
      const result = await t.eval(samples => {
        const map = __prehistoricPixiMap, rt = __prehistoricRuntime;
        const counts = { dispatch: 0, placeObjects: 0, draw: 0 };
        const original = {};
        for (const method of Object.keys(counts)) {
          original[method] = map[method];
          map[method] = function(...args) {
            counts[method]++;
            return original[method].apply(this, args);
          };
        }
        const hp = () => rt.denseState.slice(1920, 2020).reduce((sum, v) => sum + Math.max(0, v), 0);
        const startHP = hp();
        for (let i = 0; i < 10; i++) S.step();
        for (const method of Object.keys(counts)) map[method] = original[method];
        const durations = [];
        let newPictures = 0;
        const cache = map.pictures;
        const put = cache.set;
        cache.set = function(key, value) {
          newPictures++;
          return put.call(this, key, value);
        };
        let logic = 0, view = 0;
        for (let i = 0; i < samples; i++) {
          const a = performance.now();
          __prehistoricDebugTick();
          S.clearFog();
          const b = performance.now();
          __prehistoricDebugRender();
          const c = performance.now();
          logic += b - a;
          view += c - b;
          durations.push(c - a);
        }
        cache.set = put;
        durations.sort((a, b) => a - b);
        return { counts, newPictures, logic: Math.round(logic), view: Math.round(view), p95: +durations[Math.floor(samples * .95)].toFixed(2),
          startHP, endHP: hp(), onMap: T.ui().onMap, stock: T.stock(), objects: map.placed.size, pictures: map.pictures.size };
      }, samples);
      const afterKiB = await heap();
      if (report) {
        const frames = await t.eval(async () => {
          const time = () => new Promise(resolve => requestAnimationFrame(resolve));
          const intervals = [];
          let last = await time();
          for (let i = 0; i < 90; i++) {
            if (i % 7 === 0) S.step();
            const now = await time();
            intervals.push(now - last);
            last = now;
          }
          intervals.sort((a, b) => a - b);
          return [intervals[45], intervals[85]].map(v => +v.toFixed(1));
        });
        console.log(JSON.stringify({ name, samples, start, ...result, beforeKiB, afterKiB, frames }));
        await cdp.detach();
      }
      t.expect.ok(result.onMap && result.objects > 30, JSON.stringify(result));
      t.expect.deepEqual(result.counts, { dispatch: 0, placeObjects: 0, draw: 0 }, "no static work over ten steps");
      t.expect.ok(result.pictures <= 800, "bounded texture cache");
      if (battle) t.expect.ok(result.endHP < result.startHP, "units took damage");
      if (process.env.PERF_SHOTS) {
        await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
        await t.page.screenshot({ path: `${process.env.PERF_SHOTS}/${name}.png` });
      }
    },
  };
}

const invalidation = {
  name: "performance: refresh changed ground, resource and building without touching other chunks",
  async run(t) {
    await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
    await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); });
    await t.page.waitForFunction(() => {
      const map = __prehistoricPixiMap;
      map.update();
      return !map.pendingObjects && map.placed.has("b1");
    });
    const counts = await t.eval(() => {
      const map = __prehistoricPixiMap, rt = __prehistoricRuntime, e = rt.denseState;
      const changed = () => {
        const before = map.chunks.map(c => c.sprite.texture);
        map.update();
        return map.chunks.filter((c, i) => c.sprite.texture !== before[i]).length;
      };
      const slot = -rt.gridC[43][10] - 61;
      if (slot < 0 || slot >= 50) throw new Error("missing bush");
      e[9933 + slot] = e[9933 + slot] ? 0 : 1;
      const bush = changed();
      e[9115 + 1]++;
      const hut = changed();
      rt.gridB[1][1] = rt.gridB[1][1] === 6 ? 7 : 6;
      return [bush, hut, changed(), changed()];
    });
    t.expect.deepEqual(counts, [1, 2, 1, 0], "the chief's hut straddles the boundary at column 16");
  },
};

const scenarios = [stress(false), stress(true), invalidation];

// L02. FixedLoop advances 120 ms per step. Keep the slower diagnostic opt-in
// and fail on a stalled simulation instead of measuring a paused menu.
if (process.env.PERF_SOAK) {
  scenarios.push({
    name: "performance: one hour unattended (L02)",
    async run(t) {
      await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
      await t.eval(() => {
        S.enter(11);
        S.step(4);
        // Give the population housing and postpone raids for this idle-only
        // measurement. With no defence the normal game ends before an hour.
        S.food(999);
        S.stock(500);
        __prehistoricRuntime.subsystemArrays.bAQ = 1000000;
        for (let i = 0; i < 5; i++) S.buildingNear(2, 10 + i * 3, 34);
      });
      const cdp = await t.page.context().newCDPSession(t.page);
      let previous;
      for (let steps = 0; steps <= 30000; steps += 500) {
        if (steps) await t.step(500);
        const point = await t.eval(() => {
          const map = __prehistoricPixiMap;
          return { ...T.ui(), ...T.stock(), textures: map.pictures.size, objects: map.placed.size };
        });
        if (steps % 2500 === 0 || !point.onMap || previous === point.frame) {
          await cdp.send("HeapProfiler.collectGarbage");
          const heapKiB = Math.round((await cdp.send("Runtime.getHeapUsage")).usedSize / 1024);
          console.log(JSON.stringify({ steps, heapKiB, ...point }));
        }
        t.expect.ok(point.onMap && point.frame !== previous, `simulation stopped at ${steps}`);
        t.expect.ok(point.textures <= 800);
        previous = point.frame;
      }
      await cdp.detach();
    },
  });
}

export default scenarios;
