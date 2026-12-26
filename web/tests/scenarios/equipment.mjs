import { stageGroup } from "../squad-helpers.mjs";
// Commands start on the real HUD. Check both the immediate orders and actual pickups.
const tap = (t, selector) => t.page.locator(selector).tap({ timeout: 3000 });
async function start(t, small = false) {
  if (small) await t.page.setViewportSize({ width: 320, height: 568 });
  await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
  await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
  await t.eval(small => {
    const rt = __prehistoricRuntime;
    if (small) rt.selectLanguage(5);
    S.enter(11);
    S.step(4);
    S.look(12, 44);
    S.step(6);
    rt.game.cameraBFlag = false;
  }, small);
}
async function shot(t, name) {
  if (!process.env.BUILDING_SHOTS) return;
  await t.eval(() => { __prehistoricPixiMap.update(); __prehistoricPixiMap.render(); });
  await t.page.screenshot({ path: process.env.BUILDING_SHOTS + "/" + name + ".png" });
}
const stock = t => t.eval(() => {
  const rt = __prehistoricRuntime, row = rt.mainArrays.aShort[0], e = rt.denseState;
  const ids = Array.from({ length: 11 }, (_, i) => i + 1);
  return { clubs: row[5], spears: row[7], stone: row[3], held: ids.map(id => e[6565 + id]),
    going: ids.filter(id => e[2828 + id] >= 44 && e[2828 + id] <= 49),
    team: Array.from(rt.mainArrays.aByte[rt.game.selectionGroup] ?? []).filter(Boolean) };
});
const open = async t => {
  await t.tapTile(11, 47, 1);
  t.expect.equal(await t.page.locator(".hud-auto-equip").count(), 0);
  t.expect.ok(await t.visible(".hud-item"), "store with group");
};

export default [
  {
    name: "equipment: the first arrival gets the last spear, others return to their own tiles",
    async run(t) {
      await start(t,true);
      await stageGroup(t,[2,3,4,5,6,7]);
      const home = await t.eval(() => {
        const rt = __prehistoricRuntime, e = rt.denseState;
        rt.mainArrays.aShort[0][7] = 1;
        e[6565+5] = 3;
        e[1414+6] = 10;
        return [2,3,4,7].map(i => [e[i],e[101+i]]);
      });
      await open(t);
      await shot(t,"store");
      await tap(t,'.hud-item[data-code="2"]');
      const first = await stock(t);
      t.expect.deepEqual(first.going,[2,3,4,7],JSON.stringify(first));
      t.expect.equal(first.spears,1);
      await t.step(550);
      const done = await stock(t);
      t.expect.deepEqual(done.held.slice(1,7),[9,2,9,3,9,9],JSON.stringify(done));
      t.expect.equal(done.spears,0);
      t.expect.deepEqual(await t.eval(() => {
        const e = __prehistoricRuntime.denseState;
        return [2,3,4,7].map(i => [e[i],e[101+i]]);
      }),home);
    },
  },
  {
    name: "equipment: one-person squad resumes woodcutting after pickup",
    async run(t) {
      await start(t);
      await t.eval(() => {
        const rt = __prehistoricRuntime;
        rt.mainArrays.aShort[0][7] = 1;
        rt.stepLegacyA2(2,-124,{x:10,y:42,run:false});
        S.step(50);
      });
      await stageGroup(t,[2],2);
      await open(t);
      await tap(t,'.hud-item[data-code="2"]');
      await t.step(350);
      t.expect.deepEqual(await t.eval(() => {
        const e = __prehistoricRuntime.denseState;
        return [e[6565+2],e[6464+2],e[6262+2],e[6363+2]];
      }),[2,11,10,42]);
    },
  },
  {
    name: "equipment: unload only calls carriers",
    async run(t) {
      await start(t);
      await stageGroup(t,[2,3,4]);
      await t.eval(() => {
        const e = __prehistoricRuntime.denseState;
        e[3535+2] = 2;
        e[3636+2] = 3;
      });
      await open(t);
      await tap(t,'.hud-item[data-code="29"]');
      t.expect.deepEqual(await t.eval(() => [2,3,4].map(i=>__prehistoricRuntime.denseState[2828+i] === 73)),[true,false,false]);
      await t.step(250);
      t.expect.equal(await t.eval(() => __prehistoricRuntime.denseState[3636+2]),0);
    },
  },
  ...[0, 1, 2].map(code => ({
    name: "equipment: two squads share last item " + code,
    async run(t) {
      await start(t);
      await t.eval(code => {
        const rt = __prehistoricRuntime;
        rt.mainArrays.aByte[2].set([2, 3]);
        rt.mainArrays.aByte[3].set([4, 5]);
        rt.mainArrays.aShort[0][code === 1 ? 3 : 5 + code] = code === 1 ? 7 : 1;
        S.step();
      }, code);
      await t.tap(".hud-squad:not(.plus)", 0);
      await open(t);
      const button = '.hud-item[data-code="' + code + '"]';
      await tap(t, button);
      const before = await stock(t);
      t.expect.equal(before.going.length, 2, JSON.stringify(before));
      // Different squad, same frame. Both squads may set out.
      await t.eval(() => {
        const rt = __prehistoricRuntime;
        document.querySelectorAll(".hud-squad:not(.plus)")[1].click();
        rt.touchMap.order(11, 47, false);
        __prehistoricDebugRender();
      });
      await t.tap(button, 0);
      const repeat = await stock(t);
      t.expect.deepEqual(repeat.team, [4, 5]);
      t.expect.deepEqual(repeat.going, [2,3,4,5]);
      await t.step(500);
      const done = await stock(t);
      t.expect.equal(done.held.filter(w => w === code).length, 1);
      t.expect.equal([done.clubs, done.stone, done.spears][code], code === 1 ? 2 : 0);
    },
  })),
  {
    name: "equipment: armed filter includes squad members without moving them",
    async run(t) {
      await start(t);
      await t.eval(() => {
        const rt = __prehistoricRuntime;
        rt.mainArrays.aByte[2].set([2, 3]);
        for (const id of [1, 2, 3, 4, 5, 6]) rt.denseState[6565 + id] = 2;
        rt.denseState[1414 + 6] = 8;
        S.step();
      });
      await tap(t, ".hud-cmd");
      await shot(t, "fighters");
      await tap(t, '[data-ui-label="orders.villagers"]');
      await tap(t, '[data-ui-label="roster.armed"]');
      const ids = await t.eval(() => [...document.querySelectorAll(".hud-member")].map(el => +el.dataset.id).sort());
      t.expect.deepEqual(ids, [1,2,3,4,5,6]);
      t.expect.deepEqual(await t.eval(() => [2, 3].map(i => Array.from(__prehistoricRuntime.mainArrays.aByte[i]).filter(Boolean))), [[2, 3], []]);
    },
  },
  {
    name: "equipment: holding horn no longer places a flag, tap rally to preview and confirm",
    async run(t) {
      await start(t);
      const horn = await t.page.locator(".hud-cmd").boundingBox();
      const cdp = await t.page.context().newCDPSession(t.page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: horn.x + 25, y: horn.y + 25 }] });
      await t.page.waitForTimeout(550);
      t.expect.ok(!await t.visible(".hud-ghost.order"));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      if (!await t.visible(".hud-cmd-menu")) await tap(t, ".hud-cmd");
      await tap(t, '[data-ui-label="orders.formUp"]');
      t.expect.ok(await t.visible(".hud-ghost.order"));
      await tap(t, ".hud-fab");
      t.expect.equal(await t.eval(() => T.ui().barMode), 0);
      await tap(t, ".hud-cmd");
      await tap(t, '[data-ui-label="orders.formUp"]');
      await t.tapTile(16, 40, 2);
      await tap(t, ".hud-place");
      await t.step(4);
      t.expect.equal(await t.eval(() => __prehistoricRuntime.game.formUpActive), true);
    },
  },
];
