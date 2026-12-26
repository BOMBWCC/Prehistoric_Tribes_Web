import { stageGroup } from "../squad-helpers.mjs";
// Drive the HUD with touch events. Also reproduce interruptions that don't
// always produce a last pointermove or pointerup on the original target.
const tap = (t, selector) => t.page.locator(selector).tap({ timeout: 3000 });
async function start(t) {
  await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
  await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
  await t.eval(() => {
    S.enter(11);
    S.step(4);
    S.look(14, 42);
    S.step(10);
    __prehistoricRuntime.game.cameraBFlag = false;
  });
}
const fire = (t, type, dx = 0, dy = 0, target = "canvas.screen", id = 7) =>
  t.eval(({ type, dx, dy, target, id }) => {
    const el = document.querySelector(target);
    const b = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch",
      pointerId: id, isPrimary: id === 7, clientX: b.left + b.width / 2 + dx, clientY: b.top + b.height / 2 + dy }));
  }, { type, dx, dy, target, id });
const blur = t => t.eval(() => window.dispatchEvent(new Event("blur")));
const group = t => t.eval(() => {
  const rt = __prehistoricRuntime, g = rt.game;
  return [g.barMode, g.selectionGroup, g.kByte, ...Array.from(rt.mainArrays.aByte[4]).filter(Boolean)];
});
const waitBox = t => t.page.waitForFunction(() => !!__prehistoricRuntime.touchMap.boxEnd, null, { timeout: 3000 });

export default [
  {
    name: "cancel: interrupt a new box without losing the original group",
    async run(t) {
      await start(t);
      await stageGroup(t);
      const before = await group(t);
      t.expect.equal(before.length, 13);
      await fire(t, "pointerdown");
      await waitBox(t);
      await fire(t, "pointermove", -60, -60);
      await fire(t, "pointercancel");
      await fire(t, "pointerup");
      t.expect.deepEqual(await group(t), before);
      t.expect.ok(await t.visible(".hud-group"));
      t.expect.ok(await t.eval(() => !__prehistoricRuntime.game.boxSelecting && !__prehistoricRuntime.touchMap.boxEnd));
      await tap(t, ".hud-sheet-close");
      t.expect.equal((await group(t))[0], 0);
    },
  },
  {
    name: "cancel: box cancel button cannot restart selection under a held finger",
    async run(t) {
      await start(t);
      await fire(t, "pointerdown");
      await waitBox(t);
      await t.tap('.hud-action[data-ui-label="a11y.cancelBox"]', 0);
      await t.eval(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
      t.expect.ok(await t.eval(() => !__prehistoricRuntime.touchMap.boxEnd), "box restarted");
      await fire(t, "pointerup");
      t.expect.equal((await group(t))[0], 0);
    },
  },
  {
    name: "cancel: second finger on X cancels a box and leaves the group ready for another order",
    async run(t) {
      await start(t);
      await stageGroup(t);
      const before = await group(t);
      const session = await t.page.context().newCDPSession(t.page);
      const send = (type, touchPoints) => session.send("Input.dispatchTouchEvent", {type,touchPoints});
      const finger = { x: 125, y: 320, id: 1 };
      await send("touchStart", [finger]);
      await waitBox(t);
      const x = await t.page.locator('.hud-action[data-ui-label="a11y.cancelBox"]').boundingBox();
      t.expect.ok(x);
      await send("touchStart", [finger, { x: x.x + x.width / 2, y: x.y + x.height / 2, id: 2 }]);
      t.expect.ok(await t.eval(() => !__prehistoricRuntime.touchMap.boxEnd));
      await send("touchEnd", []);
      t.expect.deepEqual(await group(t), before);
      await t.tapTile(10,42,0);
      t.expect.equal(await t.eval(() => __prehistoricRuntime.touchMap.feedback?.ty), 42);
    },
  },
  {
    name: "cancel: dropping far from a press without a final move cannot select the store",
    async run(t) {
      await start(t);
      await t.eval(() => {
        const s = __prehistoricScreen, r = s.element.getBoundingClientRect(), p = s.tileToCss(11, 47);
        for (const [type, dx] of [["pointerdown",0],["pointerup",60]]) {
          s.element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "touch", isPrimary: true, pointerId: 7,
            clientX: r.left + p.x + 4 + dx, clientY: r.top + p.y + 4 }));
        }
      });
      t.expect.equal((await group(t))[0], 0);
    },
  },
  ...["pointercancel", "lostpointercapture", "blur"].map(reason => ({
    name: "cancel: " + reason + " clears the temporary ring and stale release",
    async run(t) {
      await start(t);
      const state = await t.eval(reason => {
        const s = __prehistoricScreen, r = s.element.getBoundingClientRect(), p = s.tileToCss(11,47);
        const touch = type => s.element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "touch",
          pointerId: 7, isPrimary: true, clientX: r.left + p.x + 4, clientY: r.top + p.y + 4 }));
        touch("pointerdown");
        const early = __prehistoricPixiMap.preselected.building;
        if (reason === "blur") window.dispatchEvent(new Event("blur")); else touch(reason);
        const cleared = __prehistoricPixiMap.preselected.building;
        touch("pointerup");
        return [early, cleared, __prehistoricRuntime.game.barMode];
      }, reason);
      t.expect.deepEqual(state, [2,0,0]);
      await t.tapTile(11,47,0);
      t.expect.ok(await t.visible(".hud-sheet-row"), "next tap accepted");
    },
  })),
  {
    name: "cancel: sliding off the horn cannot rally or open the menu",
    async run(t) {
      await start(t);
      const session = await t.page.context().newCDPSession(t.page);
      const box = await t.page.locator(".hud-cmd").boundingBox();
      const point = { x: box.x + 26, y: box.y + 26 };
      const send = (type, touchPoints) => session.send("Input.dispatchTouchEvent", {type,touchPoints});
      await send("touchStart", [point]);
      await send("touchMove", [{...point, x: point.x - 80}]);
      await t.page.waitForTimeout(560);
      await send("touchEnd", []);
      t.expect.ok(!(await t.visible(".hud-ghost")), "accidental rally");
      t.expect.ok(!(await t.visible(".hud-cmd-menu")));
      await tap(t, ".hud-cmd");
      t.expect.ok(await t.visible('[data-ui-label="orders.villagers"]'));
    },
  },
  {
    name: "cancel: blur prevents a queued long press and the next tap still works",
    async run(t) {
      await start(t);
      await fire(t, "pointerdown", 0, 0, ".hud-cmd");
      await blur(t);
      await t.page.waitForTimeout(560);
      t.expect.ok(!(await t.visible(".hud-ghost")));
      await tap(t, ".hud-cmd");
      t.expect.ok(await t.visible('[data-ui-label="orders.villagers"]'));
    },
  },
  {
    name: "cancel: second finger turns an unfinished box into a pinch and preserves selection",
    async run(t) {
      await start(t);
      await stageGroup(t);
      const before = await group(t);
      await fire(t, "pointerdown", -60);
      await waitBox(t);
      await fire(t, "pointerdown", 60, 0, "canvas.screen", 8);
      await fire(t, "pointermove", 15, 0, "canvas.screen", 8);
      await fire(t, "pointerup", 15, 0, "canvas.screen", 8);
      await fire(t, "pointerup", -60);
      t.expect.deepEqual(await group(t), before);
      t.expect.ok(await t.eval(() => !__prehistoricRuntime.touchMap.boxEnd));
    },
  },
  {
    name: "cancel: dismissing the squad menu on the map doesn't also issue a group order",
    async run(t) {
      await start(t);
      await t.eval(() => {
        __prehistoricRuntime.mainArrays.aByte[2].set([2,3]);
        S.step();
      });
      await tap(t, ".hud-squad:not(.plus):visible");
      const chip = ".hud-squad:not(.plus)";
      await fire(t, "pointerdown", 0, 0, chip);
      await t.page.locator(".hud-squad-question:visible").waitFor({ timeout: 2000 });
      await fire(t, "pointerup", 0, 0, chip);
      const order = () => t.eval(() => __prehistoricRuntime.touchMap.feedback?.ty ?? null);
      t.expect.equal(await order(), null);
      await t.tapTile(10,42,0);
      t.expect.ok(!(await t.visible(".hud-squad-question")));
      t.expect.equal(await order(), null, "first tap only closes the menu");
      await t.tapTile(10,42,0);
      t.expect.equal(await order(), 42, "next tap sends an order");
    },
  },
  {
    name: "cancel: swiping over a confirmation then lifting on it never confirms",
    async run(t) {
      await start(t);
      await t.tapTile(11,47,0);
      await tap(t, '.hud-item[data-code="17"]');
      const confirm = ".hud-sheet-tick";
      await fire(t, "pointerdown", 0, 0, confirm);
      await fire(t, "pointermove", -45, 0, confirm);
      await fire(t, "pointerup", 0, 0, confirm);
      await t.eval(selector => document.querySelector(selector).dispatchEvent(new MouseEvent("click",
        { bubbles: true, detail: 1, cancelable: true })), confirm);
      t.expect.ok(await t.visible(".hud-sheet-confirm"));
      await tap(t, ".hud-sheet-close");
      t.expect.ok(await t.visible(".hud-sheet-row"));
      t.expect.equal(await t.eval(() => T.building(2).hp), 50);
    },
  },
  {
    name: "cancel: blur interrupts a store swipe without issuing an order",
    async run(t) {
      await start(t);
      await t.eval(() => { __prehistoricRuntime.mainArrays.aShort[0][7] = 3; });
      await t.tapTile(11,47);
      const spear = '.hud-item[data-code="2"]';
      await fire(t, "pointerdown", 0, 0, spear);
      await fire(t, "pointermove", 0, -35, spear);
      await fire(t, "pointermove", -200, -180, spear);
      t.expect.ok(!(await t.visible(".hud-pick-marker")));
      await blur(t);
      t.expect.ok(!(await t.visible(".hud-pick-marker")));
      const view = () => t.eval(() => __prehistoricScreen.viewTransform());
      const stopped = await view();
      await t.eval(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
      t.expect.deepEqual(await view(), stopped);
      await fire(t, "pointerup", -200, -180, spear);
      t.expect.equal(await t.eval(() => __prehistoricRuntime.mainArrays.aShort[0][7]), 3);
      t.expect.ok(await t.eval(() => !T.villagers().some(v => __prehistoricRuntime.denseState[2828 + v.id] === 46)));
      await tap(t, spear);
      t.expect.ok(await t.visible(".hud-prompt"));
    },
  },
];
