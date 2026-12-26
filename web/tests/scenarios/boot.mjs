// Count the actual input and menu ticks between attaching the runtime and the first main menu.
function traceBoot() {
  window.bootTrace = { keys: [], ticks: 0 };
  Object.defineProperty(window, "__prehistoricRuntime", {
    configurable: true,
    set(rt) {
      Object.defineProperty(window, "__prehistoricRuntime", { value: rt, writable: true, configurable: true });
      const press = rt.input.press.bind(rt.input);
      rt.input.press = (key) => { window.bootTrace.keys.push(key); return press(key); };
      const step = rt.stepGameplayFrame.bind(rt);
      rt.stepGameplayFrame = () => {
        if ([14, 16].includes(rt.game.screen)) window.bootTrace.ticks++;
        return step();
      };
    },
  });
}

async function reload(t) {
  await t.page.reload();
  await t.page.waitForSelector('.start-menu[data-page="main"]', { timeout: 15000 });
}

async function menu(t, chinese, music) {
  const state = await t.eval(() => {
    const rt = __prehistoricRuntime;
    const img = (selector) => document.querySelector(selector).getAttribute("src");
    return [rt.game.screen, rt.language, rt.game.eByte, img(".start-round img"),
      img(".start-round:last-child img"), img(".start-glyph.campaign img"),
      document.querySelector(".start-round").getAttribute("aria-label")];
  });
  const art = chinese ? "cn" : "en";
  t.expect.deepEqual(state, [0, chinese ? 5 : 0, music ? 2 : 0, `hd/menu/flag-${art}.webp`,
    `hd/menu/sound-${music ? "on" : "off"}.webp`, "hd/ui/menu-scroll.webp", chinese ? "语言" : "Language"]);
  if (process.env.MENU_SHOTS) {
    await t.page.addStyleTag({ content: 'pre[aria-label] {display:none!important}' });
    await t.eval(() => Promise.all([...document.querySelectorAll(".start-menu img")].map((img) => img.decode())));
    await t.page.screenshot({ path: `${process.env.MENU_SHOTS}-${art}-${music}.png` });
  }
  return t.eval(() => window.bootTrace);
}

const language = (t) => t.page.locator(".start-round").first().tap();
const sound = (t) => t.page.locator(".start-round").last().tap();
const direct = { keys: [], ticks: 0 };

export default [
  {
    name: "boot language: menu labels, page language and landscape prompt follow the language switch",
    boot: "real",
    async run(t) {
      for (const [lang, title, campaign, prompt] of [
        ["en", "Prehistoric Tribes game", "Campaign", "Turn your phone upright to play."],
        ["zh-CN", "史前部落", "战役", "请把手机竖过来玩"],
      ]) {
        if (lang === "zh-CN") await language(t);
        await t.page.waitForFunction(code => document.documentElement.lang === code, lang, { timeout: 3000 });
        t.expect.equal(await t.page.locator("#app").getAttribute("aria-label"), title);
        t.expect.equal(await t.page.locator('[data-ui-label="start.campaign"]').getAttribute("aria-label"), campaign);
        await t.page.setViewportSize({ width: 844, height: 390 });
        const notice = t.page.locator(".rotate-notice");
        await notice.waitFor({ state: "visible", timeout: 3000 });
        t.expect.equal(await notice.textContent(), prompt);
        await t.page.setViewportSize({ width: 390, height: 844 });
        await notice.waitFor({ state: "hidden", timeout: 3000 });
      }
    },
  },
  {
    name: "boot preferences: first launch and persisted language and music without menu key presses",
    boot: "real", init: traceBoot,
    async run(t) {
      const first = await menu(t, false, false);
      await language(t);
      await sound(t);
      await reload(t);
      const chinese = await menu(t, true, true);
      await sound(t);
      await language(t);
      await reload(t);
      const english = await menu(t, false, false);
      t.expect.deepEqual({ first, chinese, english }, { first: direct, chinese: direct, english: direct });
    },
  },
  {
    name: "boot preferences: music switched in game survives a reload",
    boot: "real", init: traceBoot,
    async run(t) {
      await t.page.tap('button[data-ui-label="start.custom"]');
      await t.page.tap('button[data-ui-label="start.easy"]');
      await t.page.locator(".start-map").first().tap();
      await t.page.waitForSelector(".start-menu", { state: "hidden" });
      await t.page.tap(".hud-menu-button");
      await t.page.tap('.hud-menu-item[data-ui-label="menu.settings"]');
      await t.page.tap('.settings input[name="music"]');
      t.expect.equal(await t.eval(() => __prehistoricRuntime.game.eByte), 2);
      await reload(t);
      t.expect.deepEqual(await menu(t, false, true), direct);
    },
  },
  {
    name: "boot preferences: suspended music can play on the first tap in a fresh tab",
    boot: "real",
    async run(t) {
      await sound(t);
      const fresh = await t.page.context().newPage();
      try {
        // Simulate a browser that holds audio until the first user gesture.
        await fresh.addInitScript(() => {
          window.AudioContext = class extends AudioContext {
            constructor(...args) { super(...args); void this.suspend(); }
          };
        });
        await fresh.goto(t.page.url());
        await fresh.waitForSelector('.start-menu[data-page="main"]', { timeout: 15000 });
        t.expect.equal(await fresh.evaluate(() => __prehistoricRuntime.midiPlayer.context.state), "suspended");
        await fresh.tap('.start-menu button[data-ui-label="start.about"]', { timeout: 15000 });
        await fresh.waitForFunction(() => __prehistoricRuntime.midiPlayer?.context?.state === "running",
          null, { timeout: 3000 });
        t.expect.ok(await fresh.evaluate(() => __prehistoricRuntime.midiPlayer.oscillators.length > 0));
        await fresh.locator(".start-round").last().tap();
        t.expect.equal(await fresh.evaluate(() => __prehistoricRuntime.midiPlayer.oscillators.length), 0);
      } finally {
        await fresh.close();
      }
    },
  },
  {
    name: "boot preferences: an unavailable audio device does not block the menu",
    boot: "real", init: traceBoot,
    async run(t) {
      await sound(t);
      await t.page.addInitScript(() => {
        window.AudioContext = class {
          constructor() { throw new DOMException("audio unavailable", "NotSupportedError"); }
        };
      });
      await reload(t);
      t.expect.deepEqual(await menu(t, false, true), direct);
      await sound(t);
      await menu(t, false, false);
    },
  },
  {
    name: "boot preferences: invalid settings fall back to English with music off",
    boot: "real", init: traceBoot,
    async run(t) {
      await t.eval(() => { localStorage.setItem("pt.language", "unknown"); localStorage.setItem("pt.music", "bad"); });
      await reload(t);
      t.expect.deepEqual(await menu(t, false, false), direct);
    },
  },
];
