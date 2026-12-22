// Does a villager keep their job through the things that interrupt it, and go back to it (BUG-075)?
// Each case: a builder, a gatherer and a cook at work, the interruption, then their job (its hat,
// dense 2222 = t41[6464]) and whether they are at it again.

/** The village: huts, store, kitchen with a cook of its own, a site. */
async function stage(t, prof) {
  return t.eval((prof) => {
    S.reveal = true; S.enter(11); S.step(3);
    const rt = __prehistoricRuntime, e = rt.denseState, row = rt.mainArrays.aShort[0], g = rt.game;
    const c = T.buildings().find((b) => b.kind === 3);
    S.buildingNear(2, c.x + 6, c.y + 1);
    const store = S.buildingNear(6, c.x + 1, c.y + 10);
    const kitchen = S.buildingNear(4, c.x + 12, c.y + 1);
    const site = S.siteNear(1, c.x + 12, c.y + 14);
    const chief = T.ui().chief;
    const people = T.villagers().filter((v) => v.age >= 14 && v.id !== chief).map((v) => v.id);
    const [id, other] = people;
    const K = T.building(kitchen), B = T.building(site);
    const keep = window.__keep = () => {
      rt.subsystemArrays.bAQ = 2 ** 30;
      row[0] = 500; row[1] = 500; row[2] = 900; row[3] = 900;
      if (!window.__courting) row[18] = 0;
    };
    window.__run = (n, stop) => { for (let i = 0; i < n; i += 1) { keep(); S.step(1); if (stop?.()) return i + 1; } return -1; };
    keep();
    if (prof === "gatherer") { const v = T.villager(id); const tree = T.nearest(v.x, v.y, [-124]); S.order(id, tree[0], tree[1]); }
    else { const to = prof === "cook" ? K : B; S.order(id, to.x + 1, to.y + 1); }
    S.step(5);
    if (prof !== "cook") { S.order(other, K.x + 1, K.y + 1); S.step(5); }
    window.__site = site;
    const working = { builder: () => e[4646 + id] >= 0 && e[8749 + e[4444 + id]] >= 12, cook: () => e[4444 + id] === kitchen && e[4646 + id] >= 0, gatherer: () => e[3636 + id] > 0 }[prof];
    window.__working = working;
    window.__look = () => { const i = id; return { type: e[2828 + i], job: e[6464 + i], hat: e[2222 + i], in: e[4646 + i] >= 0 ? e[4444 + i] : 0, x: e[i], y: e[101 + i] }; };
    __run(1500, working);
    // Past the map's start for needs, or hunger and tiredness do not fall.
    if (g.missionFrame <= T.needsStart()) g.missionFrame = T.needsStart() + 1;
    return { prof, id, other, site, kitchen, store, hut: T.buildings().find((b) => b.kind === 2).id, working: working(), before: __look() };
  }, prof);
}

/** After the interruption: run on, note job changes; is the job there, are they at it again? */
const after = (t, s, ticks = 2500) => t.eval(([id, ticks]) => {
  const e = __prehistoricRuntime.denseState;
  const c = T.buildings().find((b) => b.kind === 3);
  const jobs = [e[6464 + id]];
  const seen = [];
  const visited = {}; // building kind: ticks inside (2 a hut, 4 the kitchen)
  let last = -1;
  let back = -1;
  for (let i = 0; i < ticks; i += 1) {
    __keep();
    S.step(1);
    if (e[1919 + id] <= 0) return { died: i, jobs: jobs.join(">") };
    if (e[6464 + id] !== jobs.at(-1)) jobs.push(e[6464 + id]);
    if (e[2828 + id] !== last) { last = e[2828 + id]; seen.push(last); if (seen.length > 14) seen.shift(); }
    if (i > 60 && __working()) back = i;
    if (e[4646 + id] >= 0) visited[e[8749 + e[4444 + id]]] = (visited[e[8749 + e[4444 + id]]] ?? 0) + 1;
  }
  // Any site they have put up behind them: a new one, and a builder goes (not for the others).
  if (!T.building(__site)?.site && !__working()) {
    window.__site = S.siteNear(5, c.x - 8, c.y + 12);
    for (let i = 0; i < 800 && back < 0; i += 1) { __keep(); S.step(1); if (__working()) back = i; }
  }
  return { jobs: jobs.join(">"), back, visited, end: __look() };
}, [s.id, ticks]);

const sanctuary = (t, s) => t.eval(({ id, other }) => {
  const camp = T.buildings().find((b) => b.kind === 3);
  const shrine = T.building(S.buildingNear(8, camp.x + 10, camp.y + 9));
  const caster = T.villagers().find((v) => v.id !== id && v.id !== other && v.id !== T.ui().chief && v.age >= 14 && !v.inside);
  if (!shrine || !caster) throw new Error("missing sanctuary or available shaman");
  return { shrine, caster: caster.id };
}, s);

const command = async (t, label) => {
  if (await t.visible(".hud-sheet-close")) await t.tap(".hud-sheet-close", 5);
  await t.tap(".hud-cmd", 2);
  await t.tap(`.hud-cmd-item[data-ui-label="${label}"]`, 25);
};

// A worker may be inside a building. Tap open ground and check the flag before
// confirming, so a blocked tile can't masquerade as a failed order (BUG-078).
const groupOrder = (order, cancel, active) => async (t, s) => {
  await t.eval((id) => {
    const v = T.villager(id);
    S.look(v.x, v.y);
    __run(25);
    __prehistoricRuntime.game.cameraBFlag = false;
  }, s.id);
  await command(t, order);
  const point = await t.eval(() => {
    const rt = __prehistoricRuntime, sc = __prehistoricScreen;
    const [cx, cy] = sc.centreTile();
    const box = sc.element.getBoundingClientRect();
    const k = sc.tileToCss(1, 1).x - sc.tileToCss(0, 0).x;
    for (let dy = 2; dy <= 6; dy++) for (let dx = -3; dx <= 3; dx++) {
      const x = cx + dx, y = cy + dy;
      if (rt.gridC[y]?.[x] !== 0 || rt.occupancyClass(x, y) !== 0) continue;
      const at = sc.tileToCss(x, y);
      const px = box.left + at.x + k / 2, py = box.top + at.y + k / 2;
      if (document.elementFromPoint(px, py) === sc.element) return { x, y, px, py };
    }
    return null;
  });
  t.expect.ok(point, "open ground near the worker");
  await t.page.touchscreen.tap(point.px, point.py);
  await t.step(2);
  const tile = { x: point.x, y: point.y };
  t.expect.deepEqual(await t.eval(() => __prehistoricRuntime.touchMap.preview), tile, `${order} preview`);
  t.expect.ok(await t.visible(".hud-place:not(.blocked)"), `${order} can be confirmed at ${tile.x},${tile.y}`);
  await t.tap(".hud-place", 25);
  t.expect.ok(await t.eval((key) => __prehistoricRuntime.game[key], active), `${order} on`);
  t.expect.deepEqual(await t.eval(() => [...__prehistoricRuntime.game.outerLoopRowEndMarker].slice(0, 2)), [tile.x, tile.y], "flag on tapped tile");
  await t.eval(() => __run(400));
  await command(t, cancel);
  t.expect.ok(!(await t.eval((key) => __prehistoricRuntime.game[key], active)), cancel);
};

const CASES = {
  arms: groupOrder("orders.callToArms", "orders.backToWork", "callToArmsActive"),
  rally: groupOrder("orders.formUp", "orders.disband", "formUpActive"),
  enemy: async (t, s) => {
    const enemy = await t.eval((id) => {
      const v = T.villager(id);
      return S.enemy(v.x + 4, v.y + 3);
    }, s.id);
    t.expect.ok(enemy > 0, "an enemy arrived");
    // Let the game handle retreat and death. Zeroing HP after 500 ticks can free a unit ID
    // while the enemy is still on their own building's worker list (BUG-107).
    await t.eval(() => __run(500));
  },
  // The real choice of a new chief, when they stand on the map (a worker at a post cannot be tapped).
  chief: async (t, s) => {
    await t.tap(".hud-sheet-close", 5).catch(() => {});
    if (s.prof === "cook") {
      // Wait until the cook leaves for rest. Dismissing them via their panel would end their job.
      await t.eval((id) => {
        __run(120, () => __look().hat === 9);
        __prehistoricRuntime.denseState[2121 + id] = 5;
        __run(1500, () => !T.villager(id).inside);
      }, s.id);
    }
    const old = await t.eval(() => T.ui().chief);
    await t.eval((old) => S.set(old, { AGE: 99 }), old);
    await t.until(() => { __keep(); return T.ui().choosingChief; }, { max: 8000, chunk: 100, what: "choosing a new chief" });
    for (let i = 0; i < 40 && !(await t.visible(".hud-prompt")); i += 1) {
      if (await t.visible(".story-hud")) await t.page.evaluate(() => document.querySelector(".story-hud").click());
      await t.step(20);
    }
    await t.until((id) => !T.villager(id).inside, { arg: s.id, max: 2500, chunk: 1, what: "candidate on the map" });
    const point = await t.eval((id) => {
      const sc = __prehistoricScreen, e = __prehistoricRuntime.denseState;
      const [x, y] = S.where(id);
      S.look(x, y);
      const rect = sc.element.getBoundingClientRect(), p = sc.tileToCss(x, y);
      const scale = sc.viewTransform().cssPerGame;
      return { x: rect.left + p.x + (11 + e[202 + id]) * scale, y: rect.top + p.y + (8 + e[303 + id]) * scale };
    }, s.id);
    await t.page.touchscreen.tap(point.x, point.y);
    await t.step(1);
    await t.tap(".hud-chief-mark", 20);
    t.expect.equal(await t.eval(() => T.ui().chief), s.id, "chosen as the chief");
  },
  train: (t, s) => t.eval((id) => {
    const c = T.buildings().find((b) => b.kind === 3);
    const b = S.buildingNear(1, c.x - 8, c.y + 2);
    const B = T.building(b);
    __prehistoricRuntime.denseState[6565 + id] = 0; // a club: the gym takes armed people
    S.order(id, B.x + 1, B.y + 1);
    __run(1500);
  }, s.id),
  sleep: (t, s) => t.eval((id) => { __prehistoricRuntime.denseState[2121 + id] = 5; }, s.id),
  eat: (t, s) => t.eval((id) => { __prehistoricRuntime.denseState[2020 + id] = 5; }, s.id),
  heal: (t, s) => t.eval((id) => { __prehistoricRuntime.denseState[1919 + id] = 4; }, s.id),
  // G05: an injured villager seeks a staffed sanctuary (kind 8), without
  // a player casting a healing spell. A hut (kind 2) is for rest.
  "automatic sanctuary care": async (t, s) => {
    const { shrine, caster } = await sanctuary(t, s);
    const result = await t.eval(({ shrine, caster, id }) => {
      const e = __prehistoricRuntime.denseState;
      if (!S.order(caster, shrine.x + 1, shrine.y + 1) || __run(600, () => e[8810 + shrine.id] === caster) < 0) {
        throw new Error("the shaman did not take the post");
      }
      S.set(id, { HP: 4 });
      if (__run(3000, () => __look().in === shrine.id) < 0) throw new Error("the worker never sought treatment");
      const entryHp = e[1919 + id];
      let treated = false;
      const left = __run(1000, () => {
        if (e[2828 + caster] === 55 && e[1919 + id] > entryHp) treated = true;
        return __look().in !== shrine.id;
      });
      return { entryHp, treated, left, hp: e[1919 + id], max: e[6767 + id], hat: __look().hat };
    }, { shrine, caster, id: s.id });
    t.expect.ok(result.treated && result.left > 0, `treated inside and left (${JSON.stringify(result)})`);
    t.expect.equal(result.hp, result.max, "full health on departure");
    t.expect.equal(result.hat, HATS[s.prof], "job retained on departure");
  },
  save: (t, s) => t.eval(() => { const rt = __prehistoricRuntime; rt.saveGameplayToStore(1); __run(30); rt.loadGameplayFromStore(1); }),
  court: (t, s) => t.eval(([id, hat]) => {
    const rt = __prehistoricRuntime, e = rt.denseState, row = rt.mainArrays.aShort[0];
    const mate = T.villagers().find((v) => v.id !== id && v.age >= 14 && v.gender !== T.villager(id).gender && v.id !== T.ui().chief).id;
    window.__courting = true;
    const originalIds = new Set(T.villagers().map((v) => v.id));
    let paired = false, entered = false, left = false, baby = false;
    for (let i = 0; i < 6000; i += 1) {
      __keep();
      if (row[18] >= 0) row[18] = Math.min(749, row[18] + 20);
      for (const v of T.villagers()) e[505 + v.id] = v.id === id || v.id === mate ? 95 : 40;
      S.step(1);
      const partner = e[8282 + id] & 127;
      if (partner) paired = true;
      if (!paired) continue;
      const worker = __look();
      if (worker.job === 69 || worker.hat !== hat) throw new Error(`job lost at tick ${i}: ${JSON.stringify(worker)}`);
      if (worker.in && e[8749 + worker.in] === 2) entered = true;
      if (entered && !partner && !worker.in) left = true;
      if (entered && !partner && !baby) baby = T.villagers().some((v) => !originalIds.has(v.id) && v.type === 17);
      if (baby && left) break;
    }
    window.__courting = false;
    if (!baby || !left) throw new Error(`birth incomplete: ${JSON.stringify({ paired, entered, left, baby })}`);
  }, [s.id, HATS[s.prof]]),
};

const HATS = { builder: 12, gatherer: 2, cook: 9 };
const job = (name, prof) => ({
  name: `jobs: a ${prof} keeps their job and goes back to it after: ${name} (BUG-075)`,
  async run(t) {
    const s = await stage(t, prof);
    t.expect.ok(s.working, "at work to begin with");
    await CASES[name](t, s);
    const r = await after(t, s);
    if (r.died !== undefined && ["arms", "rally", "enemy"].includes(name)) return;
    t.expect.equal(r.died, undefined, "survived the interruption");
    // Training is an order of the player's, to another job.
    if (name === "train" && r.end.hat !== HATS[prof]) return;
    t.expect.equal(r.end.hat, HATS[prof], `the job's hat (${r.jobs})`);
    t.expect.ok(r.back >= 0, `at it again (${JSON.stringify(r.visited)})`);
  },
});

export { stage, CASES, after };
export default [
  ...Object.keys(CASES).flatMap((name) => ["builder", "gatherer", "cook"].map((prof) => job(name, prof))),
  {
    name: "jobs: sanctuary healing reaches a tapped builder who then returns to work (G06, BUG-075)",
    async run(t) {
      const s = await stage(t, "builder");
      t.expect.ok(s.working, "building at the start");
      if (await t.visible(".hud-sheet-close")) await t.tap(".hud-sheet-close", 5);
      const { shrine, caster } = await sanctuary(t, s);
      await t.eval((id) => {
        S.bones(100);
        __run(3000, () => !T.building(__site)?.site && !T.villager(id).inside);
      }, s.id);
      await t.tapTile(shrine.x + 1, shrine.y + 1);
      // The camp may show a morale reply over the panel. Dismiss it as a player would.
      for (let i = 0; i < 4 && await t.visible(".story-hud"); i++) {
        await t.page.waitForTimeout(350);
        await t.tap(".story-hud", 5);
      }
      await t.page.locator('.hud-item[data-code="19"]').tap({ timeout: 4000 });
      t.expect.ok(await t.visible(".hud-prompt"), "the same tap starts aiming the spell");
      await t.step(15);
      t.expect.equal(await t.eval(() => __prehistoricRuntime.touchMap.preview), null, "no invisible draggable tile while aiming");
      const v = await t.eval((id) => { S.set(id, { HP: 4 }); return T.villager(id); }, s.id);
      await t.tapTile(v.x, v.y);
      t.expect.ok(await t.visible(".hud-pick-marker") && await t.visible(".hud-fab:enabled"), "target marked for healing");
      await t.tap(".hud-fab", 1);
      const slot = await t.eval(() => __prehistoricRuntime.game.xSlotTable[0].slice(0, 3).map((row) => row[0]));
      t.expect.deepEqual(slot, [shrine.id, 0, s.id], "healing queued for the builder");
      const healed = await t.eval(({ caster, shrine, id }) => {
        if (!S.order(caster, shrine.x + 1, shrine.y + 1)) return false;
        return __run(1000, () => T.villager(caster)?.type === 94 && T.villager(id)?.hp > 35) > 0;
      }, { caster, shrine, id: s.id });
      t.expect.ok(healed, "the shaman cast healing and the builder recovered");
      const r = await after(t, s);
      t.expect.equal(r.end?.hat, HATS.builder, `builder's hat after healing (${r.jobs})`);
      t.expect.ok(r.back >= 0, "back on a building site");
    },
  },
  {
    name: "jobs: the panel's head has the job's hat off the site too (BUG-075)",
    async run(t) {
      const s = await stage(t, "builder");
      await t.tap(".hud-sheet-close", 5).catch(() => {});
      // Their site up, they stand about: selected by a tap, as on the phone.
      await t.until((id) => { __keep(); const v = T.villager(id); return !v.inside && [69, 83, 84, 85].includes(v.type) && !T.building(__site)?.site; }, { arg: s.id, max: 3000, chunk: 5, what: "idle after the site" });
      for (let i = 0; i < 8 && (await t.eval(() => T.ui().selected)) !== s.id; i += 1) {
        await t.tap(".hud-sheet-close", 5).catch(() => {});
        const v = await t.eval((id) => T.villager(id), s.id);
        await t.tapTile(v.x, v.y);
      }
      t.expect.equal(await t.eval(() => T.ui().selected), s.id, "selected");
      await t.step(5);
      t.expect.ok(await t.eval(() => [...document.querySelectorAll(".hud-villager img")].some((i) => i.src.includes("hat-builder"))), `the builder's head (${await t.eval(() => [...document.querySelectorAll(".hud-villager img")].map((i) => i.src.split("/").pop()).slice(0, 2).join(" "))})`);
    },
  },
];
