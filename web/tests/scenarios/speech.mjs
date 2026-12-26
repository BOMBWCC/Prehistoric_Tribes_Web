// Real campaign entry and live map prompts, plus optional preview screenshots.
async function shot(t, name) {
  if (!process.env.SPEECH_SHOTS) return;
  await t.page.addStyleTag({ content:"pre[aria-label] {display:none}" });
  await t.eval(async () => {
    await Promise.all([...document.querySelectorAll(".story-hud img")].map(i => i.decode()));
    await document.fonts.ready;
  });
  await t.page.screenshot({ path: process.env.SPEECH_SHOTS + "/" + name + ".png", animations:"disabled" });
}

// Use the live layer for each of the three layouts. Check all text in one layout pass
// per viewport, without playing the mission script hundreds of times.
async function checkPages(t, kind) {
  for (const [width,height] of [[390,844],[320,568],[320,340]]) {
    await t.page.setViewportSize({width,height});
    const errors = await t.eval(async kind => {
      const hud = document.querySelector('.story-hud[data-kind="' + kind + '"]');
      const original = hud.querySelector(".story-box");
      const tests = [];
      const json = async path => (await fetch(path)).json();
      for (const lang of ["zh-CN","en"]) {
        const root = "/i18n/" + lang + "/";
        const [ui, speakers, story] = await Promise.all(["ui","speakers","story"].map(k => json(root+k+".json")));
        const steps = kind === "reply" ? Object.values(ui.replies).map(line => ({pages:[line],speaker:"cannibal"})) :
          Object.values(story).flat().filter(s => s.pages && !!s.picture === (kind === "story"));
        for (const step of steps) for (const line of step.pages) {
          const box = original.cloneNode(true);
          box.style.visibility = "hidden";
          box.querySelector(".story-text").textContent = line;
          if (kind === "story") box.querySelector(".story-title").textContent =
            Object.values(ui.missions).sort((a,b) => b.length-a.length)[0];
          else box.querySelector(".story-name").textContent = speakers[step.speaker];
          if (kind === "dialogue") {
            const dots = box.querySelector(".story-dots");
            dots.replaceChildren(...step.pages.map(() => document.createElement("span")));
            dots.firstChild.className = "on";
          }
          hud.append(box);
          tests.push(box);
        }
      }
      const failed = tests.filter(box => {
        const rect = key => box.querySelector(".story-"+key)?.getBoundingClientRect();
        const body = rect("text"), title = rect("title"), arrow = rect("more"), dots = rect("dots");
        const panel = rect("panel");
        return (title?.top ?? panel.top) < 0 || panel.bottom > innerHeight || body.bottom > panel.bottom ||
          box.scrollWidth > box.clientWidth || (title && title.bottom > body.top) ||
          (arrow && (arrow.top < body.bottom || arrow.bottom > innerHeight)) ||
          (dots && (dots.top < body.bottom || dots.right > arrow.left));
      });
      tests.forEach(box => box.remove());
      return failed.slice(0,3).map(box => box.textContent);
    },kind);
    t.expect.deepEqual(errors, [], kind+" at "+width+" × "+height);
  }
}

async function checkControls(t) {
  const blocked = await t.eval(() => {
    const r = document.querySelector(".story-hud .story-box").getBoundingClientRect();
    const buttons = document.querySelectorAll(".hud-cmd, .hud-build-button, .hud-squad, .hud-sheet, .hud-sheet-close");
    return [...buttons].filter(b => {
      const p = b.getBoundingClientRect();
      return p.width && r.left < p.right && p.left < r.right && r.top < p.bottom && p.top < r.bottom;
    }).map(b => b.className);
  });
  t.expect.deepEqual(blocked, []);
  t.expect.ok(!await t.visible(".story-hud .story-more"));
}

export default [
  {
    name: "speech: the Chinese opening fits above the page control",
    boot: "real",
    init: () => localStorage.setItem("pt.language", "zh"),
    async run(t) {
      await t.page.tap('[data-ui-label="start.campaign"]');
      await t.page.tap('[data-ui-label="start.easy"]');
      await t.page.waitForSelector('.story-hud[data-kind="story"] .story-title');
      await shot(t, "intro");
      t.expect.ok(!await t.visible(".story-hud .story-dots"));
      await checkPages(t,"story");
      await t.page.setViewportSize({width:320,height:568});
      await t.eval(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await shot(t, "intro-small");
    },
  },
  {
    name: "speech: a portrait, name and paging stones on the map",
    async run(t) {
      await t.eval(() => {
        __prehistoricRuntime.selectLanguage(5);
        S.enter(0);
        S.step(3);
        __prehistoricRuntime.stepSubsystemStateCommand(13);
      });
      await t.until(() => document.querySelector(".story-hud").dataset.segment === "kitchen-built",
        {max:100,chunk:2,what:"kitchen dialogue"});
      t.expect.ok(await t.visible(".story-portrait img"));
      t.expect.equal(await t.page.locator(".story-dots .on").count(), 1);
      t.expect.ok(!(await t.page.locator(".story-text").innerText()).includes("感叹号"));
      await shot(t,"kitchen");
      await t.page.locator(".story-more").tap({force:true});
      await t.step(1);
      t.expect.ok(await t.visible(".story-dots span:nth-child(2).on"));
      await shot(t,"kitchen-next");
      await checkPages(t,"dialogue");
    },
  },
  {
    name: "speech: the reply and the right-hand controls can be used independently",
    async run(t) {
      const id = await t.eval(() => {
        const rt = __prehistoricRuntime;
        rt.selectLanguage(5);
        S.enter(11);
        S.step(10);
        rt.mainArrays.aByte[2].set([2,3,4]);
        const id = T.villagers().find(v => v.age >= 14 && v.id !== T.ui().chief).id;
        rt.beginEntityAction(10, id, 0);
        return id;
      });
      const reply = '.story-hud[data-kind="reply"]:not([hidden])';
      await t.until(sel => !!document.querySelector(sel), {arg:reply,max:20,chunk:1,what:"reply"});
      await checkControls(t);
      t.expect.ok(await t.visible(".hud-cmd") && await t.visible(".hud-squad"));
      await shot(t, "reply");
      await t.page.locator(".hud-cmd").tap();
      t.expect.ok(await t.visible(".hud-cmd-menu"));
      await t.page.locator(".hud-cmd").tap();
      t.expect.ok(!await t.visible(".hud-cmd-menu"));
      await t.page.setViewportSize({width:320,height:340});
      await t.page.locator(".hud-cmd").tap();
      t.expect.ok(await t.page.locator(reply).isHidden(), "the two-column menu gets the space");
      await t.page.locator(".hud-cmd").tap();
      t.expect.ok(await t.page.locator(reply).isVisible(), "the live reply returns");
      await t.page.setViewportSize({width:390,height:844});
      await t.page.locator(".story-hud .story-box").tap();
      const point = await t.eval(id => T.villager(id), id);
      await t.tapTile(point.x, point.y);
      await t.eval(id => __prehistoricRuntime.beginEntityAction(10,id,0), id);
      await t.until(sel => !!document.querySelector(sel), {arg:reply,max:20,chunk:1,what:"reply with a selection"});
      t.expect.ok(await t.visible(".hud-villager"));
      await checkControls(t);
      await shot(t, "selected");
      await checkPages(t,"reply");
      await checkControls(t);
    },
  },
];
