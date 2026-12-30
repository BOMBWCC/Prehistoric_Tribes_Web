// Visit the visible menu branches without starting a game. start.mjs separately
// checks actual save slots, reloads, overwrites, difficulty and mission entry.
async function shot(t, name) {
  if (!process.env.ENTRY_SHOTS) return;
  await t.page.addStyleTag({content:"pre[aria-label] {display:none}"});
  await t.page.screenshot({path:process.env.ENTRY_SHOTS + "/" + name + ".png", animations:"disabled"});
}

const sizes = [[390,844],[320,568],[320,340],[320,360,20],[320,541],[375,540],[375,667],[412,915,44],[768,1024]];
export default sizes.map(([width,height,inset = 0]) => ({
  name: "entry: menu buttons at " + width + "x" + height,
  viewport: {width,height}, boot: "real",
  async run(t) {
    await t.eval(px => document.documentElement.style.setProperty("--safe-top", px+"px"),inset);
    const tap = key => t.page.locator('.start-menu [data-ui-label="'+key+'"]').tap({timeout:3000});
    const snap = async name => {
      const errors = await t.eval(async inset => {
        const menu = document.querySelector(".start-menu");
        await Promise.all([...menu.querySelectorAll("img")].map(img => img.decode()));
        await document.fonts.ready;
        const issues = [];
        const controls = menu.querySelectorAll(".start-logo, button, .start-about, .start-warning .start-text");
        const seen = [];
        for (const el of controls) {
          const r = el.getBoundingClientRect();
          const key = el.dataset.uiLabel ?? el.className;
          if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || r.top < inset) issues.push("offscreen "+key);
          if (el.matches("button")) {
            if (r.width < 44 || r.height < 44 || !el.getAttribute("aria-label")) issues.push("small or unnamed "+key);
            const hit = document.elementFromPoint(r.x+r.width/2, r.y+r.height/2);
            if (hit?.closest("button") !== el) issues.push("covered "+key);
          }
          for (const [other,rect] of seen) {
            if (r.right>rect.left && r.left<rect.right && r.bottom>rect.top && r.top<rect.bottom)
              issues.push(key+" overlaps "+other);
          }
          seen.push([key,r]);
        }
        for (const el of menu.querySelectorAll(".start-about-content, .start-text")) {
          if (el.scrollWidth > el.clientWidth+1) issues.push("overflow "+el.className);
        }
        return issues;
      },inset);
      t.expect.deepEqual(errors,[],name+" "+JSON.stringify(errors));
      if (height <= 844 && !inset) await shot(t,name+"-"+height);
    };
    await tap("a11y.language");
    await snap("main");
    const icons = () => t.page.locator(".start-options img").evaluateAll(all => all.map(i => i.src));
    const main = await icons();
    t.expect.equal(main.length,6);
    t.expect.ok(await t.visible('.start-item[data-ui-label="duel.friends"]'));
    await tap("start.about");
    const about = t.page.locator(".start-about-content");
    for (const [locale,suffix] of [["zh-CN",""],["en","-en"]]) {
      if (suffix) await tap("a11y.language");
      await t.page.waitForFunction(() => document.querySelector(".start-about p")?.textContent.includes("2008"), null, {timeout:3000});
      const credits = await t.eval(async lang => {
        const help = await (await fetch("/i18n/"+lang+"/help.json")).json();
        return help.sections.flatMap(s => s.pages).find(p => p.id==="about");
      },locale);
      t.expect.equal(await about.locator("p").textContent(),credits.text);
      t.expect.equal(await about.locator(".start-legend > span").count(),5);
      await snap("about"+suffix);
      t.expect.ok(await about.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return el.querySelector("p").getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom+1;
      }), "last line of credits is reachable");
    }
    await tap("a11y.back");
    await snap("main-en");
    t.expect.deepEqual(await icons(),main,"switching languages keeps the same icons");
    await tap("start.custom");
    for (const [suffix,labels] of [["-en",["Easy","Hard"]],["",["简单","困难"]]]) {
      if (!suffix) await tap("a11y.language");
      await snap("difficulty"+suffix);
      t.expect.deepEqual(await t.page.locator(".start-item .start-text").allTextContents(),labels);
      t.expect.equal(await t.page.locator(".easy img").count(),1);
      t.expect.equal(await t.page.locator(".hard img").count(),3);
    }
    await tap("a11y.back");
    await t.eval(() => { __prehistoricRuntime.game.sByte = 1; });
    await tap("start.campaign");
    await snap("mode");
    await tap("start.newgame");
    await snap("question");
    t.expect.match(await t.page.locator(".start-warning p").innerText(), /战役/);
    await tap("a11y.language");
    await snap("question-en");
    t.expect.match(await t.page.locator(".start-warning p").innerText(), /campaign/);
    await tap("a11y.no");
    await tap("a11y.back");
    t.expect.ok(await t.visible(".start-glyph.campaign"));
    t.expect.ok(await t.eval(() => !performance.getEntriesByType("resource").some(e => e.name.includes("/menu/words/"))));
  }
}));
