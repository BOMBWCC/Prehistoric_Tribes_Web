// Start from the real main menu. Keep each browser's saves and input trace isolated.
const word = (t, name) => {
  const group = name === "yes" || name === "no" ? "a11y" : "start";
  return t.page.locator(`.start-menu button[data-ui-label="${group}.${name}"]`).tap({ timeout: 4000 });
};
const map = (t, index) => t.page.locator(".start-map").nth(index).tap({ timeout: 4000 });
const page = (t) => t.eval(() => document.querySelector(".start-menu").dataset.page);
async function shot(t, name) {
  if (!process.env.MENU_SHOTS) return;
  const layer = t.page.locator(name === "story" ? ".story-hud" : ".start-menu");
  if (name !== "map5") {
    await layer.waitFor({ state: "visible" });
    await layer.evaluate(async (el) => Promise.all([...el.querySelectorAll("img")].map((img) => img.decode())));
  }
  await t.page.screenshot({ path: `${process.env.MENU_SHOTS}-${name}.png`, animations: "disabled" });
}

async function trace(t) {
  if (process.env.MENU_SHOTS) await t.page.addStyleTag({ content: 'pre[aria-label] { display: none !important }' });
  await t.eval(() => {
    const rt = __prehistoricRuntime;
    const press = rt.input.press.bind(rt.input);
    window.startKeys = [];
    rt.input.press = (key) => { window.startKeys.push(key); return press(key); };
  });
}

async function ready(t, story = false) {
  await t.page.waitForFunction(() => document.querySelector(".start-menu").hidden, null, { timeout: 9000 })
    .catch(async () => { throw new Error(await t.eval(() => {
      const g = __prehistoricRuntime.game;
      return JSON.stringify({ screen: g.screen, row: g.Z, mission: g.mission, keys: window.startKeys });
    })); });
  const state = await t.eval(() => {
    const rt = __prehistoricRuntime, g = rt.game;
    return { screen: g.screen, playing: g.loopMode === 1, q: g.mission, difficulty: g.difficulty,
      wood: rt.mainArrays.aShort[0][2], tutorial: g.persistedPByte, keys: window.startKeys };
  });
  t.expect.equal(state.playing, !story, JSON.stringify(state));
  if (story) t.expect.equal(state.screen, 18);
  return state;
}

async function saveAndQuit(t, q, wood) {
  // Stage the inventory and progress at the current chapter, then use the two HUD actions.
  await t.eval(([q, wood]) => {
    const rt = __prehistoricRuntime, g = rt.game;
    g.mission = q;
    rt.stepMapEntry(q);
    g.loopMode = 1;
    g.digitKey = -1;
    if (q < 7) {
      g.progressR = g.sByte = 1;
      g.progressV = 5;
      g.progressC = 1;
    } else g.persistedDByte = 1;
    g.difficulty = 1;
    rt.mainArrays.aShort[0][2] = wood;
  }, [q, wood]);
  await t.page.tap(".hud-menu-button", { timeout: 4000 });
  await t.page.tap('.hud-menu-item[data-ui-label="menu.save"]');
  await t.page.waitForFunction(() => __prehistoricRuntime.game.screen === 10, null, { timeout: 4000 });
  await t.page.tap('.hud-menu-item[data-ui-label="menu.quit"]');
  await t.page.tap("dialog.confirm .yes");
  await t.page.waitForSelector('.start-menu[data-page="main"]', { timeout: 4000 });
  t.expect.equal(await t.page.locator(".notice-feed .notice").count(), 0, "no stale notices after quitting");
}

export default [
  ...[0, 1, 2, 3, 4].map((index) => ({
    name: `start touch: custom map ${index + 1}, select difficulty after returning from the map list`,
    boot: "real",
    async run(t) {
      await trace(t);
      await word(t, "custom");
      await word(t, "easy");
      await t.page.tap(".start-back");
      const hard = index % 2 === 1;
      await word(t, hard ? "hard" : "easy");
      if (index === 4) await shot(t, "maps");
      await map(t, index);
      if (index === 4) {
        // The main menu remains underneath the loading bar while art loads.
        await t.page.keyboard.press("ArrowDown");
        await t.page.keyboard.press("Enter");
      }
      const state = await ready(t);
      t.expect.deepEqual([state.q, state.difficulty], [7 + index, Number(hard)]);
      if (index === 4) await shot(t, "map5");
      t.expect.deepEqual(state.keys, []);
    },
  })),
  ...["campaign", "custom"].map((mode) => ({
    name: `start touch: cancel new ${mode} and continue the saved game`,
    boot: "real",
    async run(t) {
      const q = mode === "campaign" ? 2 : 11;
      await saveAndQuit(t, q, 87);
      await trace(t);
      await word(t, mode);
      await word(t, "newgame");
      t.expect.equal(await page(t), "question");
      await word(t, "no");
      t.expect.equal(await page(t), "mode");
      await word(t, "continue");
      const state = await ready(t);
      t.expect.deepEqual([state.q, state.difficulty, state.wood], [q, 1, 87]);
      t.expect.deepEqual(state.keys, []);
    },
  })),
  {
    name: "start touch: first campaign persists the chapter, difficulty and tutorial for Continue",
    boot: "real",
    async run(t) {
      await trace(t);
      await word(t, "campaign");
      await word(t, "hard");
      const state = await ready(t, true);
      t.expect.deepEqual([state.q, state.difficulty, state.tutorial, state.keys], [0, 1, 1, []]);
      const saved = await t.eval(() => __prehistoricRuntime.progressStore.load());
      t.expect.deepEqual([saved.s, saved.c, saved.p], [0, 1, 1]);
      // A second tab shares storage, but has none of the first tab's live game state.
      const fresh = await t.page.context().newPage();
      try {
        await fresh.goto(t.page.url());
        await fresh.waitForSelector('.start-menu[data-page="main"]');
        await fresh.tap('.start-menu button[data-ui-label="start.campaign"]');
        await fresh.tap('.start-menu button[data-ui-label="start.continue"]', { timeout: 4000 });
        await fresh.waitForSelector('.story-hud[data-segment="intro"]', { timeout: 9000 });
        t.expect.deepEqual(await fresh.evaluate(() => {
          const g = __prehistoricRuntime.game;
          return [g.mission, g.difficulty, g.persistedPByte];
        }), [0, 1, 1]);
      } finally {
        await fresh.close();
      }
    },
  },
  {
    name: "start touch: confirm a new custom game and pick another map and difficulty",
    boot: "real",
    async run(t) {
      await saveAndQuit(t, 11, 87);
      await trace(t);
      await word(t, "custom");
      await word(t, "newgame");
      await word(t, "yes");
      await word(t, "easy");
      await map(t, 1);
      const state = await ready(t);
      t.expect.deepEqual([state.q, state.difficulty, state.keys], [8, 0, []]);
    },
  },
  {
    name: "start touch: restart campaign with chapters unlocked, keep the tutorial and story",
    boot: "real",
    async run(t) {
      await saveAndQuit(t, 2, 87);
      await trace(t);
      await word(t, "campaign");
      await word(t, "newgame");
      await shot(t, "question");
      await word(t, "yes");
      await word(t, "hard");
      const state = await ready(t, true);
      t.expect.deepEqual([state.q, state.difficulty, state.tutorial], [0, 1, 1]);
      const saved = await t.eval(() => __prehistoricRuntime.progressStore.load());
      t.expect.deepEqual([saved.r, saved.s, saved.c, saved.p], [1, 0, 1, 1]);
      await shot(t, "story");
      t.expect.deepEqual(state.keys, []);
    },
  },
];
