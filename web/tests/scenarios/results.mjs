async function shot(t, name) {
  if (!process.env.END_SHOTS) return;
  await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
  await t.eval(async () => {
    await Promise.all([...document.querySelectorAll(".story-hud img")].map(img => img.decode()));
    await document.fonts.ready;
  });
  await t.page.screenshot({ path: process.env.END_SHOTS + "/" + name + ".png", animations:"disabled" });
}

const screens = [
  [390,844,true,5], [390,844,false,5], [320,340,false,0], [320,568,true,0],
  [320,360,true,0,20], [320,340,true,5,20], [320,438,true,0], [320,740,false,0], [768,1024,true,5],
];

export default screens.map(([width,height,won,language,inset = 0]) => ({
  name: "results: " + (won ? "win " : "loss ") + width + "x" + height,
  viewport: {width,height},
  async run(t) {
    const words = await t.eval(async ([won,language,inset]) => {
      document.documentElement.style.setProperty("--safe-top", inset+"px");
      __prehistoricRuntime.selectLanguage(language);
      S.enter(11);
      S.step(3);
      if (won) S.win(); else S.lose();
      return (await fetch("/i18n/"+(language === 5 ? "zh-CN" : "en")+"/ui.json")).json();
    },[won,language,inset]);
    await t.until(() => __prehistoricRuntime.game.screen === 24, {max:3000,chunk:50,what:"result"});
    const id = (won ? "win" : "loss") + height;
    const tick = t.page.locator(".story-hud .story-tick");
    const badge = t.page.locator(".end-badge");
    t.expect.equal(await badge.getAttribute("aria-label"), words.end[won ? "won" : "lost"]);
    t.expect.equal(await tick.getAttribute("aria-label"), words.a11y.ok);
    t.expect.ok(!await t.visible(".story-hud .story-text"));
    await shot(t,id);
    const checkBounds = async selector => {
      const bounds = await t.page.locator(selector).evaluateAll(nodes => nodes.map(n => {
        const r = n.getBoundingClientRect();
        return [n.className,r.left,r.top,r.right,r.bottom];
      }));
      for (const [name,x,y,x2,y2] of bounds) {
        t.expect.ok(x >= 0 && y >= inset && x2 <= width && y2 <= height, JSON.stringify([name,x,y,x2,y2]));
        if (name === "story-tick" || name === "end-metric") t.expect.ok(x2-x >= 44 && y2-y >= 44);
      }
    };
    await checkBounds(".end-badge img,.end-picture,.story-tick");
    const art = await t.page.locator(".end-picture").boundingBox();
    await t.page.touchscreen.tap(art.x + art.width/2, art.y + art.height/2);
    t.expect.ok(await badge.isVisible(), "the picture is not a confirm button");
    if (inset) {
      // Stress layout with maximum signed shorts. Legacy accumulation wraps
      // here, so also check room for a minus sign. These are artificial values.
      await t.eval(() => __prehistoricRuntime.mainArrays.aShort.slice(0,2).forEach(row => row.fill(32767,19,25)));
    }
    await tick.tap();
    await checkBounds(".end-score,.end-metric,.story-tick,.end-value,.end-row .story-portrait");
    await shot(t,"score-"+id);
    const scores = () => t.page.locator(".end-value").allTextContents();
    const initial = await scores();
    const counts = await t.eval(() => [0,1].map(team => [...__prehistoricRuntime.mainArrays.aShort[team].slice(19,25)]));
    t.expect.equal(initial.length,12);
    t.expect.ok(await t.eval(() => [...document.querySelectorAll(".end-value")].every(cell => {
      const button = cell.parentElement.querySelector("button").getBoundingClientRect();
      const r = cell.getBoundingClientRect();
      return r.right <= button.left || r.left >= button.right;
    })), "numbers leave the middle button free");
    for (const [i,v] of initial.entries()) {
      const row = Math.floor(i/2);
      t.expect.equal(row === 5 ? Math.floor(Number(v)/10) : Number(v), counts[i%2][row]);
    }
    const label = t.page.locator(".end-caption");
    const buttons = t.page.locator(".end-metric");
    t.expect.ok(!await label.isVisible());
    await t.page.waitForTimeout(320); // background taps must be inert even after the double-tap guard
    await t.page.locator(".end-value").first().tap();
    for (const [i,key] of ["population","built","razed","killed","resources","total"].entries()) {
      const button = buttons.nth(i);
      t.expect.equal(await button.getAttribute("aria-label"), words.end[key]);
      await button.tap({timeout:2500});
      t.expect.equal(await label.innerText(), words.end[key]);
      t.expect.equal(await button.getAttribute("aria-pressed"), "true");
      t.expect.equal(await t.page.locator('.end-metric[aria-pressed="true"]').count(), 1);
      t.expect.ok(await label.evaluate(caption => {
        const [left,right] = [...document.querySelectorAll(".end-score .story-portrait")].map(el => el.getBoundingClientRect());
        const rect = caption.getBoundingClientRect();
        return rect.left >= left.right && rect.right <= right.left && caption.scrollWidth <= caption.clientWidth &&
          rect.top >= 0 && rect.bottom <= document.querySelector(".end-metric").getBoundingClientRect().top;
      }), key + " label should fit between portraits");
      if (i === 2) await shot(t,"label-"+id);
    }
    await buttons.last().tap();
    t.expect.ok(!await label.isVisible());
    t.expect.deepEqual(await scores(), initial, "inspecting rows preserves both totals");
    await tick.tap();
    t.expect.ok(!await t.visible(".end-score"));
  }
}));
