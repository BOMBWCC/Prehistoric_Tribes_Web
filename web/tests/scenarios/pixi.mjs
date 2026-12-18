// The WebGL map (render/PixiMap.ts, modernization step 3): what it draws follows the game. (Until it
// replaced the old drawing, 2026-10-28, it was compared with it tile by tile: they matched.)

// Load the renderer before entering the map. Advancing the simulation to wait
// for artwork gives every machine a different starting frame.
async function startMap11(t) {
  await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
  await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); });
  t.expect.ok(await t.eval(() => __prehistoricPixiMap.chunks.length > 0), "map 11 ground ready");
}

// Wait for Pixi to compose the new view before sampling terrain. The colour
// itself is checked just once, including black pixels.
async function waitForMapFrame(t) {
  await t.page.waitForFunction(() => {
    const map = __prehistoricPixiMap, screen = __prehistoricScreen;
    const canvas = map.app.canvas;
    return !screen.frozen && !canvas.hidden && !map.app.renderer.gl.isContextLost()
      && canvas.width === screen.element.width && canvas.height === screen.element.height;
  });
  await t.eval(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

/** The map's pixels at tile (x, y)'s middle (mean colour of a small square) and its visibility. */
async function tiles(t, list) {
  await t.page.waitForTimeout(150); // the people's slide between two steps is over
  return t.eval((list) => {
    const screen = window.__prehistoricScreen;
    const map = window.__prehistoricPixiMap;
    map.render();
    const pixi = document.querySelector("canvas.pixi-map");
    const c = document.createElement("canvas");
    c.width = screen.element.width; c.height = screen.element.height;
    const x2 = c.getContext("2d", { willReadFrequently: true });
    x2.drawImage(pixi, 0, 0, c.width, c.height); // right after render(): the WebGL picture is still there
    const dpr = window.devicePixelRatio || 1;
    const k = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x;
    return list.map(([x, y]) => {
      const p = screen.tileToCss(x, y);
      const d = x2.getImageData(Math.round((p.x + k * 0.3) * dpr), Math.round((p.y + k * 0.25) * dpr), Math.max(1, Math.round(k * 0.4 * dpr)), Math.max(1, Math.round(k * 0.3 * dpr))).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
      return sum / (d.length / 4) / 3; // brightness 0..255
    });
  }, list);
}

export default [
  {
    name: "WebGL map: a context lost again before the first frame after a restore throws nothing, the map comes back (BUG-064)",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); S.look(14, 40); S.step(20); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      await t.page.waitForTimeout(300);
      const r = await t.page.evaluate(async () => {
        const map = window.__prehistoricPixiMap;
        const gl = map.app.renderer.gl;
        const ext = gl.getExtension("WEBGL_lose_context");
        const wait = (ms) => new Promise((done) => setTimeout(done, ms));
        const out = {};
        const draw = (key) => { try { map.render(); out[key] = "ok"; } catch (e) { out[key] = e.message; } };
        ext.loseContext();
        await wait(150);
        // Lost again between Pixi's restore (its programs forgotten) and the first frame.
        gl.canvas.addEventListener("webglcontextrestored", () => { ext.loseContext(); draw("lostAgain"); }, { once: true });
        ext.restoreContext();
        await wait(100);
        ext.restoreContext();
        await wait(300);
        draw("restored");
        // Pixi's program for the map has its uniforms again.
        out.uniforms = Math.min(...Object.values(map.app.renderer.shader._programDataHash).map((p) => Object.keys(p.uniformData).length));
        return out;
      });
      t.expect.equal(r.lostAgain, "ok", "no throw on the lost context");
      t.expect.equal(r.restored, "ok", "drawn when it is back");
      t.expect.ok(r.uniforms > 0, `a working program (${r.uniforms} uniforms)`);
    },
  },
  {
    name: "HD art: the boar's walk frame keeps the shape of its picture, not squeezed into its box (BUG-059)",
    async run(t) {
      await t.eval(() => { S.enter(11); S.step(3); });
      const drawn = await t.page.evaluate(async () => {
        const { hdArt } = await import("/src/render/HdArt.ts");
        const rt = window.__prehistoricRuntime, e = rt.denseState;
        // Animal slot 0 as a boar (kind 0) facing right in its walk, frame 0 (0-2-0: 140 x 152).
        e[9535] = 0; e[9557] = 2; e[9579] = 0; e[9491] = 0;
        const calls = [];
        const target = { drawRegionScaled: (image, sx, sy, sw, sh, x, y, w, h) => calls.push([sw, sh, w, h]), drawRegionScaledMirrored: () => {} };
        for (let i = 0; i < 100; i += 1) {
          hdArt.begin(rt, target);
          const done = hdArt.drawAnimal(rt, 0, 0, 0);
          hdArt.end();
          if (done) break;
          await new Promise((r) => setTimeout(r, 30));
        }
        return calls.at(-1) ?? null;
      });
      t.expect.ok(drawn, "the HD frame drawn");
      const [iw, ih, w, h] = drawn;
      t.expect.ok(Math.abs((w / h) / (iw / ih) - 1) < 0.02, `drawn ${w} x ${h} for a ${iw} x ${ih} picture`);
    },
  },
  {
    name: "WebGL map: every berry bush on PLOT OF LAND is drawn, the map's berry tiles too (BUG-050)",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const bushes = await t.eval(() => { const e = __prehistoricRuntime.denseState; const l = []; for (let s = 0; s < 50; s += 1) { const k = e[9833 + s]; if (k >= 1 && k <= 4) l.push([e[9733 + s], e[9783 + s]]); } return l; });
      const missing = [];
      for (const [x, y] of bushes) {
        await t.eval(([x, y]) => { S.look(x, y); S.step(5); }, [x, y]);
        const key = await t.eval(([x, y]) => `${__prehistoricRuntime.gridC[y][x]}@${x},${y}`, [x, y]);
        try { await t.until((key) => { window.__prehistoricPixiMap.render(); return !!window.__prehistoricPixiMap.placed.get(key); }, { arg: key, max: 200, chunk: 10, what: key }); } catch { missing.push(key); }
      }
      t.expect.deepEqual(missing, [], "bushes not drawn");
    },
  },
  {
    name: "WebGL map: a bush whose look changes keeps its picture while the new one loads (BUG-050)",
    async run(t) {
      await t.eval(async () => { const { Pacing } = await import("/src/core/Pacing.ts"); Pacing.berriesEndless = false; S.reveal = true; S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      // The bush at (10, 43), resource slot found by its tile; its picture placed first.
      const slot = await t.eval(() => { const e = __prehistoricRuntime.denseState; for (let s = 0; s < 50; s += 1) if (e[9733 + s] === 10 && e[9783 + s] === 43) return s; return -1; });
      await t.eval(() => { S.look(10, 43); S.step(20); });
      const key = await t.eval((slot) => `${__prehistoricRuntime.gridC[43][10]}@10,43`, slot);
      await t.until((key) => !!window.__prehistoricPixiMap.placed.get(key), { arg: key, max: 400, chunk: 10, what: "the bush's picture" });
      // Its look drops to one never shown yet: on the very next frame the bush is still drawn.
      const after = await t.eval(([slot, key]) => {
        const e = __prehistoricRuntime.denseState;
        e[9883 + slot] = 1;
        e[9933 + slot] = 0;
        window.__prehistoricPixiMap.render();
        return !!window.__prehistoricPixiMap.placed.get(key);
      }, [slot, key]);
      t.expect.ok(after, "the bush stays drawn");
    },
  },
  {
    name: "screen walk: walking frames that change, the same as a real walker's; a short hop walks too; a real step at a run does not (BUG-069, BUG-074)",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const id = await t.eval(() => { const chief = T.ui().chief; return T.villagers().find((v) => v.age >= 14 && !v.inside && v.id !== chief).id; });
      const frames = await t.eval(async (id) => {
        const { walkingBody } = await import("/src/render/MapScene.ts");
        const rt = __prehistoricRuntime, e = rt.denseState;
        const before = Array.from(e);
        const key = (b) => JSON.stringify(b.filter((o) => o.op !== "ellipse").map((o) => [o.index, o.x, o.y]));
        const counts = [[22, 0], [-22, 0], [0, 16], [0, -16]].map(([dx, dy]) => { const s = new Set(); for (let ms = 0; ms < 960; ms += 120) s.add(key(walkingBody(rt, id, dx, dy, ms, 960, 120, true))); return s.size; });
        return { counts, restored: Array.from(e).every((v, i) => v === before[i]) };
      }, id);
      t.expect.ok(frames.counts.every((n) => n >= 3), `three or more frames each way (${frames.counts})`);
      t.expect.ok(frames.restored, "the unit's fields put back");
      // A hop of 15 pixels (under a tile), as to a post next to the door: walked, its picture changing.
      const hop = await t.eval(async (id) => {
        const map = window.__prehistoricPixiMap, e = __prehistoricRuntime.denseState;
        map.update();
        e[202 + id] += 15;
        map.update();
        e[202 + id] -= 15;
        const m = map.movers.get(`u${id}`);
        return { walk: !!m.walk };
      }, id);
      t.expect.ok(hop.walk, "a 15 pixel hop is walked");
      await t.page.waitForTimeout(1500);
      await t.eval(() => { __prehistoricPixiMap.update(); });
      // A real run, the fastest walker there is: never taken for a hop.
      const run = await t.eval(async (id) => {
        const map = window.__prehistoricPixiMap, e = __prehistoricRuntime.denseState;
        e[1010 + id] = 5;
        const v = T.villager(id);
        const to = T.freeSpot ? T.freeSpot(v.x + 8, v.y + 2) : [v.x + 8, v.y + 2];
        S.order(id, to[0], to[1]);
        // A real step is at most 11 pixels, running; a rare hop further is walked, that is fine.
        let wrong = 0, ran = 0;
        const start = [e[id], e[101 + id]];
        let was = map.movers.get(`u${id}`);
        let before = was?.to, walking = !!was?.walk;
        for (let i = 0; i < 80; i += 1) {
          e[7777 + id] = 3;
          S.step(1);
          map.update();
          if (e[id] !== start[0] || e[101 + id] !== start[1]) ran += 1;
          const m = map.movers.get(`u${id}`);
          if (m?.walk && !walking && before && Math.abs(m.walk.from.x - before.x) <= 11 && Math.abs(m.to.x - m.walk.from.x) <= 11 && Math.abs(m.to.y - m.walk.from.y) <= 11) wrong += 1;
          before = m?.to;
          walking = !!m?.walk;
        }
        return { wrong, ran };
      }, id);
      t.expect.ok(run.ran > 0, "they ran");
      t.expect.equal(run.wrong, 0, "a real step at a run is not taken for a hop");
    },
  },
  {
    name: "WebGL map: a villager walks into a building and out of it on screen, no jump (BUG-069)",
    async run(t) {
      await startMap11(t);
      const job = await t.eval(() => {
        const hut = T.buildings().find((b) => b.kind === 3);
        const kitchen = S.buildingNear(4, hut.x + 6, hut.y + 1);
        const b = T.building(kitchen);
        const chief = T.ui().chief;
        const id = T.villagers().filter((v) => v.age >= 14 && !v.inside && v.id !== chief).sort((p, q) => Math.abs(p.x - b.x) + Math.abs(p.y - b.y) - Math.abs(q.x - b.x) - Math.abs(q.y - b.y))[0].id;
        S.stock(300);
        if (!S.order(id, b.x + 1, b.y + 1)) throw new Error("kitchen order failed");
        S.look(b.x + 1, b.y + 1);
        return { id, kitchen };
      });
      // The cook leaves the kitchen on their own. Track the actual slot
      // transitions so a quick exit can't fall into the entrance samples.
      const samples = [];
      let entry = -1, exit = -1;
      for (let i = 0; i < 200; i++) {
        await t.page.waitForTimeout(40);
        const frame = await t.eval(({ id, kitchen }) => {
          S.step(1);
          const map = window.__prehistoricPixiMap;
          map.render();
          const m = map.movers.get(`u${id}`), e = __prehistoricRuntime.denseState;
          return {
            x: m ? m.sprite.x - (m.picture?.x ?? 0) : null,
            y: m ? m.sprite.y - (m.picture?.y ?? 0) : null,
            walk: !!m?.walk, drawn: !!m?.picture, picture: m?.sprite.texture.uid,
            inside: e[4646 + id] >= 0 && e[4444 + id] === kitchen,
          };
        }, job);
        samples.push(frame);
        if (entry < 0 && frame.inside) entry = i;
        if (entry >= 0 && !frame.inside && exit < 0) exit = i;
        if (process.env.SHOT && frame.walk && samples.filter((s) => s.walk).length === 12) await t.page.screenshot({ path: process.env.SHOT });
        if (exit >= 0 && !frame.walk && i > exit) break;
      }
      t.expect.ok(entry > 0 && exit > entry, `entered and left kitchen (entry ${entry}, exit ${exit})`);
      const check = (samples, what) => {
        t.expect.ok(samples.some((s) => s.walk && s.drawn), `${what}: a walk on screen, drawn`);
        const walking = new Set(samples.filter((s) => s.walk).map((s) => s.picture));
        t.expect.ok(walking.size >= 2, `${what}: its picture changes along the walk (${walking.size})`);
        let most = 0;
        for (let i = 1; i < samples.length; i += 1) {
          if (samples[i].x === null || samples[i - 1].x === null) continue;
          most = Math.max(most, Math.abs(samples[i].x - samples[i - 1].x), Math.abs(samples[i].y - samples[i - 1].y));
        }
        t.expect.ok(most <= 22, `${what}: no jump between frames (the most: ${Math.round(most)} px)`);
      };
      check(samples.slice(entry - 1, exit), "in");
      check(samples.slice(exit - 1), "out");
    },
  },
  {
    name: "WebGL map: a couple in a hut: hearts, no pieces, the whole hut sways and comes to rest (BUG-070)",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); S.stock(300); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const hut = await t.eval(() => { const chief = T.buildings().find((b) => b.kind === 3); return S.buildingNear(2, chief.x + 6, chief.y + 1); });
      const two = await t.eval(() => { const c = T.ui().chief; return T.villagers().filter((v) => v.age >= 14 && !v.inside && v.id !== c).slice(0, 2).map((v) => v.id); });
      await t.eval(([two, hut]) => { const b = T.building(hut); for (const id of two) S.order(id, b.x, b.y); S.look(b.x, b.y); }, [two, hut]);
      await t.until(([two, hut]) => { const e = __prehistoricRuntime.denseState; return two.some((id) => e[4646 + id] >= 0 && e[4444 + id] === hut); }, { arg: [two, hut], max: 2000, what: "in the hut" });
      const scene = (timer) => t.eval(async ([two, hut, timer]) => {
        const { sceneIn } = await import("/src/render/MapScene.ts");
        const rt = __prehistoricRuntime, g = rt.game, e = rt.denseState;
        const inside = two.filter((id) => e[4646 + id] >= 0 && e[4444 + id] === hut);
        for (const id of inside) e[1313 + id] = timer;
        const r = sceneIn(rt, { column: 0, row: 0, columns: g.mapWidth, rows: g.mapHeight }, true);
        return { inside, swaying: r.swaying, indexes: r.effects.filter((o) => o.op === "effect").map((o) => o.index) };
      }, [two, hut, timer]);
      const on = await scene(2);
      t.expect.ok(on.inside.length > 0 && on.swaying.includes(hut), `the hut sways (${JSON.stringify(on.swaying)})`);
      t.expect.ok(on.indexes.includes(90), "the hearts");
      t.expect.ok(!on.indexes.includes(116), "no piece of the hut");
      const rest = await t.eval((hut) => { const s = __prehistoricPixiMap.placed.get(`b${hut}`).sprite; return [s.x, s.y]; }, hut);
      // The step would put a lone occupant's 2 back to 1: the map drawn with it as a couple has it.
      await t.eval(([two]) => { const e = __prehistoricRuntime.denseState; for (const id of two) if (e[4646 + id] >= 0) e[1313 + id] = 2; __prehistoricPixiMap.update(); }, [two]);
      const angles = [];
      for (let i = 0; i < 8; i += 1) {
        await t.page.waitForTimeout(40);
        angles.push(await t.eval((hut) => { __prehistoricPixiMap.render(); return __prehistoricPixiMap.placed.get(`b${hut}`).sprite.rotation; }, hut));
      }
      t.expect.ok(Math.max(...angles) > 0.005 || Math.min(...angles) < -0.005, `it turns (${angles.map((a) => a.toFixed(3))})`);
      // Its foot stays where it is: the bottom middle of the rotated picture.
      const foot = await t.eval((hut) => { const s = __prehistoricPixiMap.placed.get(`b${hut}`).sprite; const a = s.rotation, w = s.width / 2, h = s.height; return [s.x + w * Math.cos(a) - h * Math.sin(a), s.y + w * Math.sin(a) + h * Math.cos(a), w, h]; }, hut);
      t.expect.ok(Math.abs(foot[0] - (rest[0] + foot[2])) < 3 && Math.abs(foot[1] - (rest[1] + foot[3])) < 3, `the foot stays (${foot} / ${rest})`);
      await t.eval(([two]) => { const e = __prehistoricRuntime.denseState; for (const id of two) if (e[4646 + id] >= 0) e[1313 + id] = 1; __prehistoricPixiMap.update(); __prehistoricPixiMap.render(); }, [two]);
      t.expect.equal(await t.eval((hut) => __prehistoricPixiMap.placed.get(`b${hut}`).sprite.rotation, hut), 0, "at rest again");
      if (process.env.SHOT) await t.page.screenshot({ path: process.env.SHOT });
    },
  },
  {
    name: "WebGL map: touch play's drawing ignores the hidden cursor; a building shows its bar and corners with its panel open; keys keep them (BUG-068)",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); S.stock(300); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const scene = (touch) => t.eval(async (touch) => {
        const { sceneIn, pickedBuilding } = await import("/src/render/MapScene.ts");
        const rt = __prehistoricRuntime, g = rt.game;
        const r = sceneIn(rt, { column: 0, row: 0, columns: g.mapWidth, rows: g.mapHeight }, touch);
        return { barsOn: r.people.filter((p) => p.overlay.some((o) => o.op === "rect")).map((p) => p.id), rects: r.effects.filter((o) => o.op === "rect").length, picked: pickedBuilding(rt, touch), hover: g.hoverUnit };
      }, touch);
      // A healthy villager under the cursor, nobody selected.
      const v = await t.eval(() => { const g = __prehistoricRuntime.game; const c = T.ui().chief; const v = T.villagers().find((v) => v.age >= 14 && !v.inside && v.id !== c && v.hp * 3 > v.maxHp * 2); S.look(v.x, v.y); S.step(25); const u = T.villager(v.id); g.cursorColumn = u.x - g.cameraColumn; g.cursorRow = u.y - g.cameraRow; g.hoverUnit = v.id; return v.id; });
      t.expect.ok((await scene(false)).barsOn.includes(v), "keys: the bar on the villager under the cursor");
      t.expect.ok(!(await scene(true)).barsOn.includes(v), "touch: none");
      // The cursor on a whole building, its panel closed.
      const hut = await t.eval(() => { const b = T.buildings().find((b) => b.kind === 3); const g = __prehistoricRuntime.game; S.look(b.x + 1, b.y + 1); S.step(25); g.cameraBFlag = false; g.hoverUnit = 0; g.cursorColumn = b.x + 1 - g.cameraColumn; g.cursorRow = b.y + 1 - g.cameraRow; return b; });
      t.expect.equal((await scene(false)).picked, hut.id, "keys: the building under the cursor");
      const closed = await scene(true);
      t.expect.equal(closed.picked, 0, "touch: no building picked");
      await t.tapTile(hut.x + 1, hut.y + 1);
      const open = await scene(true);
      t.expect.equal(open.picked, hut.id, "touch: its panel open, picked");
      t.expect.ok(open.rects > closed.rects, `touch: its health bar with the panel open (${closed.rects} -> ${open.rects})`);
    },
  },
  {
    name: "WebGL map: builders on a site are drawn over its picture (BUG-049, BUG-055)",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); S.stock(300); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const site = await t.eval(() => {
        const hut = T.buildings().find((b) => b.kind === 3);
        const id = S.siteNear(6, hut.x + 6, hut.y + 1);
        const b = T.building(id);
        for (const w of [2, 3]) S.order(w, b.x + 1, b.y + 1);
        S.look(b.x + 1, b.y + 1);
        S.step(300);
        return id;
      });
      await t.until((id) => !!window.__prehistoricPixiMap.placed.get(`b${id}`), { arg: site, max: 400, chunk: 10, what: "the site's picture" });
      const z = await t.eval((id) => { const map = window.__prehistoricPixiMap; return { site: map.placed.get(`b${id}`).sprite.zIndex, builders: ["u2", "u3"].map((k) => map.movers.get(k)?.sprite.zIndex ?? -1) }; }, site);
      t.expect.ok(z.builders.every((b) => b > z.site), `builders over the site (${JSON.stringify(z)})`);
    },
  },
  {
    name: "WebGL map: ground, objects and people drawn where the game has them, after a drag too",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const hut = await t.eval(() => { const hut = T.buildings().find((b) => b.kind === 3); S.animal(2, hut.x + 3, hut.y + 4); S.enemy(hut.x - 4, hut.y + 5); S.look(hut.x, hut.y); S.step(200); return hut; });
      for (const look of [[0, 0], [9, 7]]) {
        await t.eval(([x, y]) => { S.look(x, y); S.step(20); }, [hut.x + look[0], hut.y + look[1]]);
        const state = await t.eval(() => {
          const rt = window.__prehistoricRuntime; const g = rt.game; const map = window.__prehistoricPixiMap;
          const screen = window.__prehistoricScreen;
          const r = screen.viewRect();
          const people = [];
          for (let y = Math.ceil(r.row); y < Math.floor(r.row + r.rows); y += 1) for (let x = Math.ceil(r.column); x < Math.floor(r.column + r.columns); x += 1) {
            const v = rt.gridC[y]?.[x] ?? 0;
            if (v >= 1 && v <= 122) people.push(v <= 100 ? `u${v}` : `a${v - 101}`);
          }
          const ground = [];
          for (let y = Math.ceil(r.row) + 2; y < Math.floor(r.row + r.rows) - 1; y += 3) for (let x = Math.ceil(r.column) + 1; x < Math.floor(r.column + r.columns) - 1; x += 3) if (y < g.mapHeight && x < g.mapWidth) ground.push([x, y]);
          return { people, movers: [...map.movers.keys()], objects: map.placed.size, ground };
        });
        t.expect.ok(state.objects >= 50, `objects on the map (${state.objects})`);
        t.expect.ok(state.people.length >= 3 && state.people.every((p) => state.movers.includes(p)), `each person and animal in view has its sprite (${state.people} / ${state.movers})`);
        const light = await tiles(t, state.ground);
        t.expect.ok(light.every((b) => b > 20), `every tile in view is drawn (darkest ${Math.min(...light).toFixed(0)})`);
      }
    },
  },
  {
    name: "WebGL map: fog -- unexplored black, explored shaded, in sight clear; the map's border",
    async run(t) {
      await t.eval(() => { S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      await t.eval(() => { const hut = T.buildings().find((b) => b.kind === 3); S.look(Math.max(0, hut.x - 12), hut.y); S.step(20); });
      const sample = await t.eval(() => {
        const rt = window.__prehistoricRuntime; const g = rt.game; const r = window.__prehistoricScreen.viewRect();
        const fog = (x, y) => rt.occupancyClass(Math.max(0, Math.min(g.mapWidth - 1, x)), Math.max(0, Math.min(g.mapHeight - 1, y)));
        const out = { 0: [], 2: [], border: [] };
        for (let y = Math.ceil(r.row) + 1; y < Math.floor(r.row + r.rows) - 1; y += 1) for (let x = Math.ceil(r.column) + 1; x < Math.floor(r.column + r.columns) - 1; x += 1) {
          const level = fog(x, y);
          // Only tiles whose neighbours share their fog (its edges are smoothed over a tile).
          if (![[-1, 0], [1, 0], [0, -1], [0, 1]].every(([dx, dy]) => fog(x + dx, y + dy) === level)) continue;
          if (x < 0) { if (level !== 1) out.border.push([x, y, level]); } else if (level !== 1) out[level].push([x, y]);
        }
        return out;
      });
      t.expect.ok(sample[0].length >= 20 && sample[2].length >= 20 && sample.border.length >= 5, `tiles to look at (${sample[0].length} / ${sample[2].length} / ${sample.border.length})`);
      const clear = await tiles(t, sample[0]);
      const dark = await tiles(t, sample[2]);
      const border = await tiles(t, sample.border.map(([x, y]) => [x, y]));
      t.expect.ok(dark.every((b) => b < 3), `unexplored is black (brightest ${Math.max(...dark).toFixed(1)})`);
      t.expect.ok(clear.filter((b) => b > 20).length >= clear.length * 0.95, "in sight is clear");
      t.expect.ok(border.every((b, i) => (sample.border[i][2] === 0 ? b > 20 : b < 3)), "the border: its scenery, under its edge tile's fog");
      // A tile seen and then out of sight: shaded, darker than in sight but not black.
      const seen = await t.eval(() => { const rt = window.__prehistoricRuntime; const g = rt.game; for (let y = 0; y < g.mapHeight; y += 1) for (let x = 1; x < g.mapWidth - 1; x += 1) if ([x - 1, x, x + 1].every((c) => rt.occupancyClass(c, y) === 1) && rt.occupancyClass(x, y - 1) === 1 && rt.occupancyClass(x, y + 1) === 1) return [x, y]; return null; });
      if (seen) {
        await t.eval(([x, y]) => { S.look(x, y); S.step(5); }, seen);
        const [b] = await tiles(t, [seen]);
        t.expect.ok(b > 3, `explored out of sight is shaded, not black (${b.toFixed(1)})`);
      }
    },
  },
  {
    name: "WebGL map: a story over the map keeps the true fog (BUG-030)",
    async run(t) {
      await t.eval(() => { S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      // A scene (s:Z without j:Z): the original draws every tile in sight (f.u()); the picture does not.
      const fog = await t.eval(() => {
        const rt = window.__prehistoricRuntime; const g = rt.game; const map = window.__prehistoricPixiMap;
        g.cameraSFlag = true; g.jSceneFlag = false;
        map.update();
        const M = 4; // render/MapMargin.ts's MARGIN_TILES
        const width = g.mapWidth + 2 * M;
        let dark = 0; let wrong = 0;
        for (let y = 0; y < g.mapHeight; y += 1) for (let x = 0; x < g.mapWidth; x += 1) {
          const level = rt.occupancyClass(x, y);
          if (level === 2) dark += 1;
          if (map.fog.classes[(y + M) * width + x + M] !== level) wrong += 1;
        }
        const hidden = [...map.movers.keys()].filter((key) => { const id = key[0] === "u" ? Number(key.slice(1)) : 101 + Number(key.slice(1)); for (let y = 0; y < g.mapHeight; y += 1) { const x = rt.gridC[y]?.indexOf(id) ?? -1; if (x >= 0) return rt.occupancyClass(x, y) !== 0; } return false; });
        g.cameraSFlag = false;
        return { dark, wrong, hidden: hidden.length };
      });
      t.expect.ok(fog.dark > 50, `unexplored tiles to look at (${fog.dark})`);
      t.expect.equal(fog.wrong, 0, "the fog layer is the true fog");
      t.expect.equal(fog.hidden, 0, "no person or animal out of sight is drawn");
    },
  },
  {
    name: "WebGL map: the box select's green frame",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); const hut = T.buildings().find((b) => b.kind === 3); S.look(hut.x, hut.y + 3); S.step(10); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const box = await t.eval(() => {
        const g = window.__prehistoricRuntime.game;
        g.boxSelecting = true; g.boxAnchorColumn = g.cameraColumn + 2; g.boxAnchorRow = g.cameraRow + 2;
        __prehistoricRuntime.touchMap.boxEnd = { x: g.boxAnchorColumn + 2, y: g.boxAnchorRow + 2 };
        S.step(1);
        const map = window.__prehistoricPixiMap;
        const green = map.box.children[4];
        const shown = map.box.visible;
        g.boxSelecting = false; S.step(1);
        return { shown, x: green.x, y: green.y, w: green.width, anchor: [g.boxAnchorColumn, g.boxAnchorRow], hidden: !map.box.visible };
      });
      t.expect.ok(box.shown && box.hidden, "shown while box selecting, gone after");
      t.expect.deepEqual([box.x, box.y, box.w], [box.anchor[0] * 22, box.anchor[1] * 16, 3 * 22 + 1], "from the anchor tile, three tiles wide");
    },
  },
  {
    name: "WebGL map: the chief's hut's corners on its picture, its fire on the campfire (BUG-026, BUG-027)",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      await t.eval(() => {
        const hut = T.buildings().find((b) => b.kind === 3);
        S.look(hut.x + 1, hut.y + 1);
        S.step(20);
        __prehistoricRuntime.game.cameraBFlag = false;
        return hut;
      });
      // Touch play: the corners are on the building whose panel is open (BUG-068).
      const camp = await t.eval(() => T.buildings().find((b) => b.kind === 3));
      await t.tapTile(camp.x + 1, camp.y + 1);
      // The HD pictures load on first use: a few steps until the hut's and its corners' are there.
      await t.until(() => { const map = window.__prehistoricPixiMap; map.update(); return map.placed.has("b1") && map.effectSprites.slice(0, 4).every((s) => s.visible); }, { max: 200, chunk: 5, what: "the hut's picture and corners" });
      const seen = await t.eval(() => {
        const hut = T.buildings().find((b) => b.kind === 3);
        const map = window.__prehistoricPixiMap;
        map.update();
        const picture = map.placed.get(`b${hut.id}`).sprite;
        const box = (s) => [s.x, s.y, s.x + s.width, s.y + s.height];
        return { picture: box(picture), effects: map.effectSprites.filter((s) => s.visible).map(box), footprint: [hut.x * 22, hut.y * 16] };
      });
      const [left, top, right, bottom] = seen.picture;
      // The HD picture is the original's placement preview: it reaches the footprint's bottom.
      t.expect.ok(Math.abs(bottom - (seen.footprint[1] + 64)) <= 1, `the picture down to the footprint's bottom (${bottom})`);
      const corners = seen.effects.slice(0, 4);
      const near = (a, b) => Math.abs(a - b) <= 12;
      t.expect.ok(near(corners[0][0], left) && near(corners[0][1], top) && near(corners[3][2], right) && near(corners[3][3], bottom), `the corners around the picture (${JSON.stringify(corners)} / ${seen.picture})`);
      const inside = seen.effects.slice(4).filter(([x0, y0, x1, y1]) => x0 >= left && x1 <= right && y0 >= top + (bottom - top) / 2 && y1 <= bottom);
      t.expect.ok(inside.length >= 1, "its fire inside the lower half of its picture");
    },
  },
  {
    name: "WebGL map: drawing the people and effects writes no game state",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const same = await t.eval(() => {
        const rt = window.__prehistoricRuntime;
        const hut = T.buildings().find((b) => b.kind === 3);
        S.animal(2, hut.x + 3, hut.y + 4); S.enemy(hut.x - 4, hut.y + 5); S.look(hut.x, hut.y); S.step(100);
        const state = () => JSON.stringify([Array.from(rt.denseState), rt.gridC.map((r) => Array.from(r)), Object.entries(rt.game).filter(([, v]) => typeof v !== "object"), Array.from(rt.mainArrays.aShort[0])]);
        const before = state();
        window.__prehistoricPixiMap.update();
        return before === state();
      });
      t.expect.ok(same, "the game state is as it was");
    },
  },
  {
    name: "WebGL map: every map's ground is in the ground atlas (hd/catalog.json)",
    async run(t) {
      const missing = new Set();
      for (let q = 0; q <= 11; q += 1) {
        await t.eval((q) => { S.enter(q); S.step(3); }, q);
        await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
        const keys = await t.eval(async () => {
          const rt = __prehistoricRuntime;
          const map = window.__prehistoricPixiMap;
          const { drawLegacyMapMarkerPieces } = await import("/src/render/LegacyMapMarkerDispatch.ts");
          const catalog = await (await fetch("/hd/catalog.json")).json();
          const out = new Set();
          for (let row = 0; row < rt.game.mapHeight; row += 1) for (let column = 0; column < rt.game.mapWidth; column += 1) {
            const tile = rt.gridB[row][column] & 0xff;
            if (tile < 175) out.add(`t${tile}`);
            const marker = map.marker(column, row);
            if (marker === 0) continue;
            const r = map.dispatch(marker, column, row);
            const prefix = map.picture(marker, r) ? "b" : "f";
            drawLegacyMapMarkerPieces(r, column, row, rt.packedData.shortTables, rt.packedData.byteTables, (record) => out.add(`${prefix}${record}`));
          }
          return [...out].filter((key) => !(key in catalog.ground));
        });
        for (const key of keys) missing.add(`${q}:${key}`);
      }
      t.expect.deepEqual([...missing], [], "no ground piece missing");
    },
  },
  {
    name: "WebGL map: an animal facing left is its HD frame mirrored (BUG-032)",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const placed = await t.eval(() => { const hut = T.buildings().find((b) => b.kind === 3); const slot = S.animal(2, hut.x + 3, hut.y + 4); S.look(hut.x + 3, hut.y + 4); S.step(5); return slot; });
      // Facing right (direction 1) and left (direction 4), the same frame: the picture each draws.
      const read = (direction) => t.eval(async ([direction, slot]) => {
        const rt = __prehistoricRuntime;
        const map = window.__prehistoricPixiMap;
        rt.denseState[9491 + slot] = direction;
        for (let i = 0; i < 50; i += 1) { map.update(); const m = map.movers.get(`a${slot}`); if (m?.picture) break; await new Promise((r) => setTimeout(r, 50)); }
        const source = map.movers.get(`a${slot}`).picture.texture.source.resource;
        const c = document.createElement("canvas");
        c.width = source.width; c.height = source.height;
        const x = c.getContext("2d", { willReadFrequently: true });
        x.drawImage(source, 0, 0);
        return { width: c.width, height: c.height, alpha: Array.from(x.getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4 === 3)) };
      }, [direction, placed]);
      const right = await read(1);
      const left = await read(4);
      t.expect.deepEqual([left.width, left.height], [right.width, right.height], "the same size");
      let same = 0;
      for (let y = 0; y < right.height; y += 1) for (let x = 0; x < right.width; x += 1) {
        if ((right.alpha[y * right.width + x] > 0) === (left.alpha[y * right.width + (right.width - 1 - x)] > 0)) same += 1;
      }
      t.expect.ok(same / (right.width * right.height) > 0.98, `mirrored (${(same / (right.width * right.height) * 100).toFixed(1)}% of the pixels)`);
    },
  },
  {
    name: "WebGL map: a map object without ground of its own (the bones) stands on its neighbour's ground (BUG-033)",
    async run(t) {
      await startMap11(t);
      const bones = await t.eval(() => {
        const rt = __prehistoricRuntime;
        for (let r = 1; r < rt.game.mapHeight - 1; r += 1) for (let c = 1; c < rt.game.mapWidth - 1; c += 1) if ((rt.gridB[r][c] & 255) === 178) { S.look(c, r); S.step(10); return [c, r]; }
        return null;
      });
      t.expect.ok(bones, "bones on map 11");
      await waitForMapFrame(t);
      // The tile's top-left corner (the bones lie in its middle): ground, not the black under the map.
      const dark = await t.eval(([c, r]) => {
        const screen = window.__prehistoricScreen;
        const map = window.__prehistoricPixiMap;
        map.update(); map.render();
        const pixi = document.querySelector("canvas.pixi-map");
        const copy = document.createElement("canvas");
        copy.width = screen.element.width; copy.height = screen.element.height;
        const x = copy.getContext("2d", { willReadFrequently: true });
        x.drawImage(pixi, 0, 0, copy.width, copy.height);
        const dpr = window.devicePixelRatio || 1;
        const k = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x;
        const p = screen.tileToCss(c, r);
        const d = x.getImageData(Math.round((p.x + k * 0.05) * dpr), Math.round((p.y + k * 0.05) * dpr), Math.max(1, Math.round(k * 0.15 * dpr)), Math.max(1, Math.round(k * 0.1 * dpr))).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
        return sum / (d.length / 4) / 3;
      }, bones);
      t.expect.ok(dark > 30, `the bones' tile has ground under it (brightness ${dark.toFixed(0)})`);
    },
  },
  {
    name: "a hurt villager walking into a kitchen: the health bar stays over the figure (BUG-082)",
    async run(t) {
      await t.eval(() => { S.enter(11); S.step(3); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const i = await t.eval(async () => {
        const e = __prehistoricRuntime.denseState, chief = T.ui().chief, hut = T.buildings().find((b) => b.kind === 3);
        const v = T.villagers().find((v) => v.age >= 14 && !v.inside && v.id !== chief), b = T.building(S.buildingNear(4, hut.x + 6, hut.y + 1));
        const { UNIT_HP, UNIT_MAX_HP } = await import("/src/core/DenseLayout.ts");
        e[UNIT_HP + v.id] = Math.max(1, Math.floor((e[UNIT_MAX_HP + v.id] || 20) / 4));
        S.look(b.x, b.y); S.step(20); __prehistoricRuntime.game.cameraBFlag = false;
        S.order(v.id, b.x + 1, b.y + 1);
        return { id: v.id, b };
      });
      await t.until((i) => { const v = T.villager(i.id); return Math.max(Math.abs(v.x - i.b.x), Math.abs(v.y - i.b.y)) <= 3; }, { arg: i, max: 3000, chunk: 2, what: "next to the kitchen" });
      await t.eval((i) => {
        const map = __prehistoricPixiMap; __prehistoricRuntime.game.cameraBFlag = false;
        window.__bar = []; const t0 = performance.now();
        const look = () => {
          const m = map.movers.get(`u${i.id}`);
          if (m?.walk && m.picture) { const x = m.sprite.x - m.picture.x, y = m.sprite.y - m.picture.y; const r = map.marks.filter((s) => s.visible && s.tint !== 0xffffff && Math.abs(s.x - x) < 60 && Math.abs(s.y - y) < 60).pop(); if (r) window.__bar.push([r.x - x, r.y - y]); }
          if (performance.now() - t0 < 5000) requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
        window.__ticking = setInterval(() => S.step(1), 120);
      }, i);
      await t.page.waitForTimeout(5200);
      const bar = await t.eval(() => { clearInterval(window.__ticking); return window.__bar; });
      t.expect.ok(bar.length >= 5, `frames walking with a bar (${bar.length})`);
      const spread = (n) => Math.max(...bar.map((b) => b[n])) - Math.min(...bar.map((b) => b[n]));
      t.expect.ok(spread(0) <= 6 && spread(1) <= 6, `the bar keeps its place over them (x ${spread(0).toFixed(1)}, y ${spread(1).toFixed(1)})`);
    },
  },
  {
    name: "a builder pouring materials on a kitchen's site: the walk to the spot does not hide the pouring (BUG-079)",
    async run(t) {
      await t.eval(() => { S.enter(11); S.step(3); S.stock(300); });
      await t.until(() => window.__prehistoricPixiMap.chunks?.length > 0, { max: 400, chunk: 10, what: "the WebGL map" });
      const i = await t.eval(() => { const chief = T.ui().chief, hut = T.buildings().find((b) => b.kind === 3); const v = T.villagers().find((v) => v.age >= 14 && !v.inside && v.id !== chief); const site = S.siteNear(4, hut.x + 8, hut.y + 3); const b = T.building(site); S.look(b.x, b.y); S.step(20); __prehistoricRuntime.game.cameraBFlag = false; S.order(v.id, b.x + 1, b.y + 1); return { id: v.id, b }; });
      await t.until((i) => { const v = T.villager(i.id); return Math.max(Math.abs(v.x - i.b.x - 2), Math.abs(v.y - i.b.y)) <= 4; }, { arg: i, max: 3000, chunk: 2, what: "near the site" });
      await t.eval((i) => {
        const map = __prehistoricPixiMap, e = __prehistoricRuntime.denseState;
        window.__pour = { frames: 0, walking: 0 }; const t0 = performance.now();
        const look = () => { if (e[2828 + i.id] === 76 && e[2929 + i.id] < 0) { window.__pour.frames += 1; if (map.movers.get(`u${i.id}`)?.walk) window.__pour.walking += 1; } if (performance.now() - t0 < 12000) requestAnimationFrame(look); };
        requestAnimationFrame(look);
        window.__ticking = setInterval(() => S.step(1), 120);
      }, i);
      await t.page.waitForTimeout(12200);
      const pour = await t.eval(() => { clearInterval(window.__ticking); return window.__pour; });
      t.expect.ok(pour.frames >= 20, `frames pouring (${pour.frames})`);
      t.expect.ok(pour.walking <= pour.frames * 0.15, `shown pouring, not walking (${pour.walking} of ${pour.frames} covered)`);
    },
  },
  {
    name: "WebGL map: a fishing spot beside a shore tile stands on water, no patch of grass (BUG-084)",
    async run(t) {
      await startMap11(t);
      // PLOT OF LAND's fish at (62, 27): its left neighbour (tile 38) is half grass.
      t.expect.deepEqual(await t.eval(() => [__prehistoricRuntime.gridB[27][62] & 0xff, __prehistoricRuntime.gridB[27][61] & 0xff]), [179, 38], "a fish beside a shore tile");
      await t.eval(() => { S.look(62, 27); S.step(20); __prehistoricRuntime.game.cameraBFlag = false; });
      await waitForMapFrame(t);
      const box = await t.eval(() => { const s = __prehistoricScreen; const b = s.element.getBoundingClientRect(); const p = s.tileToCss(62, 27), q = s.tileToCss(63, 28); return { x: b.left + p.x, y: b.top + p.y, width: q.x - p.x, height: q.y - p.y }; });
      const png = (await t.page.screenshot({ clip: box })).toString("base64");
      const corners = await t.eval(async (png) => {
        const image = new Image(); image.src = `data:image/png;base64,${png}`; await image.decode();
        const c = document.createElement("canvas"); c.width = image.width; c.height = image.height; const g = c.getContext("2d"); g.drawImage(image, 0, 0);
        return [[2, 2], [image.width - 3, 2], [2, image.height - 3], [image.width - 3, image.height - 3]].map(([x, y]) => Array.from(g.getImageData(x, y, 1, 1).data).slice(0, 3));
      }, png);
      for (const [r, g, b] of corners) t.expect.ok(b > g && b > r, `water at the tile's corner (rgb ${r},${g},${b})`);
    },
  },
];
