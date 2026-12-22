// The touch HUD: panels, orders, placing, commands, the minimap (docs/gameplay.md §6).

async function start(t, { stock = 0 } = {}) {
  return t.eval((stock) => {
    S.enter(11);
    S.step(3);
    if (stock) S.stock(stock);
    const hut = T.buildings().find((b) => b.kind === 3);
    const store = S.buildingNear(6, hut.x + 1, hut.y + 1);
    const chief = T.ui().chief;
    const id = T.villagers().find((v) => v.age >= 14 && !v.inside && v.id !== chief).id;
    return { hut, store, id };
  }, stock);
}

// A stocked spear and an adult clear of the panel and the map's scrolling edges.
const spearDrag = (t) => t.eval(() => {
  const entry = document.querySelector('.hud-item[data-code="2"]');
  const index = Number(entry.dataset.index);
  __prehistoricRuntime.mainArrays.aShort[0][7] = 3;
  __prehistoricRuntime.mainArrays.s[index] = 3;
  S.step(2);
  const r = entry.getBoundingClientRect();
  const scr = __prehistoricScreen, box = scr.element.getBoundingClientRect();
  const top = document.querySelector(".hud-sheet").getBoundingClientRect().top;
  const k = scr.tileToCss(1, 1).x - scr.tileToCss(0, 0).x;
  for (const v of T.villagers()) {
    if (v.age < 14 || v.inside || v.held === 2) continue;
    const at = scr.tileToCss(v.x, v.y);
    const x = box.left + at.x + k / 2, y = box.top + at.y + k / 3;
    if (y > 80 && y < top - 60 && x > 40 && x < innerWidth - 40) {
      return { icon: { x: r.left + r.width / 2, y: r.top + r.height / 2, index }, v: { id: v.id, x, y } };
    }
  }
  throw new Error("no adult in view for the spear");
});

async function select(t, id) {
  const v = await t.eval((id) => T.villager(id), id);
  await t.tapTile(v.x, v.y);
  t.expect.equal(await t.eval(() => T.ui().selected), id, `villager ${id} selected`);
}

/** A long press at the villager, then a drag: the box select over the camp's people. */
async function boxSelect(t, id) {
  const v = await t.eval((id) => { const v = T.villager(id); S.look(v.x, v.y); S.step(20); window.__prehistoricRuntime.game.cameraBFlag = false; return v; }, id);
  const from = await t.eval(([x, y]) => { const s = window.__prehistoricScreen; const b = s.element.getBoundingClientRect(); const p = s.tileToCss(x - 4, y - 4); return [b.left + p.x, b.top + p.y]; }, [v.x, v.y]);
  const ticking = setInterval(() => t.page.evaluate(() => S.step(1)).catch(() => {}), 100);
  await t.page.mouse.move(from[0], from[1]);
  await t.page.mouse.down();
  await t.page.waitForTimeout(1400);
  for (let i = 1; i <= 10; i += 1) { await t.page.mouse.move(from[0] + i * 18, from[1] + i * 15); await t.page.waitForTimeout(30); }
  await t.page.mouse.up();
  await t.page.waitForTimeout(600);
  clearInterval(ticking);
  await t.step(10);
}

export default [
  {
    name: "pause timing: a second tap before the next tick must not leave the map stuck (BUG-066)",
    async run(t) {
      await start(t);
      const result = await t.eval(() => {
        const button = document.querySelector(".hud-menu-button");
        button.click();
        button.click();
        S.step(8);
        return { mode: __prehistoricRuntime.game.loopMode, frozen: __prehistoricScreen.frozen,
          menu: !document.querySelector(".hud-menu").hidden, build: !document.querySelector(".hud-build-button").hidden };
      });
      t.expect.deepEqual(result, { mode: 1, frozen: false, menu: false, build: true });
    },
  },
  {
    name: "close timing: dismiss a selection, placement, cards and flag immediately",
    async run(t) {
      const { id } = await start(t, { stock: 150 });
      await select(t, id);
      const delays = await t.eval((id) => {
        const rt = __prehistoricRuntime, g = rt.game;
        const get = (selector) => document.querySelector(selector);
        const dismiss = (button, ready) => {
          get(button).click();
          let steps = 0;
          while (!ready() && steps < 12) { S.step(1); steps++; }
          return steps;
        };
        const map = () => g.barMode === 0 && !g.kByte && g.selectionGroup === -1 && !get(".hud-build-button").hidden && get(".hud-sheet").hidden;
        const pixi = __prehistoricPixiMap;
        const person = () => pixi.movers.get(`u${id}`).person;
        const ring = () => person().body.some((op) => op.op === "ellipse");
        const health = () => person().overlay.some((op) => op.op === "rect");
        if (!ring() || !health()) throw new Error("expected a visible selection ring and health bar");
        const stepAt = pixi.stepAt;
        const selection = dismiss(".hud-sheet-close", () => map() && !ring() && !health());
        if (pixi.stepAt !== stepAt) throw new Error("deselecting restarted movement interpolation");
        S.step(5);
        get(".hud-build-button").click();
        get('.hud-card[data-kind="2"]').click();
        const placement = dismiss(".hud-fab", () => __prehistoricScreen.buildCardsOpen && !get(".hud-sheet").hidden && !rt.touchMap.preview);
        S.step(5);
        const cards = dismiss(".hud-sheet-close", map);
        S.step(5);
        get(".hud-cmd").click();
        get('.hud-cmd-item[data-ui-label="orders.formUp"]').click();
        const flag = dismiss(".hud-fab", () => map() && !rt.touchMap.preview && !g.formUpActive);
        return { selection, placement, cards, flag };
      }, id);
      t.expect.deepEqual(delays, { selection: 0, placement: 0, cards: 0, flag: 0 }, JSON.stringify(delays));
      // A second selection can be cancelled before its press highlight becomes a normal ring.
      const v = await t.eval((id) => T.villager(id), id);
      await t.tapTile(v.x, v.y, 0);
      const marks = await t.eval(async (id) => {
        const { UNIT_HP } = await import("/src/core/DenseLayout.ts");
        const pixi = __prehistoricPixiMap;
        if (pixi.preselected.villager !== id) throw new Error("expected the early ring");
        __prehistoricRuntime.denseState[UNIT_HP + id] = 1;
        document.querySelector(".hud-sheet-close").click();
        const person = pixi.movers.get(`u${id}`).person;
        return { early: pixi.preselected.villager, ring: person.body.some((op) => op.op === "ellipse"),
          fill: person.overlay.filter((op) => op.op === "rect")[2]?.width };
      }, id);
      t.expect.ok(!marks.early && !marks.ring && marks.fill >= 1, JSON.stringify(marks));
    },
  },
  {
    name: "pause timing: pause with a selection, freeze the world, resume on the same map",
    async run(t) {
      const { id } = await start(t);
      await select(t, id);
      const info = () => t.eval(() => {
        const g = __prehistoricRuntime.game;
        return { frame: T.ui().frame, camera: [g.cameraColumn, g.cameraRow], bar: g.barMode,
          map: g.loopMode === 1, frozen: __prehistoricScreen.frozen, menu: !document.querySelector(".hud-menu").hidden };
      });
      if (process.env.SHOT) await t.page.addStyleTag({ content: 'pre[aria-label="Legacy runtime debug overlay"] { display: none }' });
      const before = await info();
      const button = t.page.locator(".hud-menu-button");
      await button.tap();
      let open = 0, resume = 0;
      while (!(await info()).menu && open < 12) { await t.step(1); open++; }
      const paused = await info();
      if (process.env.SHOT) await t.page.screenshot({ path: process.env.SHOT + "-paused.png" });
      await t.step(10);
      t.expect.deepEqual(await info(), paused);
      await button.tap();
      while (!(await info()).map && resume < 12) { await t.step(1); resume++; }
      const back = await info();
      if (process.env.SHOT) await t.page.screenshot({ path: process.env.SHOT + "-resumed.png" });
      t.expect.deepEqual([open, resume], [0, 0], JSON.stringify({ open, resume, before, paused, back }));
      t.expect.deepEqual(paused, { ...before, bar: 0, map: false, frozen: true, menu: true });
      t.expect.deepEqual(back, { ...before, bar: 0 });
      await t.step(5);
      t.expect.ok((await info()).frame > before.frame);
    },
  },
  {
    name: "pause timing: pause during placement, dismiss on the shade and reopen immediately",
    async run(t) {
      await start(t, { stock: 150 });
      const button = t.page.locator(".hud-menu-button");
      await t.page.locator(".hud-build-button").tap();
      await t.page.locator('.hud-card[data-kind="2"]').tap();
      t.expect.ok(await t.visible(".hud-ghost"));
      await button.tap();
      t.expect.ok(await t.visible(".hud-menu"));
      t.expect.ok(!(await t.visible(".hud-ghost")));
      await t.page.touchscreen.tap(180, 490);
      t.expect.ok(await t.visible(".hud-build-button"));
      t.expect.ok(await t.eval(() => !__prehistoricRuntime.touchMap.preview && !__prehistoricScreen.frozen && T.ui().barMode === 0));
      await button.tap();
      t.expect.ok(await t.visible(".hud-menu"));
      await t.page.locator('.hud-menu-item[data-ui-label="menu.save"]').tap();
      await t.until(() => [...document.querySelectorAll(".notice")].some((n) => /已保存|Game saved/i.test(n.textContent)),
        { max: 60, chunk: 1, what: "save tapped on the first frame of the menu" });
      t.expect.equal(await t.eval(() => __prehistoricRuntime.game.screen), 10, "menu now offers Load");
      await button.tap();
      await t.step(8);
      t.expect.ok(await t.visible(".hud-build-button"));
    },
  },
  {
    name: "building panel: a tap on the store opens it; the chief's hut has nothing to do",
    async run(t) {
      const s = await start(t);
      const store = await t.eval((id) => T.building(id), s.store);
      await t.tapTile(store.x + 1, store.y + 1);
      t.expect.ok(await t.visible(".hud-sheet .hud-sheet-row"), "the building panel");
      t.expect.ok(await t.visible('.hud-item[data-code="17"]'), "demolish offered");
      await t.tap(".hud-sheet-close");
      await t.tapTile(s.hut.x + 1, s.hut.y + 1);
      t.expect.ok(await t.visible(".hud-item.nothing"), "nothing to do here");
      t.expect.ok(!(await t.visible('.hud-item[data-code="17"]')), "the camp cannot be demolished");
    },
  },
  {
    name: "double tap: two quick taps on a building never press its first item (BUG-019)",
    async run(t) {
      const s = await start(t);
      const hut = await t.eval(([x, y]) => S.buildingNear(2, x + 1, y + 1), [s.hut.x, s.hut.y]);
      const b = await t.eval((id) => T.building(id), hut);
      await t.tapTile(b.x, b.y);
      await t.tapTile(b.x, b.y);
      await t.step(60);
      const after = await t.eval((id) => T.building(id), hut);
      t.expect.ok(after && after.hp > 0, "still standing");
      t.expect.equal(await t.eval(() => T.ui().barMode), 2, "its panel open, no item confirming");
    },
  },
  {
    name: "villager panel: one villager shows the full panel and hides build and commands",
    async run(t) {
      const s = await start(t);
      await select(t, s.id);
      await t.step(20);
      t.expect.ok(await t.visible(".hud-villager"), "the villager panel");
      const cells = await t.eval(() => ({ cells: document.querySelectorAll(".hud-villager .hud-cell, .hud-villager .hud-stat").length, skills: document.querySelectorAll(".hud-col.skills .hud-cell").length }));
      t.expect.ok(cells.cells >= 10, `all the cells (${cells.cells})`);
      t.expect.ok(cells.skills >= 1, "skills shown");
      t.expect.ok(!(await t.visible(".hud-build-button")), "no build button");
      t.expect.ok(!(await t.visible(".hud-cmd")), "no command button");
    },
  },
  {
    name: "several villagers: a box select shows the row; a portrait shows one, back returns, the group stays",
    async run(t) {
      const s = await start(t);
      await boxSelect(t, s.id);
      t.expect.ok(await t.visible(".hud-group"), "the row of portraits");
      const group = await t.eval(() => T.ui().group);
      t.expect.ok(group >= 0, "a group selected");
      await t.page.locator(".hud-member").first().tap();
      t.expect.ok(await t.visible(".hud-villager"), "one villager's panel");
      t.expect.equal(await t.eval(() => document.querySelector(".hud-sheet-close").dataset.icon), "back", "the corner is back");
      t.expect.equal(await t.eval(() => T.ui().group), group, "still the whole group");
      await t.page.locator(".hud-sheet-close").tap();
      t.expect.ok(await t.visible(".hud-group"), "back to the row");
      t.expect.equal(await t.eval(() => T.ui().group), group, "back kept the same group");
      await t.page.locator(".hud-sheet-close").tap();
      t.expect.deepEqual(await t.eval(() => [T.ui().barMode, T.ui().group, __prehistoricRuntime.mainArrays.aByte[4].some(Boolean)]),
        [0, -1, false], "deselect and clear the temporary group within the tap");
    },
  },
  {
    name: "one tap order: with a villager selected a tap on the ground sends them there",
    async run(t) {
      const s = await start(t);
      await select(t, s.id);
      const v = await t.eval((id) => T.villager(id), s.id);
      const spot = await t.eval(([x, y]) => { for (let d = 3; d < 10; d += 1) if (T.cell(x + d, y) === 0) return [x + d, y]; return null; }, [v.x, v.y]);
      await t.tapTile(spot[0], spot[1]);
      const after = await t.eval((id) => T.villager(id), s.id);
      t.expect.deepEqual([after.targetX, after.targetY], spot, "target set");
      t.expect.equal(await t.eval(() => T.ui().selected), s.id, "still selected");
    },
  },
  {
    name: "original HUD: the command bar scan never runs on the map -- build list, building panel, command bar (BUG-021)",
    async run(t) {
      const s = await start(t);
      // f.a(byte,int,int), the scan's drawing of each HUD slot: counted while on the map.
      await t.eval(() => {
        const rt = window.__prehistoricRuntime;
        const draw = rt.drawFrameCommandPrimitive.bind(rt);
        window.__scans = 0;
        rt.drawFrameCommandPrimitive = (...args) => { if (rt.game.loopMode === 1) window.__scans += 1; return draw(...args); };
      });
      await t.tap(".hud-build-button", 8);
      t.expect.ok(await t.visible(".hud-sheet-list"), "the build list");
      await t.tap(".hud-sheet-close", 8);
      const store = await t.eval((id) => T.building(id), s.store);
      await t.tapTile(store.x + 1, store.y + 1);
      t.expect.ok(await t.visible(".hud-sheet-row"), "the building panel");
      await t.tap(".hud-sheet-close", 8);
      await t.eval(() => { S.key("SOFT_LEFT"); S.step(4); });
      t.expect.ok(await t.visible('.hud-item[data-code="11"]'), "the command bar in the sheet");
      t.expect.equal(await t.eval(() => window.__scans), 0, "scans on the map");
    },
  },
  {
    name: "building panel: the upgrade's price, the armoury's weapons with their price only (BUG-058)",
    async run(t) {
      const s = await start(t, { stock: 300 });
      const armoury = await t.eval(([x, y]) => T.building(S.buildingNear(0, x - 3, y + 3)), [s.hut.x, s.hut.y]);
      await t.tapTile(armoury.x + 1, armoury.y + 1);
      const costs = await t.eval(() => {
        const rt = window.__prehistoricRuntime;
        const t138 = (row, column) => rt.packedBytes[rt.packedOffsets[138] + row * 26 + column];
        const shown = (code) => [...document.querySelectorAll(`.hud-item[data-code="${code}"] .cost .line`)].map((line) => [...line.querySelectorAll("img")].map((i) => i.src.split("/").pop().replace(".webp", "").replace("digit-", "")).join(" "));
        return { upgrade: shown(16), club: shown(0), want: { upgrade: [t138(10, 0), t138(11, 0)] } };
      });
      const n = (v) => String(v).split("").join(" ");
      t.expect.deepEqual(costs.upgrade, [`icon-wood ${n(costs.want.upgrade[0])} icon-stone ${n(costs.want.upgrade[1])}`], "the upgrade's price (the armoury's)");
      t.expect.ok(costs.club.length === 1 && costs.club[0].includes("icon-wood"), `the club's price, no skill (${costs.club.join(" | ")})`);
    },
  },
  {
    name: "portraits in the sheet (the VILLAGERS row, as a building's): a tap opens their panel, the tick selects them",
    async run(t) {
      const s = await start(t);
      await t.eval(() => { S.key("SOFT_LEFT"); S.step(4); });
      await t.tap('.hud-item[data-code="13"]', 30);
      await t.tap(`.hud-item[data-code="-${s.id}"]`, 4);
      t.expect.ok(await t.visible(".hud-villager"), "their panel");
      t.expect.ok(!(await t.visible(".hud-sheet-row")), "instead of the row");
      await t.tap(".hud-sheet-close", 2);
      t.expect.ok(await t.visible(".hud-sheet-row"), "back to the row");
      await t.tap(`.hud-item[data-code="-${s.id}"]`, 4);
      await t.tap(".hud-sheet-tick");
      await t.until((id) => T.ui().selected === id, { arg: s.id, max: 400, what: "selected" });
    },
  },
  {
    name: "click rules: a double tap runs, taps on a building stay orders, a building's panel ignores villagers (BUG-056)",
    async run(t) {
      const s = await start(t, { stock: 300 });
      const kitchen = await t.eval(([x, y]) => T.building(S.buildingNear(4, x + 6, y + 1)), [s.hut.x, s.hut.y]);
      await select(t, s.id);
      const v = await t.eval((id) => T.villager(id), s.id);
      const spot = await t.eval(([x, y]) => { for (let d = 3; d < 12; d += 1) if (T.cell(x + d, y + 2) === 0) return [x + d, y + 2]; return null; }, [v.x, v.y]);
      // Taps at once, as a finger does them: no frames for the view to move between them.
      const quick = (x, y) => t.eval(([x, y]) => {
        const screen = window.__prehistoricScreen;
        const box = screen.element.getBoundingClientRect();
        const p = screen.tileToCss(x, y);
        const k = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x;
        const fire = (type) => screen.element.dispatchEvent(new PointerEvent(type, { clientX: box.left + p.x + k / 2, clientY: box.top + p.y + k / 3, pointerId: 7, button: 0, bubbles: true, isPrimary: true }));
        fire("pointerdown");
        fire("pointerup");
      }, [x, y]);
      const now = () => t.eval((id) => ({ bar: __prehistoricRuntime.game.barMode, selected: T.ui().selected, run: __prehistoricRuntime.denseState[7777 + id], type: __prehistoricRuntime.denseState[2828 + id] }), s.id);
      // Two taps a tile apart on the ground: walk, then run -- still selected.
      await quick(spot[0], spot[1]);
      await t.step(1);
      await quick(spot[0] + 1, spot[1]);
      await t.step(10);
      let n = await now();
      t.expect.ok(n.bar === 1 && n.selected === s.id && n.run === 3, `a double tap on the ground runs (${JSON.stringify(n)})`);
      await t.step(60);
      await t.page.waitForTimeout(400);
      // Three quick taps on a kitchen with no cook: the order to cook, running, the kitchen not selected.
      for (let i = 0; i < 3; i += 1) { await quick(kitchen.x + 1, kitchen.y + 1); await t.step(1); }
      await t.step(10);
      n = await now();
      t.expect.ok(n.bar === 1 && n.selected === s.id && n.run === 3, `three taps on the kitchen: running to it, still selected (${JSON.stringify(n)})`);
      // A building's panel open, a tap on a villager does nothing: X first.
      await t.tap(".hud-sheet-close", 5);
      const store = await t.eval((id) => T.building(id), s.store);
      await t.tapTile(store.x + 1, store.y + 1);
      t.expect.ok(await t.visible(".hud-sheet .hud-sheet-row"), "the store's panel");
      const other = await t.eval((id) => T.villagers().find((v) => v.id !== id && v.age >= 12 && !v.inside), s.id);
      await t.tapTile(other.x, other.y);
      t.expect.ok(await t.visible(".hud-sheet .hud-sheet-row") && !(await t.visible(".hud-villager")) && (await t.eval(() => T.ui().selected)) !== other.id, "still the store's panel");
    },
  },
  {
    name: "a single tap walks: just selected, walking, arrived, a group; call to arms runs (BUG-071)",
    async run(t) {
      const s = await start(t);
      const running = (ids) => t.eval((ids) => ids.filter((id) => __prehistoricRuntime.denseState[7777 + id] > 0), ids);
      // Never the tile they already head for: that one is a run (kept from the original, docs/gameplay.md 7.1).
      const free = (id) => t.eval((id) => {
        const v = T.villager(id), g = __prehistoricRuntime.game;
        // T.cell also returns 0 outside the map. Touch orders would clamp that to a different tile.
        const rows = g.mapHeight - 2 - (g.selectionBa >> 5);
        for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) for (let d = 3; d < 12; d++) {
          const x = v.x + dx * d, y = v.y + dy * d;
          if (x < 0 || y < 0 || x >= g.mapWidth || y >= rows) continue;
          if (T.cell(x, y) === 0 && (x !== v.targetX || y !== v.targetY)) return [x, y];
        }
        throw new Error(`no free tile near ${v.x},${v.y}`);
      }, id);
      // Each past the 0.35 s of a double tap, which frames in a test run through much faster than that.
      const tapGround = async (id) => { const p = await free(id); await t.page.waitForTimeout(400); await t.tapTile(p[0], p[1]); await t.step(5); };
      await boxSelect(t, s.id);
      const group = await t.eval(() => Array.from(__prehistoricRuntime.mainArrays.aByte[T.ui().group]).filter((id) => id > 0));
      t.expect.ok(group.length > 1, "a group selected");
      await tapGround(s.id);
      t.expect.deepEqual(await running(group), [], "a group: everyone walks");
      await t.step(150);
      await t.tap(".hud-sheet-close", 5);
      await select(t, s.id);
      await tapGround(s.id);
      t.expect.deepEqual(await running([s.id]), [], "just selected: walks");
      await tapGround(s.id);
      t.expect.deepEqual(await running([s.id]), [], "while walking: walks");
      await t.step(150);
      await tapGround(s.id);
      t.expect.deepEqual(await running([s.id]), [], "after arriving: walks");
      await t.step(150);
      // The original's rule, not a bug: with the horn's call to arms on, everyone runs.
      await t.eval(() => { __prehistoricRuntime.game.callToArmsActive = true; });
      // The villager may have arrived and stopped by step 15. Observe the actual run
      // toward the tapped tile during the same 15 steps, starting after the order.
      const [x, y] = await free(s.id);
      await t.page.waitForTimeout(400);
      await t.tapTile(x, y, 0);
      const runFrames = await t.eval(([id, x, y]) => {
        const frames = [];
        for (let i = 1; i <= 15; i++) {
          S.step(1);
          const v = T.villager(id);
          if (v.targetX === x && v.targetY === y && __prehistoricRuntime.denseState[7777 + id] > 0) frames.push(i);
        }
        return frames;
      }, [s.id, x, y]);
      t.expect.ok(runFrames.length > 0, `call to arms: villager ${s.id} runs toward ${x},${y}`);
    },
  },
  {
    name: "tap marker: a double tap on the ground by someone cutting wood shows only the closing arrows, each frame at its own size (BUG-083)",
    async run(t) {
      const s = await start(t);
      const v = await t.eval((id) => T.villager(id), s.id);
      await t.tapTile(v.x, v.y);
      await t.step(3);
      const tree = await t.eval(([x, y]) => T.nearest(x, y, [-124]), [v.x, v.y]);
      await t.eval(([x, y]) => { S.look(x, y); S.step(20); __prehistoricRuntime.game.cameraBFlag = false; }, tree);
      await t.tapTile(tree[0], tree[1]);
      await t.step(5);
      await t.step(30); // the tree's FIRE and its double-press window are over
      await t.page.waitForTimeout(900);
      const spot = await t.eval(([x, y]) => { for (const [dx, dy] of [[2, 2], [-2, 2], [2, -2], [-2, -2], [3, 0], [-3, 0], [0, 3]]) if ([0, -1, 1].every((d) => T.cell(x + dx, y + dy + d) === 0)) return [x + dx, y + dy]; return null; }, tree);
      t.expect.ok(spot, "open ground near the tree");
      await t.eval(() => {
        const a = document.querySelector(".hud-action-icon");
        const t0 = performance.now();
        window.__seen = [];
        const look = () => { window.__seen.push({ src: a.hidden ? "" : a.src.split("/").pop(), width: parseFloat(a.style.width) }); if (performance.now() - t0 < 900) requestAnimationFrame(look); };
        requestAnimationFrame(look);
        window.__ticking = setInterval(() => S.step(1), 120);
      });
      const tap = () => t.eval(([x, y]) => { const scr = __prehistoricScreen; const b = scr.element.getBoundingClientRect(); const p = scr.tileToCss(x, y); const k = scr.tileToCss(1, 1).x - scr.tileToCss(0, 0).x; for (const type of ["pointerdown", "pointerup"]) scr.element.dispatchEvent(new PointerEvent(type, { clientX: b.left + p.x + k / 2, clientY: b.top + p.y + k / 2, pointerId: 7, button: 0, bubbles: true, isPrimary: true })); }, spot);
      await tap();
      await t.page.waitForTimeout(150);
      await tap();
      await t.page.waitForTimeout(800);
      const seen = await t.eval(() => { clearInterval(window.__ticking); return window.__seen; });
      const shown = seen.filter((f) => f.src);
      t.expect.ok(shown.length > 0 && shown.some((f) => f.src.startsWith("35-")), `the arrows show (${shown.length} frames)`);
      // Their job's wood stays on the tree until the arrows take over; from then on, only arrows.
      const arrows = shown.slice(shown.findIndex((f) => f.src.startsWith("35-")));
      t.expect.deepEqual([...new Set(arrows.map((f) => f.src.split("-")[0]))], ["35"], "nothing but the arrows");
      for (const [frame, width] of [[0, 104], [4, 32]]) {
        const widths = arrows.filter((f) => f.src === `35-${frame}.webp`).map((f) => f.width);
        const one = arrows.find((f) => f.src === "35-0.webp")?.width;
        if (widths.length && one) t.expect.ok(Math.abs(widths[0] / one - width / 104) < 0.02, `frame ${frame} is ${width}/104 of the first (${widths[0]} / ${one})`);
      }
    },
  },
  {
    name: "portraits: a hat over the face by gender, for men and women; none for the others (BUG-081)",
    async run(t) {
      const s = await start(t);
      // Dense 2222 follows the job each step (t41[6464]): a job whose t41 is that hat.
      for (const [gender, wears, face, hat] of [[0, 12, "pt-man", "hat-builder"], [1, 12, "pt-woman", "hat-builder"], [0, 9, "pt-man", "hat-cook"], [1, 9, "pt-woman", "hat-cook"], [1, 2, "pt-woman", ""]]) {
        await t.eval(([id, gender, wears]) => { const rt = __prehistoricRuntime, e = rt.denseState; e[1515 + id] = gender; for (let job = 0; job < 128; job += 1) if (rt.packedBytes[rt.packedOffsets[41] + job] === wears) { e[6464 + id] = job; break; } e[2222 + id] = wears; }, [s.id, gender, wears]);
        await select(t, s.id);
        await t.step(3);
        const shown = await t.eval(() => { const i = document.querySelector(".hud-villager .face"); return { src: i.src.split("/").pop(), under: i.style.backgroundImage }; });
        if (hat) {
          t.expect.equal(shown.src, `${hat}.webp`, `the hat (${face})`);
          t.expect.ok(shown.under.includes(`${face}.webp`), `over the face (${JSON.stringify(shown)})`);
        } else t.expect.deepEqual(shown, { src: `${face}.webp`, under: "" }, "no hat");
        await t.tap(".hud-sheet-close", 5);
      }
    },
  },
  {
    name: "a finger on someone or a building shows the ring at once, before the game's step; one ring after; gone if nothing is selected; an order shows none (BUG-085)",
    async run(t) {
      // Wait for the renderer before stepping. A missing mover while Pixi loads is not a selection failure.
      await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
      const s = await start(t, { stock: 300 });
      const finger = (x, y, ...types) => t.eval(async ([x, y, types]) => {
        const scr = __prehistoricScreen, b = scr.element.getBoundingClientRect(), p = scr.tileToCss(x, y), k = scr.tileToCss(1, 1).x - scr.tileToCss(0, 0).x;
        for (const type of types) scr.element.dispatchEvent(new PointerEvent(type, { clientX: b.left + p.x + k / 2 + (type === "pointermove" ? 60 : 0), clientY: b.top + p.y + k / 3, pointerId: 7, button: 0, bubbles: true, isPrimary: true }));
        await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go))); // two display frames, no game step
      }, [x, y, types]);
      const state = () => t.eval((id) => { const m = __prehistoricPixiMap, g = __prehistoricRuntime.game, mover = m.movers.get(`u${id}`); return { v: m.preselected.villager, b: m.preselected.building, bar: g.barMode, selected: g.selectedId, rings: mover?.person.body.filter((o) => o.op === "ellipse").length, waiting: !!mover?.person.ring }; }, s.id);
      const look = (x, y) => t.eval(([x, y]) => { S.look(x, y); S.step(20); __prehistoricRuntime.game.cameraBFlag = false; }, [x, y]);
      const near = (id) => t.eval((id) => T.villager(id), id);
      // A villager: the ring within two frames, the game not there yet; then the real one, once.
      let v = await near(s.id);
      await look(v.x, v.y);
      v = await near(s.id);
      const before = await t.eval((id) => __prehistoricPixiMap.movers.get(`u${id}`).picture.texture.uid, s.id);
      await finger(v.x, v.y, "pointerdown");
      let n = await state();
      t.expect.ok(n.v === s.id && n.bar === 0, `the ring before the step (${JSON.stringify(n)})`);
      t.expect.ok(await t.eval(([id, a]) => __prehistoricPixiMap.movers.get(`u${id}`).picture.texture.uid !== a, [s.id, before]), "their picture has it");
      await finger(v.x, v.y, "pointerup");
      t.expect.ok(await t.visible(".hud-villager"), "the panel opens on release without a game step");
      await t.step(8);
      n = await state();
      t.expect.ok(n.bar === 1 && n.selected === s.id && n.rings === 1 && !n.waiting && n.v === 0, `one real ring, the early one gone (${JSON.stringify(n)})`);
      // Selected, a tap on the store or the ground is an order: no ring anywhere.
      const store = await t.eval((id) => T.building(id), s.store);
      await finger(store.x + 1, store.y + 1, "pointerdown", "pointercancel");
      n = await state();
      t.expect.ok(n.v === 0 && n.b === 0, `the store while someone is selected (${JSON.stringify(n)})`);
      await t.step(4);
      await t.tap(".hud-sheet-close", 5);
      await t.step(10);
      // A building: its corners at once, the panel on release, the early mark then gone.
      await look(store.x + 1, store.y + 1);
      await finger(store.x + 1, store.y + 1, "pointerdown");
      n = await state();
      t.expect.ok(n.b === s.store && n.bar === 0, `the corners before the step (${JSON.stringify(n)})`);
      await finger(store.x + 1, store.y + 1, "pointerup");
      t.expect.ok(await t.visible(".hud-sheet .hud-sheet-row"), "building panel on release");
      await t.step(8);
      n = await state();
      t.expect.ok(n.bar === 2 && n.b === 0, `the store's own corners (${JSON.stringify(n)})`);
      // Its panel open: a tap on a villager selects nothing.
      v = await near(s.id);
      await finger(v.x, v.y, "pointerdown", "pointercancel");
      n = await state();
      t.expect.ok(n.v === 0 && n.b === 0, `a villager under the store's panel (${JSON.stringify(n)})`);
      await t.step(4);
      await t.tap(".hud-sheet-close", 5);
      await t.step(10);
      // A drag is no tap; nor a press let go by the system.
      v = await near(s.id);
      await look(v.x, v.y);
      v = await near(s.id);
      await finger(v.x, v.y, "pointerdown", "pointermove");
      n = await state();
      t.expect.ok(n.v === 0, `dragged off (${JSON.stringify(n)})`);
      await finger(v.x, v.y, "pointercancel");
      await t.step(30);
      await t.page.waitForTimeout(400);
      v = await near(s.id);
      await look(v.x, v.y);
      v = await near(s.id);
      await finger(v.x, v.y, "pointerdown");
      t.expect.equal((await state()).v, s.id, "pressed");
      await finger(v.x, v.y, "pointercancel");
      await t.step(3);
      n = await state();
      t.expect.ok(n.v === 0 && n.bar === 0, `cancelled: nothing (${JSON.stringify(n)})`);
      // The target left before the finger lifted. No selection is committed.
      v = await near(s.id);
      await finger(v.x, v.y, "pointerdown");
      t.expect.equal((await state()).v, s.id, "pressed");
      await t.eval(([x, y]) => { __prehistoricRuntime.gridC[y][x] = 0; }, [v.x, v.y]);
      await finger(v.x, v.y, "pointerup");
      await t.step(15);
      n = await state();
      t.expect.ok(n.v === 0 && n.selected !== s.id, `not selected, no ring (${JSON.stringify(n)})`);
    },
  },
  {
    name: "store: a cook's panel up from the kitchen, a tap on the store and a weapon: out and straight to it, no aiming; with nobody chosen the aiming stays (BUG-080)",
    async run(t) {
      const s = await start(t, { stock: 300 });
      const k = await t.eval(([id, x, y]) => { const k = S.buildingNear(4, x + 6, y + 1); const b = T.building(k); S.order(id, b.x + 1, b.y + 1); __prehistoricRuntime.mainArrays.aShort[0][6] = 3; return b; }, [s.id, s.hut.x, s.hut.y]);
      await t.until((id) => T.villager(id).inside, { arg: s.id, max: 2000, chunk: 5, what: "the cook inside" });
      const store = await t.eval((id) => T.building(id), s.store);
      const bar = () => t.eval(() => __prehistoricRuntime.game.barMode);
      await t.tapTile(k.x + 1, k.y + 1);
      await t.tap(`.hud-item[data-code="-${s.id}"]`, 4);
      t.expect.ok(await t.visible(".hud-villager"), "the cook's panel");
      await t.tapTile(store.x + 1, store.y + 1);
      await t.until(() => __prehistoricRuntime.game.barMode === 2 && !!document.querySelector('.hud-item[data-code="1"]'), { max: 200, what: "the store's weapons" });
      await t.tap('.hud-item[data-code="1"]', 1);
      for (let i = 0; i < 12; i += 1) {
        await t.step(1);
        t.expect.ok((await bar()) !== 3 && !(await t.visible(".hud-prompt")), `no aiming, no prompt (frame ${i})`);
      }
      await t.until((id) => T.villager(id).held === 1, { arg: s.id, max: 2500, what: "the stone in hand" });
      // Nobody chosen: the store's weapon still asks for a villager, with its tick.
      await t.step(5);
      await t.eval(() => { for (let i = 0; i < 3; i += 1) S.key("SOFT_RIGHT"); S.step(3); });
      await t.tapTile(store.x + 1, store.y + 1);
      await t.tap('.hud-item[data-code="1"]', 10);
      t.expect.equal(await bar(), 3, "aiming");
      t.expect.equal(await t.eval(() => __prehistoricRuntime.touchMap.preview), null, "no draggable tile while choosing a person");
      t.expect.ok(await t.visible(".hud-prompt"), "the prompt");
    },
  },
  {
    name: "store: a weapon tap opens aiming immediately, cancelling leaves the stock intact",
    async run(t) {
      const s = await start(t, { stock: 100 });
      const b = await t.eval((id) => T.building(id), s.store);
      await t.tapTile(b.x + 1, b.y + 1);
      const stock = () => t.eval(() => __prehistoricRuntime.mainArrays.aShort[0][7]);
      const before = await stock();
      await t.page.locator('.hud-item[data-code="2"]').tap();
      t.expect.ok(await t.visible(".hud-prompt"), "immediately aiming");
      if (process.env.SHOT) await t.page.locator(".hud-prompt:visible").screenshot({ path: `${process.env.SHOT}-aim.png` });
      t.expect.equal(await t.eval(() => __prehistoricRuntime.game.cSInt), -3, "spear");
      await t.page.locator(".hud-actions .cancel:visible").tap();
      t.expect.ok(await t.visible('.hud-item[data-code="2"]'), "back at the store");
      await t.step(10);
      t.expect.equal(await stock(), before, "cancelled before choosing a target");
    },
  },
  {
    name: "store: a touch drag released before the next animation frame still gives the spear (BUG-086)",
    async run(t) {
      const s = await start(t, { stock: 300 });
      const store = await t.eval((id) => T.building(id), s.store);
      await t.tapTile(store.x + 1, store.y + 1);
      const drag = await spearDrag(t);
      await t.eval(async ({ icon, v }) => {
        const entry = document.querySelector('.hud-item[data-code="2"]');
        const fire = (type, x, y) => entry.dispatchEvent(new PointerEvent(type, {
          pointerId: 7, pointerType: "touch", bubbles: true, isPrimary: true, clientX: x, clientY: y,
        }));
        const startDrag = () => {
          fire("pointerdown", icon.x, icon.y);
          fire("pointermove", icon.x, icon.y - 30);
          fire("pointermove", v.x, v.y);
        };
        // Leave the marked adult and lift back over the panel before another frame.
        startDrag();
        await new Promise(requestAnimationFrame);
        const ring = document.querySelector(".hud-drag-ring");
        if (ring.hidden) throw new Error("missing drag ring");
        fire("pointermove", icon.x, icon.y);
        fire("pointerup", icon.x, icon.y);
        if (!ring.hidden || __prehistoricRuntime.game.barMode !== 2) throw new Error("drag did not end");
        for (let i = 0; i < 15; i++) {
          S.step(1);
          if (T.ui().barMode !== 2) throw new Error("stale spear order");
        }
        // Now lift on the adult without giving the ring a frame to appear.
        startDrag();
        fire("pointerup", v.x, v.y);
      }, drag);
      await t.until((id) => T.villager(id).held === 2, { arg: drag.v.id, max: 2500, what: "holding the spear after a quick drop" });
      t.expect.ok(await t.visible(".hud-sheet"), "the store stays open");
    },
  },
  {
    name: "store: a weapon dragged onto a villager is theirs to fetch, the panel stays; a drop on the ground cancels; none left, no drag",
    async run(t) {
      const s = await start(t, { stock: 300 });
      const store = await t.eval((id) => T.building(id), s.store);
      await t.tapTile(store.x + 1, store.y + 1);
      t.expect.ok(await t.visible('.hud-item[data-code="2"]'), "the store's spear");
      const { icon, v } = await spearDrag(t);
      const count = (index) => t.eval((index) => __prehistoricRuntime.mainArrays.s[index], index);
      const before = await count(icon.index);
      t.expect.ok(before > 0, "spears in the store");
      const m = t.page.mouse;
      await m.move(icon.x, icon.y);
      await m.down();
      await m.move(icon.x, icon.y - 30, { steps: 3 });
      await m.move(v.x, v.y, { steps: 5 });
      await t.page.locator(".hud-drag-ring").waitFor({ state: "visible", timeout: 2000 });
      await m.up();
      for (let i = 0; i < 12; i += 1) {
        await t.step(1);
        t.expect.ok(await t.visible(".hud-sheet") && !(await t.visible(".hud-prompt")), `the panel stays, no prompt (frame ${i})`);
      }
      await t.step(5);
      t.expect.ok(await t.visible('.hud-item[data-code="2"]'), "the store's panel again");
      t.expect.equal(await t.eval(() => T.ui().barMode), 2, "the bar open");
      await t.until((id) => T.villager(id).held === 2, { arg: v.id, max: 2500, what: "holding the spear" });
      t.expect.ok((await count(icon.index)) < before, "one spear fewer");
      // On open ground: nothing happens, the panel stays.
      const left = await count(icon.index);
      await m.move(icon.x, icon.y);
      await m.down();
      await m.move(icon.x, icon.y - 40, { steps: 3 });
      await m.up();
      await t.step(15);
      t.expect.equal(await count(icon.index), left, "dropped short: no order");
      t.expect.ok(await t.visible('.hud-item[data-code="2"]') && (await t.eval(() => T.ui().barMode)) === 2, "dropped short: the panel");
      // At the screen's edge the view follows.
      const view = () => t.eval(() => __prehistoricScreen.viewTransform().y);
      const top = await view();
      await m.move(icon.x, icon.y);
      await m.down();
      await m.move(icon.x, icon.y - 40, { steps: 3 });
      await m.move(icon.x, 5, { steps: 4 });
      await t.page.waitForFunction((y) => __prehistoricScreen.viewTransform().y < y, top, { timeout: 2000 });
      const bottom = await t.eval(() => document.querySelector(".hud-sheet").getBoundingClientRect().top);
      await m.move(icon.x, bottom - 5, { steps: 2 });
      await t.page.waitForFunction((y) => __prehistoricScreen.viewTransform().y > y, await view(), { timeout: 2000 });
      await m.move(icon.x, icon.y);
      await m.up();
      await t.step(5);
      // None left: no drag.
      await t.eval((index) => { __prehistoricRuntime.mainArrays.aShort[0][7] = 0; __prehistoricRuntime.mainArrays.s[index] = 0; S.step(1); __prehistoricRuntime.mainArrays.s[index] = 0; }, icon.index);
      await m.move(icon.x, icon.y);
      await m.down();
      await m.move(icon.x, icon.y - 60, { steps: 3 });
      await t.page.waitForTimeout(40);
      t.expect.ok(await t.eval(() => document.querySelector(".hud-drag-ring").hidden && [...document.querySelectorAll(".hud-pick-marker")].every((e) => e.hidden)), "no icon follows");
      await m.up();
    },
  },
  {
    name: "real touch: the build list swipes (one page in the first mission), the store's row swipes, a weapon still drags up (BUG-076, BUG-015)",
    async run(t) {
      const cdp = await t.page.context().newCDPSession(t.page);
      const point = (x, y) => [{ x, y }];
      const touchFrom = async (x, y) => cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(x, y) });
      const touchTo = async (x0, y0, x1, y1) => {
        for (let i = 1; i <= 10; i += 1) {
          await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10) });
          await t.page.waitForTimeout(16);
        }
      };
      const lift = async () => { await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await t.page.waitForTimeout(400); };
      const list = (selector) => t.eval((selector) => { const l = document.querySelector(selector); const r = l.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, width: r.width, left: l.scrollLeft, over: l.scrollWidth > l.clientWidth, cards: l.children.length, dots: document.querySelector(".hud-sheet-dots").children.length }; }, selector);
      const swipe = async (selector) => { const l = await list(selector); await touchFrom(l.x + l.width - 30, l.y); await touchTo(l.x + l.width - 30, l.y, l.x + 30, l.y); await lift(); return list(selector); };
      // The first mission: three cards, one page, nothing to swipe to.
      await t.eval(() => { S.enter(0); S.step(3); S.stock(300); });
      await t.step(30);
      await t.tap(".hud-build-button", 10);
      const first = await list(".hud-sheet-list");
      t.expect.ok(!first.over && first.dots === 1, `the first mission fits one page (${first.cards} cards, ${first.dots} dots)`);
      await t.tap(".hud-sheet-close", 5);
      // Later: more pages, a swipe on a card turns them.
      await t.eval(() => { S.enter(2); S.step(3); S.stock(300); });
      await t.step(30);
      await t.tap(".hud-build-button", 10);
      const later = await list(".hud-sheet-list");
      t.expect.ok(later.over && later.dots > 1, `several pages (${later.cards} cards, ${later.dots} dots)`);
      t.expect.ok((await swipe(".hud-sheet-list")).left > later.left, "a swipe on a card turns the page");
      await t.tap(".hud-sheet-close", 5);
      // The store: a weapon's row swipes when it does not fit, and a finger going up drags the weapon.
      const s = await start(t, { stock: 300 });
      await t.tap(".hud-sheet-close", 5).catch(() => {});
      const store = await t.eval((id) => T.building(id), s.store);
      await t.tapTile(store.x + 1, store.y + 1);
      await t.eval(() => { const row = document.querySelector('.hud-item[data-code="2"]').parentElement; row.style.width = "120px"; });
      const row = await t.eval(() => { const l = document.querySelector('.hud-item[data-code="2"]').parentElement; const r = l.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, width: r.width, over: l.scrollWidth > l.clientWidth, left: l.scrollLeft, ov: getComputedStyle(l).overflowX }; });
      if (row.over && row.ov !== "visible") {
        await touchFrom(row.x + row.width - 10, row.y);
        await touchTo(row.x + row.width - 10, row.y, row.x + 10, row.y);
        await lift();
        t.expect.ok(await t.eval((left) => document.querySelector('.hud-item[data-code="2"]').parentElement.scrollLeft > left, row.left), "the store's row swipes");
      }
      await t.eval(() => { document.querySelector('.hud-item[data-code="2"]').parentElement.style.width = ""; document.querySelector('.hud-item[data-code="2"]').parentElement.scrollLeft = 0; });
      const { icon, v } = await spearDrag(t);
      // Linger at the map's bottom edge on the way out of the store. Scrolling
      // here would move the villager out from under the approaching finger.
      const top = await t.eval(() => document.querySelector(".hud-sheet").getBoundingClientRect().top);
      const before = await t.eval(() => __prehistoricScreen.viewTransform().y);
      await touchFrom(icon.x, icon.y);
      await touchTo(icon.x, icon.y, icon.x, top - 8);
      await t.eval(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      t.expect.equal(await t.eval(() => __prehistoricScreen.viewTransform().y), before, "leaving the store does not scroll down");
      await touchTo(icon.x, top - 8, v.x, v.y);
      await t.page.locator(".hud-drag-ring").waitFor({ state: "visible", timeout: 2000 });
      await lift();
      await t.until((id) => T.villager(id).held === 2, { arg: v.id, max: 2500, what: "holding the spear" });
    },
  },
  {
    name: "build button: the list is up at the next frame, the same as the original's keys open it (BUG-043)",
    async run(t) {
      await start(t);
      const state = () => t.eval(() => {
        const rt = window.__prehistoricRuntime, g = rt.game;
        return { w: g.barMode, ar: g.frameLayoutAR, r: Array.from(rt.mainArrays.r.slice(0, g.frameLayoutAR)), flags: Array.from(g.selectionFlags), p: g.pendingP };
      });
      // The original's way: left soft key, cursor on "build", FIRE.
      const byKeys = await t.eval(() => {
        const rt = window.__prehistoricRuntime, g = rt.game;
        S.key("SOFT_LEFT");
        const slot = Array.from(rt.mainArrays.r.slice(0, 8)).indexOf(10);
        for (let i = 0; i < slot; i += 1) S.key("RIGHT");
        S.key("FIRE");
        S.step(3);
        return { w: g.barMode, ar: g.frameLayoutAR, r: Array.from(rt.mainArrays.r.slice(0, g.frameLayoutAR)), flags: Array.from(g.selectionFlags), p: g.pendingP };
      });
      await t.tap(".hud-sheet-close", 20);
      t.expect.equal(await t.eval(() => T.ui().barMode), 0, "closed");
      await t.tap(".hud-build-button", 1);
      t.expect.ok(await t.visible(".hud-card"), "the list after one frame");
      t.expect.deepEqual(await state(), byKeys, "the same state as by keys");
      // And it works: a hut's card starts placing.
      await t.tap('.hud-card[data-kind="2"]', 30);
      t.expect.equal(await t.eval(() => T.ui().barMode), 3, "placing");
    },
  },
  {
    name: "action icon: a rock's picture loading late, no wood icon meanwhile (BUG-041)",
    async run(t) {
      // Held back until checked: the preload asks for every picture at once, this one too.
      let release;
      const held = new Promise((done) => { release = done; });
      await t.page.route("**/hd/effects/45-0.webp", async (route) => { await held; await route.continue(); });
      const s = await start(t);
      await select(t, s.id);
      const icon = () => t.eval(() => { const el = document.querySelector(".hud-action-icon"); return { hidden: el.hidden, src: el.src.split("/").pop() }; });
      const tree = await t.eval((id) => { const v = T.villager(id); return T.nearest(v.x, v.y, [-124]); }, s.id);
      await t.tapTile(tree[0], tree[1]);
      await t.step(100);
      await t.until(() => { const el = document.querySelector(".hud-action-icon"); return !el.hidden && el.src.endsWith("44-0.webp"); }, { max: 400, chunk: 5, what: "the wood icon on the tree" });
      // Away from them: a tap right beside the selected villager is a tap on them.
      const rock = await t.eval((id) => { const v = T.villager(id); for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [8, 8], [-8, -8]]) { const r = T.nearest(v.x + dx, v.y + dy, [-125]); if (r && Math.max(Math.abs(r[0] - v.x), Math.abs(r[1] - v.y)) >= 3) return r; } return null; }, s.id);
      await t.tapTile(rock[0], rock[1]);
      const waiting = await icon();
      t.expect.deepEqual(waiting, { hidden: true, src: "45-0.webp" }, "while the stone's picture loads: nothing, not the wood");
      release();
      await t.page.waitForTimeout(300);
      await t.step(2);
      t.expect.deepEqual(await icon(), { hidden: false, src: "45-0.webp" }, "then the stone");
    },
  },
  {
    name: "keys: shortcuts and arrow keys never activate a hand cursor on the map (BUG-042)",
    async run(t) {
      await start(t);
      const touchPlayAfter = (init) => t.eval((init) => {
        window.dispatchEvent(new KeyboardEvent("keydown", init));
        window.dispatchEvent(new KeyboardEvent("keyup", init));
        return window.__prehistoricScreen.touchPlay;
      }, init);
      for (const init of [{ code: "ControlLeft", key: "Control", ctrlKey: true }, { code: "ShiftLeft", key: "Shift", shiftKey: true }, { code: "MetaLeft", key: "Meta", metaKey: true }, { code: "AltLeft", key: "Alt", altKey: true }, { code: "F5", key: "F5" }, { code: "KeyS", key: "s", ctrlKey: true }]) {
        t.expect.equal(await touchPlayAfter(init), true, `${init.code} keeps the touch look`);
      }
      t.expect.equal(await touchPlayAfter({ code: "ArrowLeft", key: "ArrowLeft" }), true, "an arrow key leaves touch mode active");
    },
  },
  {
    name: "villager panel: the pouch shows what they carry -- wood (BUG-051)",
    async run(t) {
      const s = await start(t);
      await select(t, s.id);
      await t.eval((id) => { const v = T.villager(id); const tree = T.nearest(v.x, v.y, [-124]); S.order(id, tree[0], tree[1]); }, s.id);
      await t.until((id) => (T.villager(id)?.carry ?? 0) > 0, { arg: s.id, max: 2000, what: "carrying wood" });
      // The panel's picture of them is made again every couple of seconds.
      await t.page.waitForTimeout(2200);
      await t.step(5);
      const shown = await t.eval(() => [...document.querySelectorAll(".hud-villager img")].map((i) => i.src.split("/").pop()).join(" "));
      t.expect.ok(shown.includes("sk-basket-wood"), `the basket of wood (${shown})`);
    },
  },
  {
    name: "villager panel: the basket and its number follow the amount, at once; empty on the way back; an empty gatherer can run (BUG-067, BUG-072)",
    async run(t) {
      const s = await start(t);
      await select(t, s.id);
      const bush = await t.eval((id) => { const v = T.villager(id), e = __prehistoricRuntime.denseState; let best = null, d = 1e9; for (let i = 0; i < 50; i += 1) { if (e[9833 + i] !== 2) continue; const q = Math.abs(e[9733 + i] - v.x) + Math.abs(e[9783 + i] - v.y); if (q < d) { d = q; best = [e[9733 + i], e[9783 + i]]; } } return best; }, s.id);
      await t.eval(([id, x, y]) => S.order(id, x, y), [s.id, bush[0], bush[1]]);
      const cell = () => t.eval(() => { const c = [...document.querySelectorAll(".hud-villager .hud-cell")].find((c) => /pouch|sk-basket/.test(c.querySelector("img")?.src ?? "") && !c.closest(".skills")); return { icon: c?.querySelector("img").src.split("/").pop(), number: c?.querySelector(".n") !== null && c?.querySelector(".n") !== undefined, faint: c?.classList.contains("faint") }; });
      await t.until((id) => T.villager(id).carry > 0, { arg: s.id, max: 2000, chunk: 5, what: "gathering" });
      await t.step(1);
      let c = await cell();
      t.expect.ok(c.icon.startsWith("sk-basket") && c.number && !c.faint, `carrying: the basket and a number at once (${JSON.stringify(c)})`);
      await t.until((id) => { const v = T.villager(id); return v.carry === 0 && v.carryKind !== 0; }, { arg: s.id, max: 3000, chunk: 2, what: "the load delivered" });
      await t.step(1);
      c = await cell();
      t.expect.ok(c.icon.startsWith("pouch") && !c.number && c.faint, `delivered: the empty pouch (${JSON.stringify(c)})`);
      // Empty, though the kind is still set: a double tap runs. Carrying: it does not.
      const run = async () => {
        const p = await t.eval((id) => { const v = T.villager(id); for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) for (let d = 4; d < 12; d += 1) if (T.cell(v.x + dx * d, v.y + dy * d) === 0) return [v.x + dx * d, v.y + dy * d]; return null; }, s.id);
        await t.tapTile(p[0], p[1]);
        await t.eval((id) => { const g = __prehistoricRuntime.game; g.nInt = 0; }, s.id);
        await t.eval(([x, y]) => { const screen = __prehistoricScreen; const box = screen.element.getBoundingClientRect(); const a = screen.tileToCss(x, y); const k = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x; const fire = (type) => screen.element.dispatchEvent(new PointerEvent(type, { clientX: box.left + a.x + k / 2, clientY: box.top + a.y + k / 3, pointerId: 7, button: 0, bubbles: true, isPrimary: true })); fire("pointerdown"); fire("pointerup"); }, p);
        await t.step(12);
        return t.eval((id) => __prehistoricRuntime.denseState[7777 + id], s.id);
      };
      t.expect.equal(await run(), 3, "empty: the second tap on the same tile runs");
      await t.eval((id) => { const e = __prehistoricRuntime.denseState; e[3636 + id] = 2; }, s.id);
      await t.step(2);
      t.expect.equal(await run(), 0, "carrying: no run");
    },
  },
  {
    name: "game menu: its button closes it, the same as a tap on the map (BUG-066)",
    async run(t) {
      await start(t);
      const open = () => t.visible(".hud-menu");
      const at = await t.eval(() => { const r = document.querySelector(".hud-menu-button").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      await t.page.mouse.click(at[0], at[1]);
      await t.step(5);
      t.expect.ok(await open(), "opens");
      await t.page.mouse.click(at[0], at[1]);
      await t.step(5);
      t.expect.ok(!(await open()), "the button closes it");
      t.expect.equal(await t.eval(() => __prehistoricRuntime.game.screen < 10 || __prehistoricRuntime.game.screen > 11), true, "not in the pause menu");
      await t.page.mouse.click(at[0], at[1]);
      await t.step(5);
      t.expect.ok(await open(), "opens again");
      await t.page.mouse.click(at[0], 400);
      await t.step(5);
      t.expect.ok(!(await open()), "a tap outside still closes it");
    },
  },
  {
    name: "villager panel: the name on its first line (BUG-054)",
    async run(t) {
      const s = await start(t);
      await select(t, s.id);
      await t.step(10);
      const [shown, name] = await t.eval((id) => [document.querySelector(".hud-villager .hud-name")?.textContent ?? "", __prehistoricRuntime.unitNames[id]], s.id);
      t.expect.ok(name && shown.toLowerCase() === name.toLowerCase(), `the name (${shown} / ${name})`);
      // Below the vines along the sheet's top edge (BUG-067's note), the panel's bottom inside the sheet.
      const box = await t.eval(() => { const n = document.querySelector(".hud-villager .hud-name").getBoundingClientRect(); const c = document.querySelector(".hud-villager .hud-cols").getBoundingClientRect(); const s = document.querySelector(".hud-sheet").getBoundingClientRect(); return { top: n.top - s.top, bottom: s.bottom - c.bottom }; });
      t.expect.ok(box.top >= 15 && box.bottom >= 0, `the whole name in view (${JSON.stringify(box)})`);
      if (process.env.SHOT) await t.page.screenshot({ path: process.env.SHOT });
    },
  },
  {
    name: "tapping the selected villager again and again keeps him selected, walking or not (BUG-022)",
    async run(t) {
      const s = await start(t);
      await select(t, s.id);
      const v = await t.eval((id) => T.villager(id), s.id);
      const spot = await t.eval(([x, y]) => { for (let d = 5; d < 12; d += 1) if (T.cell(x + d, y) === 0) return [x + d, y]; return null; }, [v.x, v.y]);
      await t.tapTile(spot[0], spot[1]);
      for (let i = 0; i < 8; i += 1) {
        // A finger on his figure (the cell he is in, moved by his walking offset), the cursor left where it is.
        await t.eval((id) => {
          const rt = window.__prehistoricRuntime;
          const v = T.villager(id);
          const screen = window.__prehistoricScreen;
          const box = screen.element.getBoundingClientRect();
          const p = screen.tileToCss(v.x, v.y);
          const k = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x;
          const x = box.left + p.x + k / 2 + (rt.denseState[202 + id] * k) / 22;
          const y = box.top + p.y + k / 3 + (rt.denseState[303 + id] * k) / 22;
          for (const type of ["pointerdown", "pointerup"]) screen.element.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 7, button: 0, bubbles: true, isPrimary: true }));
        }, s.id);
        await t.step(4 + i * 3);
        const ui = await t.eval(() => T.ui());
        t.expect.deepEqual([ui.barMode, ui.selected], [1, s.id], `still selected after tap ${i + 1}`);
      }
    },
  },
  {
    name: "job icon: the selected villager's tree keeps the wood icon; it goes when deselected and comes back",
    async run(t) {
      const s = await start(t);
      await t.eval(([x, y]) => S.buildingNear(6, x + 4, y + 4), [s.hut.x, s.hut.y]);
      await select(t, s.id);
      const v = await t.eval((id) => T.villager(id), s.id);
      const tree = await t.eval(([x, y]) => T.nearest(x, y, [-124]), [v.x, v.y]);
      await t.tapTile(tree[0], tree[1]);
      // Past the order's flash (wall time), on with the job icon.
      await t.page.waitForTimeout(900);
      await t.step(200, false);
      const icon = () => t.page.evaluate(() => { const i = document.querySelector(".hud-action-icon"); return i.hidden ? "" : i.src.split("/").pop(); });
      t.expect.equal(await icon(), "44-0.webp", "the wood icon stays");
      const where = await t.page.evaluate(([x, y]) => { const i = document.querySelector(".hud-action-icon").getBoundingClientRect(); const s = window.__prehistoricScreen; const p = s.tileToCss(x, y); const k = s.tileToCss(1, 1).x - s.tileToCss(0, 0).x; return Math.hypot(i.left + i.width / 2 - (p.x + k / 2), i.top + i.height / 2 - (p.y + (k * 16) / 22 / 2)); }, tree);
      t.expect.ok(where < 3, `centred on the tree (${where.toFixed(1)} px off)`);
      await t.tap(".hud-sheet-close");
      await t.page.waitForTimeout(100);
      t.expect.equal(await icon(), "", "gone when deselected");
      await select(t, s.id);
      await t.page.waitForTimeout(900);
      await t.step(2);
      t.expect.equal(await icon(), "44-0.webp", "back when selected again");
    },
  },
  {
    name: "job icon: hunting marks the deer, then its meat",
    async run(t) {
      const s = await start(t);
      const v = await t.eval((id) => T.villager(id), s.id);
      const deer = await t.eval(([x, y]) => S.animal(2, x + 4, y + 2), [v.x, v.y]);
      await select(t, s.id);
      const at = await t.eval((slot) => T.animals().find((a) => a.slot === slot), deer);
      await t.tapTile(at.x, at.y);
      await t.page.waitForTimeout(900);
      await t.step(1);
      // The HUD updates on display frames (requestAnimationFrame), late on a busy machine: wait for it.
      const icon = (want) => t.page.waitForFunction((want) => { const i = document.querySelector(".hud-action-icon"); return (i.hidden ? "" : i.src.split("/").pop()) === want; }, want, { timeout: 2000 }).then(() => want, () => "not shown");
      t.expect.equal(await icon("43-0.webp"), "43-0.webp", "the food icon on the deer");
      await t.until((slot) => !T.animals().some((a) => a.slot === slot), { arg: deer, max: 4000, what: "the deer dead" });
      await t.step(50, false);
      t.expect.equal(await icon("43-0.webp"), "43-0.webp", "the food icon on its meat");
    },
  },
  {
    name: "job icon: walking to the ground shows the move arrows until he is there",
    async run(t) {
      const s = await start(t);
      await select(t, s.id);
      const v = await t.eval((id) => T.villager(id), s.id);
      const spot = await t.eval(([x, y]) => { for (let d = 4; d < 10; d += 1) if (T.cell(x + d, y) === 0) return [x + d, y]; return null; }, [v.x, v.y]);
      await t.tapTile(spot[0], spot[1]);
      await t.page.waitForTimeout(900);
      await t.step(1);
      const icon = () => t.page.evaluate(() => { const i = document.querySelector(".hud-action-icon"); return i.hidden ? "" : i.src.split("/").pop().replace(/-\d+\.webp$/, ""); });
      t.expect.equal(await icon(), "35", "the move arrows while walking");
      await t.until(([id, x, y]) => T.villager(id).x === x && T.villager(id).y === y, { arg: [s.id, ...spot], max: 600, what: "arrived" });
      await t.page.waitForTimeout(50);
      t.expect.equal(await icon(), "", "gone once there");
    },
  },
  {
    name: "border: the view goes past the map's edge; a tap on the border is a tap on the nearest edge tile",
    async run(t) {
      const s = await start(t);
      await select(t, s.id);
      const v = await t.eval((id) => T.villager(id), s.id);
      const view = await t.eval(([y]) => { window.__prehistoricScreen.centerOn(0, y); return window.__prehistoricScreen.viewRect(); }, [v.y]);
      t.expect.ok(view.column < 0, `the view reaches past the left edge (${view.column.toFixed(1)})`);
      await t.tapTile(-2, v.y);
      const after = await t.eval((id) => T.villager(id), s.id);
      t.expect.deepEqual([after.targetX, after.targetY], [0, v.y], "sent to the edge tile");
    },
  },
  {
    name: "placing: a card or horn order previews the exact choice within the click, without stepping the game",
    async run(t) {
      await start(t, { stock: 100 });
      const delays = {};
      for (const choice of ["hut", "last", "orders.formUp", "orders.callToArms"]) {
        const build = choice === "hut" || choice === "last";
        await t.tap(build ? ".hud-build-button" : ".hud-cmd", 4);
        const result = await t.eval((choice) => {
          const rt = __prehistoricRuntime;
          const card = choice === "last" ? [...document.querySelectorAll(".hud-card")].at(-1)
            : choice === "hut" ? document.querySelector('.hud-card[data-kind="2"]') : null;
          const option = card ?? document.querySelector(`.hud-cmd-item[data-ui-label="${choice}"]`);
          const centre = __prehistoricScreen.centreTile();
          option.click();
          let ticks = 0;
          while (document.querySelector(".hud-ghost").hidden && ticks < 40) { S.step(1); ticks++; }
          const p = rt.touchMap.preview;
          return { ticks, centre, tile: p && [p.x, p.y], src: document.querySelector(".hud-ghost img").src, kind: card?.dataset.kind };
        }, choice);
        delays[choice] = result.ticks;
        const art = build ? `buildings/${result.kind}-1` : choice === "orders.formUp" ? "ui/cmd-rally" : "ui/cmd-arms";
        t.expect.ok(result.src.endsWith(`${art}.webp`), choice + " " + result.src);
        t.expect.deepEqual(result.tile, result.centre, choice);
        await t.step(6);
        await t.tap(".hud-fab", 20);
        if (build) await t.tap(".hud-sheet-close", 20);
      }
      t.expect.ok(Object.values(delays).every((n) => n === 0), JSON.stringify(delays));
    },
  },
  {
    name: "placing: edge scroll keeps the grabbed tile under the finger for buildings and both flags, stops on lift or cancel",
    async run(t) {
      await t.page.setViewportSize({ width: 390, height: 480 });
      if (process.env.SHOT) await t.page.addStyleTag({ content: "pre[aria-label]{display:none!important}" });
      await t.eval(() => { S.reveal = true; });
      await start(t, { stock: 100 });
      const cdp = await t.page.context().newCDPSession(t.page);
      const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x == null ? [] : [{ x, y, id: 1 }] });
      const state = () => t.eval(() => {
        const sc = __prehistoricScreen, rt = __prehistoricRuntime;
        return { origin: sc.tileToCss(0, 0), tile: rt.touchMap.preview, mode: rt.game.barMode };
      });
      // A held finger sends no further moves. The view must keep moving on display frames alone.
      const waitFrames = () => t.eval(async () => {
        for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame);
      });
      for (const [kind, x, y, direction, end] of [
        ["hut", 385, 240, 1, "touchEnd"],
        ["orders.formUp", 5, 240, -1, "touchCancel"],
        ["orders.callToArms", 195, 5, -1, "touchEnd"],
        ["orders.formUp", 385, 240, 1, "touchEnd"],
        ["orders.callToArms", 325, 475, 1, "touchEnd"],
      ]) {
        await t.eval(() => { const g = __prehistoricRuntime.game; S.look(g.mapWidth >> 1, g.mapHeight >> 1); S.step(20); g.cameraBFlag = false; });
        if (kind === "hut") {
          await t.tap(".hud-build-button", 30);
          await t.tap('.hud-card[data-kind="2"]', 30);
        } else {
          await t.tap(".hud-cmd", 2);
          await t.tap(`.hud-cmd-item[data-ui-label="${kind}"]`, 25);
        }
        const press = await t.eval(() => {
          const rt = __prehistoricRuntime, sc = __prehistoricScreen;
          const { column, row } = rt.touchMap.footprint();
          const a = sc.tileToCss(column, row), b = sc.tileToCss(column + 1, row + 1);
          return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dx: column - rt.touchMap.preview.x, dy: row - rt.touchMap.preview.y };
        });
        await touch("touchStart", press.x, press.y);
        await touch("touchMove", x, y);
        const axis = y === 240 ? "x" : "y";
        const before = await state();
        await t.page.waitForFunction(({ axis, direction, tile }) =>
          (__prehistoricRuntime.touchMap.preview[axis] - tile[axis]) * direction >= 1,
          { axis, direction, tile: before.tile }, { timeout: 3000 });
        await t.step(3);
        const held = await state();
        t.expect.ok((before.origin[axis] - held.origin[axis]) * direction > 0, kind);
        const hit = await t.eval(({ x, y, dx, dy }) => {
          const sc = __prehistoricScreen, rt = __prehistoricRuntime;
          const p = rt.touchMap.preview;
          const a = sc.tileToCss(p.x + dx, p.y + dy), b = sc.tileToCss(p.x + dx + 1, p.y + dy + 1);
          // Under the HUD the flag stays on the nearest visible row.
          const cancel = document.querySelector(".hud-fab").getBoundingClientRect();
          const top = document.querySelector(".hud-bar").getBoundingClientRect().bottom;
          const fits = y < top ? a.y >= top && a.y - top < 2 * (b.y - a.y)
            : y > cancel.top && x > cancel.left ? b.y <= cancel.top && cancel.top - b.y < 2 * (b.y - a.y)
            : y >= a.y && y < b.y;
          return x >= a.x && x < b.x && fits && rt.game.cRFlag === rt.touchMap.validate();
        }, { ...press, x, y });
        t.expect.ok(hit, `${kind}: grabbed tile stays under the finger`);
        await touch(end);
        const stopped = await state();
        await waitFrames();
        t.expect.deepEqual(await state(), stopped, `${kind}: stopped after ${end}`);
        t.expect.equal(stopped.mode, 3, "still waiting for confirmation");
        await t.step(2);
        if (process.env.SHOT) {
          await t.eval(() => Promise.all([".hud-ghost img", ".hud-place img"].map((s) => document.querySelector(s).decode())));
          await t.page.screenshot({ path: `${process.env.SHOT}-${kind}-${x}-${y}.png` });
        }
        const tick = await t.eval(() => {
          const el = document.querySelector(".hud-place");
          const r = el.getBoundingClientRect(), pic = document.querySelector(".hud-ghost img").getBoundingClientRect();
          const cancel = document.querySelector(".hud-fab").getBoundingClientRect();
          const apart = (b) => r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom;
          return {
            visible: r.top >= __prehistoricScreen.hudLayout().barBottom && r.bottom <= innerHeight,
            hit: el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
            clear: apart(cancel) && (__prehistoricRuntime.game.cSInt !== 100 || (apart(pic) && pic.top >= 44 && pic.bottom <= cancel.top)),
          };
        });
        t.expect.deepEqual(tick, { visible: true, hit: true, clear: true }, kind + JSON.stringify(tick));
        if (y === 240) {
          const still = await state();
          await touch("touchStart", x, y);
          await waitFrames();
          await touch("touchEnd");
          t.expect.deepEqual(await state(), still, `${kind}: pressing again at the edge must not scroll or confirm`);
        }
        await t.tap(".hud-fab", 20);
        if (kind === "hut") await t.tap(".hud-sheet-close", 20);
      }
    },
  },
  {
    name: "placing: the ghost is red where the hut cannot go, the tick places it where it can",
    async run(t) {
      const s = await start(t, { stock: 100 });
      // The view dragged off the game camera's middle: the ghost still starts on the screen's middle tile (BUG-046).
      await t.eval(() => { window.__prehistoricScreen.panBy(37, 23); S.step(5); });
      await t.tap(".hud-build-button", 30);
      t.expect.ok(await t.visible(".hud-card"), "the build list");
      const centre = await t.eval(() => window.__prehistoricScreen.centreTile());
      await t.tap('.hud-card[data-kind="2"]', 30);
      t.expect.equal(await t.eval(() => T.ui().barMode), 3, "placing");
      t.expect.ok(await t.visible(".hud-ghost"), "the ghost");
      t.expect.deepEqual(await t.eval(() => { const g = window.__prehistoricRuntime.game; return [__prehistoricRuntime.touchMap.preview?.x, __prehistoricRuntime.touchMap.preview?.y]; }), centre, "on the middle tile");
      // On the camp: blocked.
      await t.eval(([x, y]) => { S.look(x + 1, y + 1); S.step(5); }, [s.hut.x, s.hut.y]);
      t.expect.ok(await t.eval(() => document.querySelector(".hud-ghost").classList.contains("blocked")), "red on the camp");
      const sites = await t.eval(() => T.buildings().filter((b) => b.site).length);
      await t.tap(".hud-place");
      t.expect.equal(await t.eval(() => T.buildings().filter((b) => b.site).length), sites, "the grey tick places nothing");
      // A free spot: allowed, placed.
      const ok = await t.eval(([x, y]) => { for (let r = 3; r < 12; r += 1) for (let d = -r; d <= r; d += 1) { S.look(x + d, y + r); S.step(2); if (window.__prehistoricRuntime.game.cRFlag) return true; } return false; }, [s.hut.x, s.hut.y]);
      t.expect.ok(ok, "a free spot");
      t.expect.ok(!(await t.eval(() => document.querySelector(".hud-ghost").classList.contains("blocked"))), "green there");
      await t.tap(".hud-place", 20);
      t.expect.equal(await t.eval(() => T.buildings().filter((b) => b.site).length), sites + 1, "a site placed");
    },
  },
  {
    name: "rally / call to arms: placed like a building -- flag starts on the middle tile and stays on its tile, dragging it moves it, dragging elsewhere moves the map, red where it cannot go, the tick places it, the menu item cancels it (BUG-028, BUG-046)",
    dpr: 3,
    async run(t) {
      const s = await start(t);
      const cdp = await t.page.context().newCDPSession(t.page);
      const ghost = () => t.eval(() => {
        const g = window.__prehistoricRuntime.game; const sc = window.__prehistoricScreen;
        const el = document.querySelector(".hud-ghost"); const pic = el.querySelector("img").getBoundingClientRect();
        const k = sc.tileToCss(1, 0).x - sc.tileToCss(0, 0).x;
        return { shown: !el.hidden && el.classList.contains("order"), blocked: el.classList.contains("blocked"), h: pic.height, villager: (k * 24) / 22, src: el.querySelector("img").src, tile: [__prehistoricRuntime.touchMap.preview?.x, __prehistoricRuntime.touchMap.preview?.y], centre: sc.centreTile(), tick: !document.querySelector(".hud-place").hidden, at: [pic.left + pic.width / 2, pic.bottom - 4] };
      });
      for (const [order, glyph, active, cancel, cancelLabel] of [["orders.formUp", "cmd-rally", "formUpActive", "cmd-rally-cancel", "orders.disband"], ["orders.callToArms", "cmd-arms", "callToArmsActive", "cmd-arms-cancel", "orders.backToWork"]]) {
        await t.eval(([x, y]) => { S.look(x, y); S.step(20); window.__prehistoricRuntime.game.cameraBFlag = false; }, [s.hut.x + 2, s.hut.y + 6]);
        await t.tap(".hud-cmd", 2);
        await t.tap(`.hud-cmd-item[data-ui-label="${order}"]`, 25);
        const before = await ghost();
        t.expect.ok(before.shown && before.tick && before.src.endsWith(`${glyph}.webp`), `${order}: its flag and tick on the map`);
        t.expect.ok(Math.abs(before.h - before.villager) < 1, `${order}: a villager high (${before.h} / ${before.villager})`);
        t.expect.deepEqual(before.tile, before.centre, `${order}: on the tile in the middle`);
        // Finger drags (touch events, as on the phone).
        const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
        const drag = async ([x, y], dx, dy) => {
          await touch("touchStart", x, y);
          for (let i = 1; i <= 10; i += 1) { await touch("touchMove", x + (i * dx) / 10, y + (i * dy) / 10); await t.step(1); }
          await touch("touchEnd");
          await t.step(5);
        };
        // Elsewhere: the map moves, the flag stays on its tile.
        await drag([before.at[0] + 120, before.at[1] + 150], -60, -80);
        const panned = await ghost();
        t.expect.notDeepEqual(panned.centre, before.centre, `${order}: the map moved`);
        t.expect.deepEqual(panned.tile, before.tile, `${order}: the flag stayed on its tile`);
        // On the flag: it moves with the finger.
        await drag(panned.at, -100, 0);
        const dragged = await ghost();
        t.expect.ok(await t.eval(([x, y]) => document.elementFromPoint(x, y) === window.__prehistoricScreen.element, panned.at), `${order}: the tick is off the flag`);
        t.expect.notDeepEqual(dragged.tile, panned.tile, `${order}: dragging the flag moved it`);
        t.expect.equal(dragged.tile[1], panned.tile[1], `${order}: along the drag`);
        // A tree, rock or water tile near the camp: red, and the tick places nothing.
        const bad = await t.eval(([x, y]) => { const rt = window.__prehistoricRuntime; for (let r = 1; r < 15; r += 1) for (let d = -r; d <= r; d += 1) for (const [cx, cy] of [[x + d, y - r], [x + d, y + r], [x - r, y + d], [x + r, y + d]]) if ((rt.gridC[cy]?.[cx] ?? 0) < 0 && rt.occupancyClass(cx, cy) === 0) return [cx, cy]; return null; }, [s.hut.x, s.hut.y]);
        await t.eval(([x, y]) => { S.look(x, y); S.step(5); }, bad);
        t.expect.ok((await ghost()).blocked, `${order}: red on ${bad}`);
        await t.tap(".hud-place", 20);
        t.expect.ok(!(await t.eval((active) => window.__prehistoricRuntime.game[active], active)), `${order}: the grey tick places nothing`);
        // Open ground: green, placed.
        const good = await t.eval(([x, y]) => { const rt = window.__prehistoricRuntime; for (let r = 2; r < 15; r += 1) for (let d = -r; d <= r; d += 1) { const cx = x + d; const cy = y + r; if (rt.gridC[cy]?.[cx] === 0 && rt.occupancyClass(cx, cy) === 0) return [cx, cy]; } return null; }, [s.hut.x, s.hut.y]);
        await t.eval(([x, y]) => { S.look(x, y); S.step(5); }, good);
        t.expect.ok(!(await ghost()).blocked, `${order}: green on ${good}`);
        await t.tap(".hud-place", 1);
        await t.step(20);
        t.expect.ok(await t.eval((active) => window.__prehistoricRuntime.game[active], active), `${order}: ordered`);
        // The flag stays on its tile, standing on it; it pops and rings spread, then it blinks.
        const flag = await t.eval(() => {
          const g = window.__prehistoricRuntime.game; const sc = window.__prehistoricScreen;
          const el = document.querySelector(".hud-order-flag"); const r = el.getBoundingClientRect(); const b = sc.element.getBoundingClientRect();
          const spot = sc.tileToCss(g.outerLoopRowEndMarker[0], g.outerLoopRowEndMarker[1]); const k = sc.tileToCss(1, 0).x - sc.tileToCss(0, 0).x;
          return { shown: !el.hidden, burst: el.classList.contains("burst"), rings: el.querySelectorAll(".ring").length, src: el.querySelector("img").src, spot: [...g.outerLoopRowEndMarker], dx: r.left + r.width / 2 - (b.left + spot.x + k / 2), dy: r.bottom - (b.top + spot.y + (k * 16) / 22) };
        });
        t.expect.ok(flag.shown && flag.burst && flag.rings === 2 && flag.src.endsWith(`${glyph}.webp`), `${order}: the flag, its pop and rings (${JSON.stringify(flag)})`);
        t.expect.deepEqual(flag.spot, good, `${order}: placed on the chosen tile`);
        t.expect.ok(Math.abs(flag.dx) < 1 && Math.abs(flag.dy) < 1, `${order}: standing on its tile`);
        t.expect.ok(!(await t.visible(".hud-ghost")), `${order}: the preview gone`);
        await t.tap(".hud-cmd", 2);
        t.expect.ok(await t.eval((cancel) => [...document.querySelectorAll(".hud-cmd-item .glyph")].some((g) => g.src.endsWith(`${cancel}.webp`)), cancel), `${order}: the cancel icon`);
        await t.tap(`.hud-cmd-item[data-ui-label="${cancelLabel}"]`, 30);
        t.expect.ok(!(await t.eval((active) => window.__prehistoricRuntime.game[active], active)), `${order}: cancelled`);
        t.expect.ok(!(await t.visible(".hud-order-flag")), `${order}: the flag gone`);
        t.expect.equal(await t.eval(() => T.ui().barMode), 0, `${order}: back on the plain map`);
      }
    },
  },
  {
    name: "rally / call to arms: X goes straight back to the map, past the command bar (BUG-029)",
    async run(t) {
      await start(t);
      for (const order of ["orders.formUp", "orders.callToArms"]) {
        await t.tap(".hud-cmd", 2);
        await t.tap(`.hud-cmd-item[data-ui-label="${order}"]`, 25);
        t.expect.ok(await t.visible(".hud-ghost.order"), `${order}: its flag on the map`);
        // Every frame until the map is plain again: the command bar's sheet never shows.
        let sheet = false;
        await t.tap(".hud-fab", 1);
        for (let i = 0; i < 12; i += 1) { sheet ||= await t.visible('.hud-sheet .hud-item[data-code="11"]'); await t.step(1); }
        t.expect.ok(!sheet, `${order}: no command bar on the way back`);
        t.expect.equal(await t.eval(() => T.ui().barMode), 0, `${order}: back on the plain map`);
        t.expect.ok(!(await t.eval(() => window.__prehistoricRuntime.game.formUpActive)), `${order}: nothing ordered`);
        t.expect.ok(!(await t.eval(() => window.__prehistoricRuntime.game.callToArmsActive)), `${order}: no call to arms`);
      }
    },
  },
  {
    name: "command bar: the keyboard's right soft key from the rally spot still shows it; form up from there",
    async run(t) {
      await start(t);
      await t.tap(".hud-cmd", 2);
      await t.tap('.hud-cmd-item[data-ui-label="orders.formUp"]', 25);
      await t.eval(() => { S.key("SOFT_RIGHT"); S.step(6); });
      t.expect.ok(await t.visible('.hud-sheet .hud-item[data-code="11"]'), "the command bar in the sheet");
      await t.tap('.hud-item[data-code="11"]', 25);
      t.expect.ok(await t.visible(".hud-ghost.order"), "the rally flag on the map");
      await t.eval(() => { const rt = window.__prehistoricRuntime; const g = rt.game; for (let r = 0; r < 15; r += 1) for (let d = -r; d <= r; d += 1) { const x = rt.touchMap.preview.x + d; const y = rt.touchMap.preview.y + r; if (rt.gridC[y]?.[x] === 0 && rt.occupancyClass(x, y) === 0) { S.look(x, y); S.step(5); return; } } });
      await t.tap(".hud-place", 20);
      t.expect.ok(await t.eval(() => window.__prehistoricRuntime.game.formUpActive), "formed up");
    },
  },
  {
    name: "pinch: two fingers zoom the map about their middle, within limits; taps still hit the right tile",
    dpr: 3, // an iPhone's: the zoom levels 4, 3, 2 device pixels per game pixel
    async run(t) {
      const s = await start(t);
      // The map's middle, so the view's edges do not stop the zoom.
      await t.eval(() => { const g = window.__prehistoricRuntime.game; S.look(g.mapWidth >> 1, g.mapHeight >> 1); S.step(20); g.cameraBFlag = false; });
      /** Fingers 1 and 2 at `gap` CSS pixels either side of the screen's middle, then at `to`; returns the
       *  tile size after (CSS pixels) and the map pixel under the middle before and after. */
      const pinch = (gap, to) => t.eval(([gap, to]) => {
        const screen = window.__prehistoricScreen;
        const el = screen.element;
        const box = el.getBoundingClientRect();
        const mx = box.left + box.width / 2;
        const my = box.top + box.height / 2;
        const fire = (type, id, x) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: my, pointerId: id, button: 0, bubbles: true, isPrimary: id === 1, pointerType: "touch" }));
        const under = () => { const v = screen.viewTransform(); return [v.x + (mx - box.left) / v.cssPerGame, v.y + (my - box.top) / v.cssPerGame]; };
        const before = under();
        fire("pointerdown", 1, mx - gap);
        fire("pointerdown", 2, mx + gap);
        for (let i = 1; i <= 8; i += 1) { const g = gap + ((to - gap) * i) / 8; fire("pointermove", 1, mx - g); fire("pointermove", 2, mx + g); }
        fire("pointerup", 2, mx + to);
        fire("pointerup", 1, mx - to);
        return { tile: screen.tileToCss(1, 0).x - screen.tileToCss(0, 0).x, before, after: under() };
      }, [gap, to]);
      const tile0 = await t.eval(() => { const s = window.__prehistoricScreen; return s.tileToCss(1, 0).x - s.tileToCss(0, 0).x; });
      t.expect.ok(Math.abs(tile0 - 22 * 4 / 3) < 0.01, "starts at the largest level (4 device pixels per game pixel)");
      const out = await pinch(120, 80);
      t.expect.ok(Math.abs(out.tile - tile0 * 2 / 3) < 0.01, `fingers closer: zoomed out by their ratio (${out.tile})`);
      t.expect.ok(Math.hypot(out.after[0] - out.before[0], out.after[1] - out.before[1]) < 0.5, `the middle stays over the same map pixel (${out.before} -> ${out.after})`);
      t.expect.ok(Math.abs((await pinch(150, 20)).tile - tile0 / 2) < 0.01, "no smaller than half (2 device pixels per game pixel)");
      t.expect.ok(Math.abs((await pinch(20, 180)).tile - tile0) < 0.01, "no larger than the largest level");
      await t.step(10);
      t.expect.equal(await t.eval(() => T.ui().barMode), 0, "a pinch is no tap");
      t.expect.equal(await t.eval(() => T.ui().selected), 0, "nobody selected by the pinch");
      await pinch(120, 70);
      await t.step(10);
      await select(t, s.id);
    },
  },
  {
    name: "armoury: fast taps on different weapons update each count immediately and stay within 0..9 (BUG-091)",
    async run(t) {
      const { hut } = await start(t);
      const b = await t.eval(([x, y]) => T.building(S.buildingNear(0, x - 3, y + 3)), [hut.x, hut.y]);
      await t.tapTile(b.x + 1, b.y + 1);
      const result = await t.eval(() => {
        const entry = (code) => document.querySelector(`.hud-item[data-code="${code}"]`);
        const count = (code) => Number(entry(code).querySelector(".n").dataset.text);
        const counts = () => [count(0), count(2)];
        entry(0).click();
        entry(2).click();
        entry(2).click();
        const immediate = counts();
        S.step(25);
        const later = counts();
        entry(2).querySelector(".fewer").click();
        for (let i = 0; i < 12; i++) entry(0).click();
        const capped = counts();
        entry(2).querySelector(".fewer").click();
        const zero = counts();
        const hidden = !entry(2).querySelector(".fewer").getClientRects().length;
        S.step(20);
        return { immediate, later, capped, zero, hidden, final: counts() };
      });
      t.expect.deepEqual(result, { immediate: [1, 2], later: [1, 2], capped: [9, 1], zero: [9, 0], hidden: true, final: [9, 0] });
      if (process.env.SHOT) await t.page.locator(".hud-sheet").screenshot({ path: `${process.env.SHOT}-armoury.png` });
    },
  },
  {
    name: "armoury: a second building keeps its own orders across closing and reopening (BUG-092)",
    async run(t) {
      const { hut, id } = await start(t);
      await t.eval(() => S.stock(300, 0));
      const [first, second] = await t.eval(([x, y]) => [
        T.building(S.buildingNear(0, x - 3, y + 3)), T.building(S.buildingNear(0, x + 4, y + 3)),
      ], [hut.x, hut.y]);
      const open = async (b) => {
        await t.tapTile(b.x + 1, b.y + 1);
        t.expect.equal(await t.eval(() => __prehistoricRuntime.game.qCounter), b.id);
        return t.eval(() => Number(document.querySelector('.hud-item[data-code="0"] .n').dataset.text));
      };
      t.expect.equal(await open(second), 0);
      // Switch weapons and close before the first game tick.
      await t.eval(() => {
        for (const code of [0, 2, 2]) document.querySelector(`.hud-item[data-code="${code}"]`).click();
      });
      await t.tap(".hud-sheet-close", 5);
      t.expect.equal(await open(first), 0, "the first armoury received no order");
      await t.tap(".hud-sheet-close", 5);
      t.expect.equal(await open(second), 1, "the second armoury kept its order");
      t.expect.equal(await t.eval(() => document.querySelector('.hud-item[data-code="2"] .n').dataset.text), "2");
      await t.tap(".hud-sheet-close", 5);
      await t.eval(([id, x, y]) => S.order(id, x, y), [id, second.x, second.y]);
      await t.until(() => {
        const stock = __prehistoricRuntime.mainArrays.aShort[0];
        return stock[5] >= 1 && stock[7] >= 2;
      }, { max: 24000, chunk: 200, what: "one club and two spears from the second armoury" });
      await t.step(3000);
      t.expect.deepEqual(await t.eval(() => {
        const stock = __prehistoricRuntime.mainArrays.aShort[0];
        return [stock[5], stock[7]];
      }), [1, 2], "exactly the mixed order delivered");
    },
  },
  {
    name: "armoury: a tap on a weapon makes one more, its − one fewer; the armourer makes that many (BUG-037, BUG-058)",
    async run(t) {
      const s = await start(t);
      const a = await t.eval(([x, y, id]) => {
        S.stock(300, 0);
        const armoury = S.buildingNear(0, x - 3, y + 3);
        S.order(id, T.building(armoury).x, T.building(armoury).y);
        return armoury;
      }, [s.hut.x, s.hut.y, s.id]);
      await t.until((id) => T.villager(id).inside, { arg: s.id, max: 2000, what: "the armourer inside" });
      const b = await t.eval((id) => T.building(id), a);
      await t.tapTile(b.x + 1, b.y + 1);
      t.expect.ok(!(await t.visible('.hud-item[data-code="0"] .fewer')), "no − at 0");
      for (let i = 0; i < 3; i += 1) await t.tap('.hud-item[data-code="0"]', 20);
      await t.tap('.hud-item[data-code="0"] .fewer', 20);
      const index = await t.eval(() => Number(document.querySelector('.hud-item[data-code="0"]').dataset.index));
      t.expect.equal(await t.eval((i) => __prehistoricRuntime.mainArrays.s[i], index), 2, "two clubs ordered");
      await t.tap(".hud-sheet-close", 5);
      // The clubs reach the store one by one (store row 0 [5 + code]); then no more are made.
      await t.until(() => __prehistoricRuntime.mainArrays.aShort[0][5] >= 2, { max: 20000, chunk: 200, what: "two clubs in the store" });
      await t.step(3000);
      t.expect.equal(await t.eval(() => __prehistoricRuntime.mainArrays.aShort[0][5]), 2, "exactly two made");
    },
  },
  ...["outdoors", "kitchen", "roster"].map((source) => ({
    name: `portrait timing: inspect, back and select by villager ID (${source})`,
    async run(t) {
      const { hut, id } = await start(t, { stock: 300 });
      const inside = source !== "outdoors";
      let kitchen;
      if (inside) {
        kitchen = await t.eval(([id, x, y]) => {
          const b = T.building(S.buildingNear(4, x + 6, y + 1));
          S.order(id, b.x + 1, b.y + 1);
          return b;
        }, [id, hut.x, hut.y]);
        await t.until((id) => T.villager(id).inside, { arg: id, max: 2000, chunk: 5, what: "cook inside" });
      }
      if (source === "kitchen") await t.tapTile(kitchen.x + 1, kitchen.y + 1);
      else {
        await t.tap(".hud-cmd", 2);
        await t.tap('.hud-cmd-item[data-ui-label="orders.villagers"]', 3);
      }
      const portrait = t.page.locator(`.hud-item[data-code="-${id}"]`);
      const check = t.page.locator(".hud-sheet-tick");
      const name = await t.eval((id) => __prehistoricRuntime.unitNames[id], id);
      await portrait.tap();
      t.expect.ok(await t.visible(".hud-villager") && await check.isVisible(), "details and confirmation within the tap");
      t.expect.equal((await t.page.locator(".hud-name").textContent()).toLowerCase(), name.toLowerCase());
      if (process.env.SHOT) await t.page.locator(".hud-sheet").screenshot({ path: `${process.env.SHOT}-${source}.png` });
      await t.page.locator(".hud-sheet-close").tap();
      t.expect.ok(await portrait.isVisible(), "back to the same roster without stepping");
      t.expect.ok(!(await check.isVisible()), "no implicit selection after Back");
      t.expect.equal(await t.eval((id) => T.villager(id).inside, id), inside, "viewing leaves the job alone");
      await portrait.tap();
      await check.tap();
      const result = await t.eval((id) => {
        const rt = __prehistoricRuntime, g = rt.game;
        const dispatched = g.barMode !== 2 && (!T.villager(id).inside || rt.denseState[6161 + id] > 1);
        let waited = 0;
        while (T.villager(id).inside && waited < 40) { S.step(1); waited++; }
        return { dispatched, inside: T.villager(id).inside, mode: g.barMode, selected: g.selectedId };
      }, id);
      t.expect.deepEqual(result, { dispatched: true, inside: false, mode: 1, selected: id }, "selected on the first outdoor frame");
      // BUG-014: the panel can look selected without actually accepting orders.
      const [x, y] = await t.eval((id) => { const v = T.villager(id); return T.freeSpot(v.x, v.y, 1); }, id);
      await t.tapTile(x, y, 0);
      t.expect.deepEqual(await t.eval((id) => { const v = T.villager(id); return [v.targetX, v.targetY]; }, id), [x, y], "accepts a move order");
    },
  })),
  {
    name: "villager list: switching portraits and backing out never confirms a default or stale choice (BUG-093)",
    async run(t) {
      await start(t);
      const state = await t.eval(() => {
        const get = (selector) => document.querySelector(selector);
        const open = () => {
          get(".hud-cmd").click();
          get('.hud-cmd-item[data-ui-label="orders.villagers"]').click();
        };
        open();
        const heads = [...document.querySelectorAll(".hud-sheet-row:not(.hud-group) .hud-item")]
          .filter((entry) => !T.villager(-Number(entry.dataset.code)).inside);
        const tick = get(".hud-sheet-tick");
        const close = get(".hud-sheet-close");
        heads[0].click();
        close.click();
        tick.click(); // A late event after returning must not select the first person.
        const returned = tick.hidden && T.ui().barMode === 2;
        close.click();
        const closed = T.ui().barMode === 0;
        open();
        const wanted = -Number(heads[1].dataset.code);
        get(`.hud-item[data-code="-${wanted}"]`).click();
        tick.click();
        tick.click();
        const now = T.ui().selected;
        S.step(10);
        return { returned, closed, wanted, now, later: T.ui().selected, mode: T.ui().barMode };
      });
      t.expect.ok(state.returned && state.closed, JSON.stringify(state));
      t.expect.deepEqual([state.now, state.later, state.mode], [state.wanted, state.wanted, 1]);
    },
  },
  {
    name: "portrait timing: selecting another villager while a cook exits keeps the newer selection",
    async run(t) {
      const { hut, id } = await start(t, { stock: 300 });
      const kitchen = await t.eval(([id, x, y]) => {
        const b = T.building(S.buildingNear(4, x + 6, y + 1));
        S.order(id, b.x + 1, b.y + 1);
        return b;
      }, [id, hut.x, hut.y]);
      await t.until((id) => T.villager(id).inside, { arg: id, max: 2000, chunk: 5, what: "cook inside" });
      await t.tapTile(kitchen.x + 1, kitchen.y + 1);
      const other = await t.eval((id) => {
        const get = (selector) => document.querySelector(selector);
        get(`.hud-item[data-code="-${id}"]`).click();
        get(".hud-sheet-tick").click();
        if (!T.villager(id).inside || T.ui().barMode !== 0) throw new Error("expected a pending exit");
        get(".hud-cmd").click();
        get('.hud-cmd-item[data-ui-label="orders.villagers"]').click();
        const v = T.villagers().find((v) => v.id !== id && !v.inside && v.age >= 12);
        get(`.hud-item[data-code="-${v.id}"]`).click();
        get(".hud-sheet-tick").click();
        return v.id;
      }, id);
      await t.step(45);
      t.expect.deepEqual(await t.eval((id) => [T.villager(id).inside, T.ui().barMode, T.ui().selected], id), [false, 1, other]);
    },
  },
  {
    name: "minimap: opens over the game with the view framed, closes with X",
    async run(t) {
      await start(t);
      await t.tap(".hud-cmd", 2);
      await t.tap('.hud-cmd-item[data-ui-label="orders.map"]', 2);
      t.expect.ok(await t.visible(".minimap canvas"), "the minimap");
      t.expect.ok(await t.eval(() => parseFloat(document.querySelector(".minimap-view").style.width) > 0), "the view's frame");
      await t.tap(".minimap-close", 2);
      t.expect.ok(!(await t.visible(".minimap")), "closed");
    },
  },
  {
    name: "villager panel: read from the original's panel code without changing the game",
    async run(t) {
      await t.eval(() => { S.enter(11); S.step(30); });
      const seen = await t.eval(async () => {
        const rt = __prehistoricRuntime;
        const { villagerPanelOf } = await import("/src/render/WideView.ts");
        const state = () => JSON.stringify([Array.from(rt.denseState), Object.entries(rt.game).filter(([, v]) => typeof v !== "object"), Array.from(rt.game.zlDShorts), Array.from(rt.game.zlKBytes), rt.game.frameFlags, rt.game.selectionFlags, rt.frameHelperCalls.length, rt.frameDispatchState.N]);
        const before = state();
        const id = T.villagers()[0].id;
        const cells = villagerPanelOf(rt, id);
        return { same: before === state(), gender: cells.some((c) => c.asset === 619 || c.asset === 620), numbers: cells.filter((c) => c.asset < 0).length };
      });
      t.expect.ok(seen.same, "the game state is as it was");
      t.expect.ok(seen.gender && seen.numbers >= 5, `the panel's cells (gender ${seen.gender}, ${seen.numbers} numbers)`);
    },
  },
  {
    name: "help: the game menu's help opens a card, arrows turn its pages, ✕ / Esc / back return to the menu (BUG-035, BUG-036)",
    async run(t) {
      await t.eval(() => { S.enter(11); S.step(10); });
      const state = () => t.eval(() => ({
        open: !!document.querySelector("dialog.card.help")?.open,
        title: document.querySelector("dialog.card.help h2")?.textContent ?? "",
        menu: !document.querySelector(".hud-menu")?.hidden,
        screen: __prehistoricRuntime.game.screen,
      }));
      const openHelp = async () => {
        if (!(await state()).menu) await t.tap(".hud-menu-button");
        await t.tap('.hud-menu-item[data-ui-label="menu.help"]');
        await t.page.waitForSelector("dialog.help[open] select:enabled");
        // Still open a moment later: nothing left over from the last close may close it (BUG-036).
        await t.page.waitForTimeout(300);
        const s = await state();
        t.expect.ok(s.open && s.title, `the help card with a section's title, still open (${JSON.stringify(s)})`);
        t.expect.notEqual(s.screen, 15, "not the original's help screen");
      };
      const backAtMenu = async (how) => {
        await t.step(5);
        const s = await state();
        t.expect.ok(!s.open && s.menu && (s.screen === 10 || s.screen === 11), `${how}: back at the game menu (${JSON.stringify(s)})`);
      };
      await openHelp();
      const first = (await state()).title;
      await t.tap("dialog.card.help .help-next", 2);
      t.expect.notEqual((await state()).title, first, "next topic");
      // ✕ tapped where it is on screen (a real pointer, as a finger).
      const box = await t.eval(() => { const r = document.querySelector("dialog.card.help .corner.no").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await t.page.mouse.click(box.x, box.y);
      await backAtMenu("✕");
      await openHelp();
      await t.page.keyboard.press("Escape");
      await backAtMenu("Esc");
      // Opened again at once after closing (BUG-036).
      await openHelp();
      await t.eval(() => history.back());
      await t.page.waitForTimeout(200);
      await backAtMenu("back");
    },
  },
  {
    name: "help: all topics fit both phone widths, with a chapter picker and previous/next in both languages",
    async run(t) {
      await t.eval(() => { S.enter(11); S.step(10); });
      await t.tap(".hud-menu-button");
      if (process.env.SHOT) await t.page.addStyleTag({ content: "pre[aria-label]{display:none!important}" });
      for (const [language, locale, first] of [[0, "en", "Explore the map"], [5, "zh-CN", "查看地图"]]) {
        await t.eval((id) => { __prehistoricRuntime.selectLanguage(id); S.step(3); }, language);
        await t.tap('.hud-menu-item[data-ui-label="menu.help"]');
        const card = t.page.locator("dialog.help[open]");
        const picker = card.locator("select:enabled");
        await picker.waitFor();
        t.expect.equal(await card.locator("h2").textContent(), first);
        t.expect.equal(await picker.locator("optgroup").count(), 4);
        t.expect.equal(await picker.locator("option").count(), 22);
        await card.locator(".help-prev").tap();
        t.expect.equal(await card.locator(".help-count").textContent(), "22 / 22");
        await card.locator(".help-next").tap();
        t.expect.equal(await card.locator("h2").textContent(), first);
        await picker.selectOption({ index: 10 });
        t.expect.equal(await card.locator(".help-count").textContent(), "11 / 22");
        await picker.selectOption({ index: 0 });
        for (const [width, height] of [[320, 568], [390, 844]]) {
          await t.page.setViewportSize({ width, height });
          const errors = await card.evaluate(async (dialog) => {
            const get = (selector) => dialog.querySelector(selector);
            const content = get(".help-content");
            const select = get("select");
            const errors = [];
            for (const option of select.options) {
              await get(".help-icon").decode();
              if (get("h2").textContent !== option.text || get(".help-title").textContent !== option.parentElement.label ||
                  !get(".help-page").textContent.trim()) errors.push(option.text);
              if (content.scrollWidth > content.clientWidth || content.scrollHeight > content.clientHeight + 1)
                errors.push([option.text, content.scrollWidth, content.scrollHeight, content.clientWidth, content.clientHeight]);
              get(".help-next").click();
            }
            const r = dialog.getBoundingClientRect();
            if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) errors.push("outside viewport");
            return errors;
          });
          t.expect.deepEqual(errors, [], `${locale} at ${width}: ${JSON.stringify(errors)}`);
          if (process.env.SHOT) await t.page.screenshot({ path: `${process.env.SHOT}-${locale}-${width}.png` });
        }
        await card.locator(".corner.no").tap();
      }
    },
  },
  {
    name: "squads: a squad shows the people on its list, not old marks; disband clears the marks (BUG-053)",
    async run(t) {
      const s = await start(t);
      const [b, ...three] = await t.eval((id) => [id, ...T.villagers().filter((v) => v.id !== id && v.age >= 12 && !v.inside).slice(0, 3).map((v) => v.id)], s.id);
      // Squad 2 (the 9 key, row 3) lists only B, while three earlier members still carry its mark --
      // as a disband followed by storing B there left it.
      await t.eval(([b, three]) => {
        const rt = __prehistoricRuntime;
        rt.mainArrays.aByte[3].fill(0);
        rt.mainArrays.aByte[3][0] = b;
        for (const id of [b, ...three]) rt.denseState[909 + id] = 3;
        S.step(2);
      }, [b, three]);
      const chips = () => t.eval(() => [...document.querySelectorAll(".hud-squad:not(.plus)")].filter((c) => !c.hidden).map((c) => c.textContent.trim()));
      await t.page.evaluate(() => [...document.querySelectorAll(".hud-squad:not(.plus)")].find((c) => !c.hidden).click());
      await t.step(20);
      t.expect.ok(await t.visible(".hud-villager") && !(await t.visible(".hud-group")), `squad 2 of one: B's panel, no queue of four (${await chips()})`);
      t.expect.equal(await t.eval(() => T.ui().group), 3, "squad 2 selected");
      // Disband (long press, then the disband button): its members' marks go too.
      await t.tap(".hud-sheet-close", 10);
      await t.page.evaluate(() => { const chip = [...document.querySelectorAll(".hud-squad:not(.plus)")].find((c) => !c.hidden); chip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
      await t.page.waitForTimeout(900);
      await t.tap('.hud-squad-action[data-ui-label="a11y.disbandSquad"]', 5);
      t.expect.equal(await t.eval((b) => __prehistoricRuntime.denseState[909 + b], b), 0, "B's mark cleared");
    },
  },
  {
    name: "squads: adding the selection keeps its panel or queue; a squad shows its panel (one) or queue (several); no selection X (BUG-038)",
    async run(t) {
      const s = await start(t);
      const look = () => t.eval(() => { const vis = (q) => [...document.querySelectorAll(q)].some((el) => !el.closest("[hidden]") && el.getClientRects().length > 0); return { villager: vis(".hud-villager"), queue: vis(".hud-group"), cancel: vis(".hud-action.cancel"), squads: [...document.querySelectorAll(".hud-squad:not(.plus)")].filter((e) => !e.hidden).length }; });
      // One villager.
      await select(t, s.id);
      await t.tap(".hud-squad.plus", 20);
      t.expect.deepEqual(await look(), { villager: true, queue: false, cancel: false, squads: 1 }, "added: the panel stays");
      await t.tap(".hud-sheet-close", 20);
      t.expect.ok(!(await t.visible(".hud-villager")), "deselected");
      await t.tap(".hud-squad:not(.plus)", 20);
      t.expect.deepEqual(await look(), { villager: true, queue: false, cancel: false, squads: 1 }, "the squad of one: the panel");
      await t.tap(".hud-sheet-close", 20);
      // Several.
      await boxSelect(t, s.id);
      t.expect.ok(await t.visible(".hud-group"), "the queue");
      await t.tap(".hud-squad.plus", 20);
      t.expect.deepEqual(await look(), { villager: false, queue: true, cancel: false, squads: 1 }, "added: the queue stays (the first villager moved over: squad 1 empty)");
      await t.tap(".hud-sheet-close", 20);
      t.expect.ok(!(await t.visible(".hud-group")), "deselected");
      await t.tap(".hud-squad:not(.plus)", 20);
      t.expect.deepEqual(await look(), { villager: false, queue: true, cancel: false, squads: 1 }, "the squad of several: the queue");
    },
  },
];
