import { dragBox } from "../squad-helpers.mjs";

async function start(t) {
  await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
  await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
  await t.eval(() => {
    const rt = __prehistoricRuntime;
    rt.selectLanguage(5);
    S.enter(11);
    S.step(4);
    S.look(14,44);
    S.step(6);
    rt.game.cameraBFlag = false;
  });
}
const shot = async (t, name) => {
  if (!process.env.ROSTER_SHOTS) return;
  await t.eval(async () => {
    __prehistoricPixiMap.update();
    __prehistoricPixiMap.render();
    await Promise.all([...document.images].filter(i => i.src && i.getClientRects().length).map(i => i.decode()));
    await new Promise(resolve => setTimeout(resolve, 260));
  });
  await t.page.screenshot({ path: process.env.ROSTER_SHOTS + "/" + name + ".png" });
};
const tap = (t, selector) => t.page.locator(selector).tap({ timeout: 3000 });
const chip = n => `[data-squad="${n}"]`;
const groups = t => t.eval(() => [2,3].map(row => Array.from(__prehistoricRuntime.mainArrays.aByte[row]).filter(Boolean)));
const shown = t => t.eval(() => [...document.querySelectorAll(".hud-member")].map(b => +b.dataset.id));
const close = t => tap(t, ".hud-sheet-close");
const confirm = t => tap(t, ".hud-sheet-tick");
const filter = (t, name) => tap(t, '[data-ui-label="roster.' + name + '"]');
const open = async t => {
  await tap(t, ".hud-cmd");
  await tap(t, '[data-ui-label="orders.villagers"]');
};
export default [
  ...[320,390].map(width => ({
    viewport: { width, height: width === 320 ? 568 : 844 },
    name: "roster: four filters, hats, weapons, swipe and inspect without issuing orders at " + width,
    async run(t) {
      await start(t);
      await t.eval(() => {
        const e = __prehistoricRuntime.denseState;
        // Match each hat with a job. Neither worker should pass the idle filter.
        e[6464 + 2] = 37;
        e[6464 + 3] = 56;
        e[2222 + 2] = 9;
        e[2222 + 3] = 12;
        e[6565 + 4] = 2;
        e[1414 + 5] = 8;
      });
      await open(t);
      const all = await shown(t);
      t.expect.equal(all.length, 11);
      t.expect.ok(await t.visible('.hud-member[data-id="2"] img[src$="hat-cook.webp"]'));
      t.expect.ok(await t.visible('.hud-member[data-id="3"] img[src$="hat-builder.webp"]'));
      t.expect.ok(await t.visible('.hud-member[data-id="4"] img[src$="/spear.webp"]'));
      t.expect.ok(await t.visible('.hud-member[data-id="5"] img[src$="pt-child.webp"]'));
      t.expect.ok(await t.eval(() => {
        const buttons = [...document.querySelectorAll(".hud-filter, .hud-sheet-close")].map(el => el.getBoundingClientRect()).sort((a,b) => a.x-b.x);
        return buttons.every((r,i) => r.width >= 44 && r.height >= 44 && r.right <= innerWidth && (!i || buttons[i-1].right <= r.left));
      }));
      await shot(t, "roster" + width);
      const cdp = await t.page.context().newCDPSession(t.page);
      const send = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{x, y: (width === 320 ? 568 : 844) - 60}] : [] });
      await send("touchStart", 266);
      for (const x of [225,190,120,75,30]) await send("touchMove", x);
      await send("touchEnd");
      await t.page.waitForFunction(() => document.querySelector(".hud-group").scrollLeft > 40, null, {timeout: 2000});
      t.expect.ok(!await t.visible(".hud-villager"));
      await filter(t, "children");
      await shot(t, "children" + width);
      t.expect.deepEqual(await shown(t), [5]);
      await filter(t, "armed");
      t.expect.deepEqual(await shown(t), [4]);
      await shot(t, "armed" + width);
      await tap(t, ".hud-member");
      t.expect.ok(await t.visible(".hud-villager"));
      await close(t);
      t.expect.deepEqual(await shown(t), [4]);
      await filter(t, "idle");
      t.expect.deepEqual((await shown(t)).sort((a, b) => a - b), [6, 7, 8, 9, 10, 11]);
      await shot(t, "idle" + width);
      await close(t);
      t.expect.equal(await t.eval(() => T.ui().barMode), 0);
      await open(t);
      t.expect.deepEqual(await shown(t), all);
    }
  })),
  {
    viewport: {width: 320, height: 568},
    name: "squads: box, cancel transfer, replace, recall, long press and disband",
    async run(t) {
      await start(t);
      const first = await t.eval(() => {
        const rt = __prehistoricRuntime;
        rt.mainArrays.aByte[2].set([2,3]);
        rt.mainArrays.aByte[3].set([4,5]);
        S.step();
        return T.villager(2);
      });
      await dragBox(t, first);
      t.expect.deepEqual(await shown(t), [2]);
      t.expect.deepEqual(await groups(t), [[2,3],[4,5]]);
      await tap(t, chip(2));
      await shot(t, "transfer");
      await t.eval(() => { __prehistoricRuntime.selectLanguage(0); S.step(); });
      t.expect.ok((await t.page.locator(".hud-squad-question").innerText()).includes("Replace"));
      t.expect.ok(await t.eval(() => {
        const line = document.querySelector(".hud-squad-question");
        return line.scrollWidth <= line.clientWidth && line.scrollHeight <= line.clientHeight;
      }));
      await t.eval(() => { __prehistoricRuntime.selectLanguage(5); S.step(); });
      t.expect.ok((await t.page.locator(".hud-squad-question").innerText()).includes("转入 1"));
      await close(t);
      t.expect.deepEqual(await groups(t), [[2,3],[4,5]]);
      t.expect.deepEqual(await shown(t), [2]);
      await tap(t, chip(2));
      await confirm(t);
      t.expect.deepEqual(await groups(t), [[3],[2]]);
      t.expect.deepEqual(await t.eval(() => [...__prehistoricRuntime.denseState.slice(911,915)]), [3,2,0,0]);
      await tap(t, chip(1));
      t.expect.deepEqual(await shown(t), [3]);
      await tap(t, chip(2));
      t.expect.deepEqual(await shown(t), [2]);
      await tap(t, ".hud-member");
      await close(t);
      t.expect.deepEqual(await shown(t), [2]);
      const loc = t.page.locator(chip(2));
      const r = await loc.boundingBox();
      const cdp = await t.page.context().newCDPSession(t.page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{x:r.x+25,y:r.y+25}] });
      await t.page.locator(".hud-squad-question:visible").waitFor({ timeout: 2500 });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      t.expect.ok((await t.page.locator(".hud-squad-question").innerText()).includes("解散"));
      await shot(t, "disband");
      await confirm(t);
      t.expect.deepEqual(await groups(t), [[3],[]]);
      t.expect.ok(!await t.visible(chip(2)));
      t.expect.equal(await t.eval(() => T.ui().barMode), 0);
    },
  },
  {
    name: "squads: choose slot two first, transfer on save, empty box and orders preserve the roster",
    async run(t) {
      await start(t);
      const [a,b] = await t.eval(() => [T.villager(2),T.villager(3)]);
      await dragBox(t, a, b);
      const ids = await shown(t);
      t.expect.ok(ids.includes(2) && ids.includes(3), JSON.stringify(ids));
      t.expect.equal(await t.page.locator(".hud-squad.plus:visible").count(), 2);
      await shot(t, "selection");
      await tap(t, chip(2));
      t.expect.deepEqual(await groups(t), [[],ids]);
      await shot(t, "saved");
      // Chrome can keep :active for a frame after a tap (94% press scale).
      await t.page.waitForFunction(selector => !document.querySelector(selector).matches(":active"), chip(2));
      const old = await t.page.locator(chip(2)).boundingBox();
      await dragBox(t, await t.eval(() => { const [x,y] = T.freeSpot(14,44,1); return {x,y}; }));
      t.expect.deepEqual(await shown(t), ids);
      t.expect.ok(!await t.visible(chip(1)));
      await dragBox(t, a, b);
      t.expect.deepEqual(await t.page.locator(chip(2)).boundingBox(), old);
      await tap(t, chip(1));
      t.expect.deepEqual(await groups(t), [ids,[]]);
      t.expect.ok(!await t.visible(chip(2)));
      await dragBox(t, a, b);
      await t.tapTile(10,42,0);
      t.expect.ok(!await t.visible(chip(2)));
      t.expect.equal(await t.page.locator(".hud-work-receipt").count(), 0);
      t.expect.deepEqual(await groups(t), [ids,[]]);
    },
  },
];
