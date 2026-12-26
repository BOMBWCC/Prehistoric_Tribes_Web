import { dragBox } from "../squad-helpers.mjs";
// Play through connected HUD actions without giving the simulation a tick between taps.
async function camp(t) {
  if (process.env.MENU_SHOTS) await t.page.addStyleTag({ content: 'pre[aria-label] { display: none !important }' });
  return t.eval(() => {
    S.enter(11);
    S.step(5);
    S.stock(112);
    const hut = T.buildings().find((b) => b.kind === 3);
    const store = T.building(S.buildingNear(6, hut.x + 1, hut.y + 1));
    S.look(hut.x, hut.y);
    S.step(20);
    __prehistoricRuntime.game.cameraBFlag = false;
    const adults = T.villagers().filter((v) => v.age >= 14 && !v.inside && v.id !== T.ui().chief);
    return { hut, store, a: adults[0], b: adults[1] };
  });
}

async function tile(t, x, y) {
  const point = await t.eval(([x, y]) => {
    const s = __prehistoricScreen, box = s.element.getBoundingClientRect();
    const p = s.tileToCss(x, y), q = s.tileToCss(x + 1, y + 1);
    return [box.left + (p.x + q.x) / 2, box.top + (p.y + q.y) / 2];
  }, [x, y]);
  await t.page.touchscreen.tap(...point);
}

const tap = (t, selector) => t.page.locator(selector).tap({ timeout: 3000 });
const menu = (t) => tap(t, ".hud-menu-button");
const item = (t, key) => tap(t, `.hud-menu-item[data-ui-label="menu.${key}"]`);
const close = (t) => tap(t, ".hud-sheet-close");
const team = (t) => t.eval(() => T.ui().group);
async function screenshot(t, name) {
  if (process.env.MENU_SHOTS) await t.page.screenshot({ path: `${process.env.MENU_SHOTS}-${name}.png` });
}
async function answer(t, yes) {
  await t.page.evaluate(() => {
    window.confirmClosed = new Promise((done) => document.querySelector("dialog.confirm")
      .addEventListener("close", () => done(true), { once: true }));
  });
  await tap(t, yes ? "dialog.confirm .yes" : "dialog.confirm .no");
  await t.eval(() => window.confirmClosed);
}

async function firstSave(t) {
  await menu(t);
  await item(t, "save");
  return t.until(() => __prehistoricRuntime.game.screen === 10, { max: 40, chunk: 1, what: "save complete" });
}

export default [
  {
    name: "story: tap a villager and the chief's hut, then dismiss the reply",
    async run(t) {
      const { a, hut } = await camp(t);
      await tile(t, a.x, a.y);
      t.expect.equal(await t.eval(() => T.ui().selected), a.id);
      await tile(t, hut.x + 1, hut.y + 1);
      await t.until(() => document.querySelector('.story-hud[data-kind="reply"]:not([hidden])'), { max: 20, chunk: 1, what: "villager reply" });
      t.expect.equal(await t.eval(() => T.ui().selected), a.id, "still selected");
      await tap(t, ".story-hud .story-box");
      t.expect.equal(await t.eval(() => T.ui().selected), a.id, "dismissing a reply does not tap the map");
    },
  },
  {
    name: "touch chain: change villager, order, deselect, switch buildings and return to the map",
    async run(t) {
      const { a, b, hut, store } = await camp(t);
      const start = await t.eval(() => T.ui().frame);
      await tile(t, a.x, a.y);
      t.expect.equal(await t.eval(() => T.ui().selected), a.id);
      await tile(t, b.x, b.y);
      t.expect.equal(await t.eval(() => T.ui().selected), b.id);
      const dest = await t.eval((b) => T.freeSpot(b.x + 3, b.y, 1), b);
      await tile(t, ...dest);
      await close(t);
      for (const building of [store, hut, store]) {
        await tile(t, building.x + 1, building.y + 1);
        t.expect.equal(await t.eval(() => __prehistoricRuntime.game.qCounter), building.id);
        t.expect.equal(await t.visible('.hud-item[data-code="17"]'), building.id === store.id);
      }
      await close(t);
      const result = await t.eval(([a, b]) => {
        const target = (id) => { const v = T.villager(id); return [v.targetX, v.targetY]; };
        return [T.ui().frame, T.ui().barMode, target(a), target(b)];
      }, [a.id, b.id]);
      t.expect.deepEqual(result, [start, 0, [a.targetX, a.targetY], dest]);
    },
  },
  {
    name: "touch chain: store and switch both squads, give an order immediately",
    async run(t) {
      const { a, b } = await camp(t);
      const start = await t.eval(() => T.ui().frame);
      for (const [v, row] of [[a, 2], [b, 3]]) {
        await dragBox(t, v);
        await tap(t, `[data-squad="${row - 1}"].plus`);
        t.expect.equal(await team(t), row);
        await close(t);
      }
      const chips = t.page.locator(".hud-squad:not(.plus)");
      await chips.nth(0).tap();
      t.expect.equal(await team(t), 2);
      t.expect.ok(!(await t.visible(".hud-squad.plus")), "both slots are full");
      await chips.nth(1).tap();
      t.expect.equal(await team(t), 3);
      t.expect.equal(await t.eval(() => T.ui().frame), start);
      await screenshot(t, "second-squad");
      const dest = await t.eval((b) => T.freeSpot(b.x + 3, b.y, 1), b);
      await tile(t, ...dest);
      await t.step(6);
      const result = await t.eval(([a, b]) => {
        const target = (id) => { const v = T.villager(id); return [v.targetX, v.targetY]; };
        return [T.ui().group, target(a), target(b)];
      }, [a.id, b.id]);
      t.expect.deepEqual(result, [3, [a.targetX, a.targetY], dest]);
      // After panning away, tapping the active squad again should find its first member.
      await t.eval(() => { S.look(0, 0); __prehistoricScreen.updateView(); });
      const memberVisible = () => t.eval((id) => {
        const v = T.villager(id), screen = __prehistoricScreen;
        const p = screen.tileToCss(v.x, v.y);
        const box = screen.element.getBoundingClientRect();
        return p.x >= 0 && p.x < box.width && p.y >= 0 && p.y < box.height;
      }, b.id);
      t.expect.equal(await memberVisible(), false);
      await chips.nth(1).tap();
      t.expect.equal(await memberVisible(), true);
    },
  },
  {
    name: "touch chain: save a custom game, resume, reopen, cancel overwrite and load the original stock",
    async run(t) {
      await camp(t);
      const save = await firstSave(t);
      await t.step(6);
      await menu(t);
      await t.step(5);
      await t.eval(() => S.stock(51));
      await menu(t);
      const state = await t.eval(() => {
        const g = __prehistoricRuntime.game;
        return { screen: g.screen, saved: g.actionWFlag, held: g.wFlag,
          canLoad: !document.querySelector('[data-ui-label="menu.load"].hud-menu-item').disabled };
      });
      t.expect.ok(state.canLoad, JSON.stringify(state));
      await item(t, "save");
      await screenshot(t, "overwrite");
      await answer(t, false);
      await item(t, "load");
      await answer(t, true);
      const load = await t.until(() => T.ui().onMap, { max: 40, chunk: 1, what: "load complete" });
      t.expect.equal(await t.eval(() => T.stock().wood), 112);
      t.expect.deepEqual({ save, load }, { save: 0, load: 0 });
    },
  },
  {
    name: "touch chain: campaign save and load use the campaign slot",
    async run(t) {
      await t.eval(() => { S.enter(2); S.step(4); S.stock(88); });
      t.expect.equal(await firstSave(t), 0);
      await menu(t);
      await t.eval(() => S.stock(33));
      await menu(t);
      await item(t, "load");
      await answer(t, true);
      t.expect.deepEqual(await t.eval(() => [T.ui().onMap, T.ui().mission, T.stock().wood,
        __prehistoricRuntime.game.actionWFlag]), [true, 2, 88, false]);
    },
  },
  {
    name: "touch chain: a failed overwrite leaves Load available and the earlier save intact",
    async run(t) {
      await camp(t);
      await firstSave(t);
      await t.step(8);
      await t.eval(() => {
        S.stock(18);
        Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
      });
      await item(t, "save");
      await answer(t, true);
      await t.until(() => /内存不足|Not enough memory/.test(document.querySelector(".notice-feed").textContent),
        { max: 40, chunk: 1, what: "failure notice" });
      await t.step(6);
      t.expect.ok(await t.page.locator('.hud-menu-item[data-ui-label="menu.load"]').isEnabled(), "Load after write failure");
      await item(t, "load");
      await answer(t, true);
      await t.until(() => T.ui().onMap, { max: 40, chunk: 1, what: "recover previous save" });
      t.expect.equal(await t.eval(() => T.stock().wood), 112);
    },
  },
  {
    name: "touch chain: cancel load, overwrite, load, cancel quit and confirm quit",
    async run(t) {
      await camp(t);
      await firstSave(t);
      await t.step(8);
      await t.eval(() => S.stock(73));
      await item(t, "load");
      await answer(t, false);
      t.expect.equal(await t.eval(() => T.stock().wood), 73);
      await item(t, "save");
      await answer(t, true);
      await t.eval(() => S.stock(17));
      await item(t, "load");
      await answer(t, true);
      t.expect.equal(await t.eval(() => T.stock().wood), 73);
      await t.step(2);
      await menu(t);
      await item(t, "quit");
      await answer(t, false);
      t.expect.ok(await t.visible(".hud-menu"));
      await item(t, "quit");
      await answer(t, true);
      await t.step(2);
      t.expect.ok(await t.visible('.start-menu[data-page="main"]'), "back to start");
    },
  },
];
