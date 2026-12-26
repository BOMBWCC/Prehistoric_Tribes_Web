// Stock is deducted at pickup. Exercise the real trip, including the interval
// before the builder returns to the site and the delivery counter catches up.
async function start(t, small = false) {
  if (small) await t.page.setViewportSize({ width: 320, height: 568 });
  await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
  await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
  await t.eval(() => {
    __prehistoricRuntime.selectLanguage(5);
    S.enter(11);
    S.step(4);
    S.look(14, 42);
    S.step(3);
    __prehistoricRuntime.game.cameraBFlag = false;
  });
}

async function shot(t, name) {
  if (!process.env.BUILDING_SHOTS) return;
  if (name.startsWith("missing-")) {
    await t.until(() => __prehistoricRuntime.denseState[2828+2] === 84,
      {max:100,chunk:1,what:"material sign raised"});
    await t.page.waitForFunction(() => getComputedStyle(document.querySelector(".notice-feed .notice")).opacity === "1");
  }
  await t.eval(() => { __prehistoricPixiMap.update(); __prehistoricPixiMap.render(); });
  await t.page.screenshot({ path: process.env.BUILDING_SHOTS + "/" + name + ".png" });
}
const tap = (t, selector) => t.page.locator(selector).tap({ timeout: 3000 });
const noHints = async t => t.expect.equal(await t.page.locator(".hud-building-status,.cost .short").count(), 0);
const price = (t, selector) => t.eval(selector => Array.from(document.querySelectorAll(selector + " [data-material]"), el => [
  Number(el.dataset.material), [...el.querySelectorAll(".n img")].map(img=>img.src.match(/digit-(\d)/)[1]).join("")
]),selector);
const setStock = (t, ...values) => t.eval(values => {
  __prehistoricRuntime.mainArrays.aShort[0].set(values, 2);
  S.step();
}, values);
const open = async (t, kind) => {
  const b = await t.eval(kind => T.building(S.buildingNear(kind, 19, 42)), kind);
  await t.tapTile(b.x, b.y, 0);
  return b;
};

export default [
  {
    name: "status: horn has four icon commands and no extra count buttons",
    async run(t) {
      await start(t, true);
      await tap(t, ".hud-cmd");
      t.expect.equal(await t.page.locator(".hud-cmd-menu button:visible").count(), 4);
      t.expect.equal(await t.page.locator(".hud-idle-count,.hud-pick-idle,.hud-fighters").count(), 0);
      await shot(t, "idle-status");
    },
  },
  {
    name: "status: all eleven cards preview the right building with total costs only (BUG-122)",
    async run(t) {
      await start(t, true);
      await setStock(t, 0, 0, 0);
      await tap(t, ".hud-build-button");
      // Wait for a normal render after opening on a narrow viewport.
      await t.step(2);
      await shot(t, "build-list");
      const views = await t.eval(() => {
        const q = x => document.querySelector(x);
        return [...document.querySelectorAll(".hud-card")].map(card => {
          const kind = Number(card.dataset.kind);
          card.click();
          const src = q(".hud-ghost img").getAttribute("src");
          if (q(".hud-building-status")) throw new Error("unexpected shortage preview");
          q(".hud-fab").click();
          return { kind, src };
        });
      });
      t.expect.equal(views.length, 11);
      for (const v of views) t.expect.equal(v.src, "hd/buildings/" + v.kind + "-1.webp");
      const hut = '.hud-card[data-kind="2"]';
      t.expect.deepEqual(await price(t, '.hud-card[data-kind="8"]'),[[1,"20"],[2,"10"]]);
      t.expect.deepEqual(await price(t,hut),[[0,"15"],[1,"5"]]);
      t.expect.equal(await t.eval(() => new Set([...document.querySelectorAll(".hud-card .cost .n")].map(el=>el.offsetWidth)).size),1);
      await setStock(t,15,5,0);
      t.expect.deepEqual(await price(t,hut),[[0,"15"],[1,"5"]]);
      await noHints(t);
    },
  },
  {
    name: "status: zero stock permits placement without an alert",
    async run(t) {
      await start(t);
      await setStock(t, 0, 0, 0);
      await tap(t, ".hud-build-button");
      await tap(t, '.hud-card[data-kind="2"]');
      await t.eval(() => { S.look(19, 42); S.step(3); });
      await noHints(t);
      t.expect.ok(await t.eval(() => __prehistoricRuntime.game.cRFlag), "can place");
      await tap(t, ".hud-place");
      await t.step(3);
      t.expect.ok(await t.eval(() => T.buildings().some(b => b.site && b.plannedKind === 2)));
      await noHints(t);
    },
  },
  {
    name: "status: a builder with no wood raises a matching wood sign and alert",
    async run(t) {
      await start(t);
      await setStock(t,0,0,0);
      await t.eval(() => {
        const b = T.building(S.siteNear(2,19,42)), map = __prehistoricRuntime.touchMap;
        map.select(2);
        map.order(b.x,b.y,false);
      });
      await t.until(() => !!document.querySelector(".notice-feed .notice-icon img[src*=icon-wood]"),
        {max:450,chunk:1,what:"first trip needs wood"});
      t.expect.equal(await t.eval(() => __prehistoricRuntime.denseState[3535+2]),2);
      await shot(t,"missing-wood");
    },
  },
  {
    name: "status: unstaffed site and paid materials in transit, delivered, replenished and completed",
    async run(t) {
      await start(t);
      await setStock(t, 10, 0, 0);
      const b = await t.eval(() => T.building(S.siteNear(2, 19, 42)));
      await t.tapTile(b.x, b.y, 0);
      await noHints(t);
      await shot(t, "site-status");
      await tap(t, ".hud-sheet-close");
      await t.eval(b => {
        const rt = __prehistoricRuntime;
        rt.touchMap.select(2);
        rt.touchMap.order(b.x, b.y, false);
        S.step();
      }, b);
      if (await t.visible(".hud-sheet-close")) await tap(t, ".hud-sheet-close");
      await t.tapTile(b.x, b.y, 0);
      await t.until(() => T.stock().wood === 0, { max: 450, what: "wood collected" });
      await t.until(() => __prehistoricRuntime.denseState[3636 + 2] === 0, { max: 450, what: "wood delivered" });
      await t.until(() => !!document.querySelector(".notice-feed .notice-icon img[src*=icon-stone]"),
        {max:450,chunk:1,what:"second trip needs stone"});
      t.expect.equal(await t.eval(() => __prehistoricRuntime.denseState[3535+2]),3);
      await shot(t,"missing-stone");
      await setStock(t, 5, 5, 0);
      await noHints(t);
      await t.until(id => T.building(id).kind === 2, { arg: b.id, max: 1500, what: "hut completed" });
      await noHints(t);
      t.expect.equal(await t.eval(() => T.stock().wood + T.stock().stone), 0);
    },
  },
  {
    name: "status: upgrade price agrees with actual deduction (BUG-123)",
    async run(t) {
      await start(t);
      await setStock(t, 5, 9, 0);
      const b = await open(t, 2);
      const upgrade = '.hud-item[data-code="16"]';
      t.expect.deepEqual(await price(t,upgrade),[[0,"5"],[1,"10"]]);
      await tap(t, upgrade);
      await t.tapTile(b.x, b.y, 0);
      await noHints(t);
      await tap(t, ".hud-sheet-close");
      await setStock(t, 5, 10, 0);
      await t.eval(b => {
        const rt = __prehistoricRuntime;
        rt.touchMap.select(2);
        rt.touchMap.order(b.x,b.y,false);
        S.step();
      }, b);
      if (await t.visible(".hud-sheet-close")) await tap(t, ".hud-sheet-close");
      await t.tapTile(b.x, b.y, 0);
      await noHints(t);
      await t.until(() => T.stock().wood === 0, { max: 450, what: "upgrade paid" });
      await noHints(t);
      await t.step(700);
      t.expect.deepEqual(await t.eval(id => [T.building(id).level, T.stock().wood, T.stock().stone], b.id), [2,0,0]);
    },
  },
  {
    name: "status: repair uses damage and clears after cancellation",
    async run(t) {
      await start(t);
      await setStock(t, 0, 0, 0);
      const b = await t.eval(() => {
        const id = S.buildingNear(2, 19, 42);
        __prehistoricRuntime.denseState[8505 + id] = 10;
        return T.building(id);
      });
      await t.tapTile(b.x, b.y, 0);
      await tap(t, '.hud-item[data-code="26"]');
      await t.tapTile(b.x, b.y, 0);
      await noHints(t);
      await tap(t, '.hud-item[data-code="28"]');
      await noHints(t);
      await t.step(2);
      t.expect.equal(await t.eval(id => T.building(id).work, b.id), 0);
    },
  },
  ...[0,4,7,8,11,2,1].map(kind => ({
    name: "status: building " + kind + " has actions without a staffing label",
    async run(t) {
      await start(t);
      await open(t, kind);
      await noHints(t);
      if (kind === 0) {
        await tap(t,'.hud-item[data-code="0"]');
        await shot(t,"armoury");
        await tap(t,'.hud-item[data-code="0"] .fewer');
      }
      if (kind === 4) {
        await tap(t, '.hud-item[data-code="17"]');
        await noHints(t);
        await tap(t, ".hud-sheet-close");
      }
      await tap(t, ".hud-sheet-close");
      t.expect.ok(!(await t.visible(".hud-sheet")));
    },
  })),
];
