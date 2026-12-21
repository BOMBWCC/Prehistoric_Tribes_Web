// The actual WebGL sprite pool can change order between two frames, even when
// the scene's draw commands are correct.
export default [
  {
    dpr: 3,
    name: "BUG-068: an unselected villager at 1 HP has a visible fill, including after sprite reuse",
    async run(t) {
      await t.eval(() => { S.reveal = true; S.enter(11); });
      await t.until(() => __prehistoricPixiMap.chunks?.length > 0, { chunk: 10 });
      const result = await t.eval(async () => {
        const { UNIT_HP, UNIT_MAX_HP } = await import("/src/core/DenseLayout.ts");
        const { sceneIn } = await import("/src/render/MapScene.ts");
        const rt = __prehistoricRuntime, g = rt.game, map = __prehistoricPixiMap;
        const id = T.villagers().find(v => !v.inside && v.age >= 14 && v.id !== T.ui().chief).id;
        const person = () => sceneIn(rt, { column: 0, row: 0, columns: g.mapWidth, rows: g.mapHeight }, true).people.find(p => p.id === id && p.kind === 29);
        const v = T.villager(id);
        S.look(v.x, v.y); S.step(20);
        const e = rt.denseState;
        e[UNIT_HP + id] = e[UNIT_MAX_HP + id];
        g.hoverUnit = id;
        const healthy = person().overlay.filter(o => o.op === "rect").length;
        e[UNIT_HP + id] = 1;
        const p = person();
        const bar = p.overlay.filter(o => o.op === "rect");
        // Simulate a prior frame where slot 0 belonged to a lower figure.
        const near = { ...p, overlay: bar.slice(0, 1) };
        const far = { ...p, key: "other", at: { ...p.at, y: p.at.y - 32 }, overlay: bar.slice(1) };
        map.drawMovers([near, far], true);
        map.objects.sortChildren();
        map.drawMovers([{ ...p, overlay: bar }], true);
        map.objects.sortChildren();
        const layers = map.marks.slice(0, 3).map(s => map.objects.children.indexOf(s));
        map.render();
        const bounds = map.marks[2].getBounds();
        const rect = map.app.canvas.getBoundingClientRect();
        const clip = { x: Math.floor(rect.left + bounds.x) - 2, y: Math.floor(rect.top + bounds.y) - 2, width: 10, height: 10 };
        return { healthy, width: bar[2]?.width, layers, mode: g.barMode, clip, color: g.healthBarColorTable[0] };
      });
      // Verify that the actual mobile WebGL frame contains the red fill.
      const png = (await t.page.screenshot({ clip: result.clip })).toString("base64");
      const filled = await t.eval(async ([png, color]) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
        for (let i = 0; i < pixels.length; i += 4) {
          if (((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]) === color) return true;
        }
        return false;
      }, [png, result.color]);
      if (process.env.SHOT) {
        await t.eval(() => {
          document.querySelector("pre[aria-label]")?.remove();
          __prehistoricPixiMap.update();
          __prehistoricPixiMap.render();
        });
        await t.page.screenshot({ path: process.env.SHOT });
      }
      t.expect.ok(filled, `red at 1 HP: ${JSON.stringify(result)}`);
      t.expect.equal(result.mode, 0);
      t.expect.equal(result.healthy, 0);
      t.expect.ok(result.width >= 1 && result.layers[0] < result.layers[1] && result.layers[1] < result.layers[2], JSON.stringify(result));
    },
  },
  {
    name: "direct tap: a stale hover and old cursor cannot select a neighbour or redirect an order",
    async run(t) {
      const result = await t.eval(() => {
        S.enter(11);
        S.reveal = true;
        const rt = __prehistoricRuntime, g = rt.game, sc = __prehistoricScreen;
        const id = T.villagers().find(v => !v.inside && v.age >= 14 && v.id !== T.ui().chief).id;
        S.look(...S.where(id)); S.step(20);
        g.cameraBFlag = false;
        const [x, y] = S.where(id);
        const point = sc.element.getBoundingClientRect();
        const scale = (sc.tileToCss(1, 0).x - sc.tileToCss(0, 0).x) / 22;
        const tap = (x, y) => {
          const tile = sc.tileToCss(x, y);
          for (const type of ["pointerdown", "pointerup"]) sc.element.dispatchEvent(new PointerEvent(type, {
            pointerId: 3, bubbles: true, clientX: point.left + tile.x + 11 * scale, clientY: point.top + tile.y + 8 * scale,
          }));
        };
        let dest;
        for (let dx = 3; dx < 9; dx++) if (T.cell(x + dx, y + 2) === 0) { dest = [x + dx, y + 2]; break; }
        if (!dest) throw Error("no empty tile");
        g.cursorColumn = 0; g.cursorRow = 0; g.hoverUnit = T.ui().chief;
        tap(...dest); tap(...dest);
        const empty = g.barMode;
        tap(x, y);
        const selected = g.selectedId;
        g.hoverUnit = 55;
        tap(...dest);
        const v = T.villager(id);
        const cursor = [g.cursorColumn, g.cursorRow];
        S.step(3);
        return { id, empty, dest, selected, cursor, target: [v.targetX, v.targetY], hover: g.hoverUnit };
      });
      t.expect.equal(result.empty, 0);
      t.expect.equal(result.selected, result.id);
      t.expect.deepEqual(result.target, result.dest);
      t.expect.deepEqual(result.cursor, [0, 0]);
      t.expect.equal(result.hover, 0);
    },
  },
];
