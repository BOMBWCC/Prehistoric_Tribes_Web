// Death and succession use real gameplay frames. Feed bursts use the queue
// observer directly so the three-line limit is independent of game speed.
async function start(t, chinese) {
  await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
  await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
  await t.eval(zh => {
    if (zh) __prehistoricRuntime.selectLanguage(5);
    S.enter(11);
    S.step(6);
    S.look(14, 42);
    S.step(3);
  }, chinese);
}

async function shot(t, name) {
  if (!process.env.CHIEF_SHOTS) return;
  await t.eval(async () => {
    __prehistoricPixiMap.update();
    __prehistoricPixiMap.render();
    await Promise.all(document.getAnimations().filter(a => a.animationName === "notice-in").map(a => a.finished));
    await Promise.all([...document.images].filter(i => i.src && i.getClientRects().length).map(i => i.decode()));
  });
  await t.page.screenshot({ path: process.env.CHIEF_SHOTS + "/" + name + ".png" });
}

async function tapPerson(t, id) {
  const point = await t.eval(id => {
    const sc = __prehistoricScreen, rt = __prehistoricRuntime;
    const [x, y] = S.where(id);
    S.look(x, y);
    rt.game.cameraBFlag = false;
    const rect = sc.element.getBoundingClientRect(), p = sc.tileToCss(x, y);
    const scale = sc.viewTransform().cssPerGame;
    return { x: rect.left + p.x + (11 + rt.denseState[202 + id]) * scale,
      y: rect.top + p.y + (8 + rt.denseState[303 + id]) * scale };
  }, id);
  await t.page.touchscreen.tap(point.x, point.y);
  await t.step(1);
}

export default [true, false].flatMap(zh => {
  const lang = zh ? "zh" : "en";
  const viewport = zh ? { width: 390, height: 844 } : { width: 320, height: 568 };
  const surface = zh ? ".minimap" : ".hud-placement";
  return [{
    name: "notices: succession takes over an open " + surface,
    viewport,
    async run(t) {
      await start(t, zh);
      await t.tap(zh ? ".hud-cmd" : ".hud-build-button", 1);
      await t.tap(zh ? '.hud-cmd-item[data-ui-label="orders.map"]' : '.hud-card[data-kind="2"]', 1);
      t.expect.ok(await t.visible(surface));
      await t.eval(() => S.set(T.ui().chief, { AGE: 99 }));
      await t.until(() => T.ui().choosingChief, { max: 8000, chunk: 50, what: "succession" });
      t.expect.ok(!(await t.visible(surface)) && await t.visible(".hud-chief-prompt"));
      const id = await t.eval(() => T.villagers().find(v => !v.inside && v.age >= 12).id);
      await tapPerson(t, id);
      await t.tap(".hud-chief-confirm", 1);
      t.expect.equal(await t.eval(() => T.ui().chief), id);
      t.expect.ok(!(await t.visible(surface)) && await t.visible(".hud-menu-button"));
    },
  }, {
    name: "notices: death, child, switch candidate, invalidation and bottom confirmation " + lang,
    viewport,
    async run(t) {
      await start(t, zh);
      const chief = await t.eval(() => {
        const id = T.ui().chief;
        S.set(id, { AGE: 99 });
        return id;
      });
      await t.until(() => T.ui().choosingChief, { max: 8000, chunk: 50, what: "succession" });
      const words = await t.page.locator(".notice").allTextContents();
      t.expect.equal(words.filter(s => /去世|has died/.test(s)).length, 1, JSON.stringify(words));
      t.expect.ok(await t.visible(".hud-chief-prompt") && !(await t.visible(".hud-menu-button")));
      t.expect.ok(!(await t.visible(".hud-chief-confirm")) && !(await t.visible(".hud-sheet-close")));
      const crosses = await t.eval(async () => {
        const { sceneIn } = await import("/src/render/MapScene.ts");
        const rt = __prehistoricRuntime, g = rt.game;
        const area = { column:0, row:0, columns:g.mapWidth, rows:g.mapHeight };
        return [false, true].map(touch => sceneIn(rt, area, touch).people.some(p =>
          p.overlay.some(o => o.op === "effect" && o.index === 41)));
      });
      t.expect.deepEqual(crosses, [true, false], "only the legacy view marks the first adult");
      await shot(t, lang + "-prompt");
      const [a, b, child] = await t.eval(() => {
        const adults = T.villagers().filter(v => !v.inside && v.age >= 12);
        const kid = adults[2].id;
        S.set(kid, { AGE: 5 });
        return [adults[0].id, adults[1].id, kid];
      });
      await tapPerson(t, child);
      t.expect.ok(await t.visible(".hud-chief-prompt"));
      t.expect.match(await t.page.locator(".notice-feed").textContent(), /成年|grown-up/);
      await shot(t, lang + "-child");
      await tapPerson(t, a);
      t.expect.ok(await t.visible(".hud-chief-confirm"));
      t.expect.ok(!(await t.visible(".hud-sheet-close")));
      t.expect.doesNotMatch(await t.page.locator(".notice-feed").textContent(), /成年|grown-up/);
      await shot(t, lang + "-candidate");
      // Character removed after a tap but before the next redraw. Even a queued
      // click on the old button cannot appoint them or produce a success notice.
      await t.eval(id => {
        S.set(id, { HP: -1 });
        document.querySelector(".hud-chief-confirm").click();
        S.step(2);
      }, a);
      t.expect.ok(await t.visible(".hud-chief-prompt") && !(await t.visible(".hud-chief-confirm")));
      t.expect.equal(await t.eval(() => T.ui().chief), chief);
      t.expect.doesNotMatch(await t.page.locator(".notice-feed").textContent(), /当上了|chief now/);
      const other = await t.eval(b => T.villagers().find(v => v.age >= 12 && !v.inside && v.id !== b).id, b);
      await tapPerson(t, other);
      await tapPerson(t, b);
      await t.page.locator(".hud-chief-confirm").tap({ timeout: 3000 });
      await t.step(3);
      t.expect.equal(await t.eval(() => T.ui().chief), b);
      t.expect.ok(await t.visible(".hud-menu-button") && !(await t.visible(".hud-chief-confirm")));
      await shot(t, lang + "-appointed");
    },
  }, {
    name: "notices: event pictures, accessible labels, bursts, fading taps and alerts " + lang,
    viewport,
    async run(t) {
      await start(t, zh);
      await t.eval(() => {
        const rt = __prehistoricRuntime;
        const ids = T.villagers().filter(v => v.id !== T.ui().chief).map(v => v.id);
        const hut = T.buildings().find(b => b.kind === 3);
        rt.onMessage(1, 18, 43, ids[0]);
        rt.onMessage(3, 12, 45, ids[1]);
        S.buildingNear(4, hut.x + 5, hut.y + 1);
      });
      const lines = await t.eval(() => [...document.querySelectorAll(".notice")].map(n => ({
        icon: n.querySelector("img").src, text: n.textContent, label: n.getAttribute("aria-label"),
        arrow: !!n.querySelector(".notice-go"), badge: !!n.querySelector(".badge"),
      })));
      t.expect.equal(lines.length, 3);
      t.expect.ok(lines.every(l => l.arrow && l.label && l.label !== l.text), JSON.stringify(lines));
      t.expect.match(lines[0].icon, /pt-child/);
      t.expect.match(lines[1].icon, /notice-skull/);
      t.expect.ok(lines[2].badge && !lines[2].text && lines[2].icon.includes("ub-kitchen"), JSON.stringify(lines));
      await shot(t, lang + "-events");
      await t.page.locator(".notice").last().tap({ timeout: 3000 });
      t.expect.ok(await t.eval(() => {
        const n = document.querySelector(".notice.leaving");
        return n?.inert && getComputedStyle(n).pointerEvents === "none";
      }));
      const burst = await t.eval(() => {
        const rt = __prehistoricRuntime;
        rt.onMessage(6, 12, 34, 0);
        rt.onMessage(6, 32, 45, 0);
        rt.onMessage(9, 0, 0, 2);
        rt.onMessage(9, 0, 0, 4);
        rt.onTribeAttacked(15, 42);
        rt.onTribeAttacked(16, 43);
        return [...document.querySelectorAll(".notice")].map(n => {
          const r = n.getBoundingClientRect();
          return { icon:n.querySelector("img").src, arrow:!!n.querySelector(".notice-go"),
            fits:r.left >= 0 && r.right <= innerWidth && r.height >= 44 && n.scrollWidth <= n.clientWidth };
        });
      });
      t.expect.equal(burst.length, 3);
      t.expect.ok(burst.every(b => b.fits), JSON.stringify(burst));
      t.expect.deepEqual(burst.map(b => b.arrow), [true, false, true]);
      t.expect.match(burst[1].icon, /icon-bones/);
      await shot(t, lang + "-alerts");
    },
  }];
});
