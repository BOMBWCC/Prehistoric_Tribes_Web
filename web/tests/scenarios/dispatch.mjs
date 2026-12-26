import { stageGroup } from "../squad-helpers.mjs";
// Touch-only volunteer selection, followed by ordinary map orders.
async function start(t) {
  await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
  await t.eval(() => {
    S.enter(11);
    S.step(4);
    S.stock(150);
    S.look(14, 42);
    S.step(3);
  });
  await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
}

async function shot(t, name) {
  if (!process.env.DISPATCH_SHOTS) return;
  await t.eval(() => { __prehistoricPixiMap.update(); __prehistoricPixiMap.render(); });
  await t.page.screenshot({ path: process.env.DISPATCH_SHOTS + "/" + name + ".png" });
}

const tap = (t, selector) => t.page.locator(selector).tap({ timeout: 3000 });
const members = t => t.eval(() => Array.from(__prehistoricRuntime.mainArrays.aByte[4]).filter(Boolean));

function site(kind, limit) {
  return {
    name: "dispatch: limit group to " + limit + " builders, including pending and fetching",
    async run(t) {
      await start(t);
      const b = await t.eval(kind => T.building(S.siteNear(kind, 19, 42)), kind);
      await stageGroup(t);
      const ids = await members(t);
      t.expect.equal(ids.length, 10);
      await t.tapTile(b.x + 1, b.y + 1, 0);
      const read = () => t.eval(() => {
        const rt = __prehistoricRuntime;
        return { work: rt.touchMap.feedback?.work,
          receipt: !!document.querySelector(".hud-work-receipt"),
          orders: Array.from(rt.mainArrays.aByte[4]).filter(id => id && rt.denseState[6161 + id] === 2) };
      });
      const first = await read();
      if (limit === 1) await shot(t, "site");
      t.expect.equal(first.work?.assigned.length, limit, JSON.stringify(first));
      t.expect.equal(first.work.full, true);
      t.expect.deepEqual(first.orders, [...first.work.assigned].sort((a, b) => a - b), JSON.stringify(first));
      t.expect.ok(!first.receipt);
      t.expect.equal(first.orders.length, limit);
      // Repeat the order before a tick, on the way there, and while fetching.
      const check = await t.eval(({ b, ids }) => {
        const rt = __prehistoricRuntime, e = rt.denseState;
        const jobs = [];
        for (const frames of [0, 5, 100]) {
          S.step(frames);
          rt.touchMap.order(b.x + 1, b.y + 1, false);
          const work = rt.touchMap.feedback.work;
          jobs.push({ team: work.assigned, full: work.full,
            group: Array.from(rt.mainArrays.aByte[4]).filter(Boolean),
            extra: ids.filter(id => e[6161 + id] === 2 && e[4747 + id] === -b.id) });
        }
        S.step(1500);
        return { jobs, building: T.building(b.id), stock: T.stock() };
      }, { b, ids });
      for (const job of check.jobs) {
        // Entering the site removes a builder from the temporary selection.
        t.expect.deepEqual(job.team, first.orders.filter(id => job.group.includes(id)));
        t.expect.equal(job.full, true);
        t.expect.ok(job.extra.every(id => first.orders.includes(id)));
      }
      t.expect.equal(check.building.kind, kind);
      t.expect.deepEqual([check.stock.wood, check.stock.stone], kind === 2 ? [135, 145] : [125, 130]);
    },
  };
}

export default [
  site(2, 1), site(6, 2),
  ...[["wood", 10, 42], ["stone", 8, 42], ["food", 10, 43]].map(([name, x, y]) => ({
    name: "dispatch: choose three idle villagers for " + name,
    async run(t) {
      await start(t);
      await stageGroup(t, [2, 3, 4]);
      const ids = await members(t);
      t.expect.deepEqual(ids, [2, 3, 4]);
      const before = await t.eval(name => T.stock()[name], name);
      await t.tapTile(x, y, 1);
      const result = await t.eval(({ name, ids }) => {
        const rt = __prehistoricRuntime;
        const work = rt.touchMap.feedback?.work;
        const loaded = new Set();
        for (let tick = 0; tick < 1300; tick++) {
          S.step();
          for (const id of ids) if (rt.denseState[3636 + id] > 0) loaded.add(id);
        }
        return { work, stock: T.stock()[name], loaded: loaded.size };
      }, { name, ids });
      t.expect.deepEqual(result.work?.assigned, ids, JSON.stringify(result));
      t.expect.equal(result.loaded, 3);
      t.expect.ok(result.stock > before, name + " delivered");
    },
  })),
  {
    name: "roster: idle filter includes squad members, excludes children, workers and warriors and refreshes live",
    async run(t) {
      await start(t);
      await t.eval(() => {
        const rt = __prehistoricRuntime, e = rt.denseState;
        rt.mainArrays.aByte[2].set([2, 3]);
        e[909 + 2] = e[909 + 3] = 2;
        e[1414 + 4] = 11;
        e[6565 + 5] = 0;
        e[3636 + 6] = 2;
        e[6464 + 7] = 11;
        e[505 + 8] = 9;
        rt.stepLegacyA2(9, -124, { x: 10, y: 42, run: false });
      });
      await tap(t, ".hud-cmd");
      await tap(t, '[data-ui-label="orders.villagers"]');
      await tap(t, '[data-ui-label="roster.idle"]');
      const shown = () => t.eval(() => [...document.querySelectorAll(".hud-member")].map(b => +b.dataset.id).sort((a,b) => a-b));
      const first = await shown();
      for (const id of [1,4,5,6,9]) t.expect.ok(!first.includes(id), JSON.stringify(first));
      for (const id of [2,3,10,11]) t.expect.ok(first.includes(id), JSON.stringify(first));
      await t.eval(() => { __prehistoricRuntime.denseState[6565 + 10] = 2; S.step(); });
      t.expect.ok(!(await shown()).includes(10));
      await tap(t, ".hud-sheet-close");
      t.expect.equal(await t.eval(() => T.ui().barMode), 0);
      t.expect.deepEqual(await t.eval(() => Array.from(__prehistoricRuntime.mainArrays.aByte[2].slice(0, 2))), [2, 3]);
    },
  },
  {
    name: "dispatch: cancel idle selection, retain squad, respect a prior order when a site is full",
    async run(t) {
      await start(t);
      await stageGroup(t);
      await tap(t, ".hud-sheet-close");
      t.expect.deepEqual(await members(t), []);
      await stageGroup(t, undefined, 2);
      const data = await t.eval(() => {
        const rt = __prehistoricRuntime, e = rt.denseState;
        const b = T.building(S.siteNear(2, 19, 42));
        const before = Array.from(rt.mainArrays.aByte[2]);
        rt.stepLegacyA2(2, -124, { x: 10, y: 42, run: false });
        rt.touchMap.order(b.x + 1, b.y + 1, false);
        const first = rt.touchMap.feedback.work;
        rt.touchMap.order(b.x + 1, b.y + 1, true);
        return { before, after: Array.from(rt.mainArrays.aByte[2]), first, repeated: rt.touchMap.feedback.work,
          other: [e[6161 + 2], e[4747 + 2], e[3131 + 2], e[3232 + 2]] };
      });
      t.expect.equal(data.first.assigned.length, 1);
      t.expect.equal(data.first.total, 10);
      t.expect.deepEqual(data.repeated, data.first);
      t.expect.deepEqual(data.after, data.before);
      t.expect.deepEqual(data.other, [2, -124, 10, 42]);
    },
  },
  {
    name: "dispatch: idle controls fit a narrow phone in Chinese and clear the order feedback",
    async run(t) {
      await t.page.setViewportSize({ width: 320, height: 568 });
      await start(t);
      await t.eval(() => { __prehistoricRuntime.selectLanguage(5); S.step(3); });
      await tap(t, ".hud-cmd");
      await tap(t, '[data-ui-label="orders.villagers"]');
      t.expect.equal(await t.page.locator(".hud-filter").count(), 4);
      await shot(t, "idle-zh");
      await tap(t, ".hud-sheet-close");
      await stageGroup(t);
      await t.tapTile(10, 42, 1);
      t.expect.equal(await t.page.locator(".hud-work-receipt").count(), 0);
      t.expect.equal(await t.page.locator(".hud-member").count(), 10);
      await shot(t, "work-zh");
      await tap(t, ".hud-sheet-close");
      t.expect.ok(!await t.visible(".hud-work-receipt"));
      t.expect.deepEqual(await members(t), []);
    },
  },
  {
    name: "dispatch: two successive sites share the group without redirecting a pending builder",
    async run(t) {
      await start(t);
      await stageGroup(t);
      const result = await t.eval(() => {
        const rt = __prehistoricRuntime;
        const a = T.building(S.siteNear(2, 19, 42)), b = T.building(S.siteNear(6, 14, 47));
        const order = building => {
          rt.touchMap.order(building.x + 1, building.y + 1, false);
          return rt.touchMap.feedback.work.assigned;
        };
        const one = order(a), two = order(b);
        const target = rt.denseState[4747 + one[0]];
        S.step(1800);
        return { one, two, retained: target === -a.id, kinds: [T.building(a.id).kind, T.building(b.id).kind] };
      });
      t.expect.equal(result.one.length, 1);
      t.expect.equal(result.two.length, 2);
      t.expect.ok(result.retained && !result.two.includes(result.one[0]));
      t.expect.deepEqual(result.kinds, [2, 6]);
    },
  },
];
