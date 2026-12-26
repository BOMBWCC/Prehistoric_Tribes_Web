// Exercise the images and the controls they belong to in a real touch viewport.
export default [[320, 568, 0], [390, 844, 5]].map(([width, height, language]) => ({
  name: `stone controls: resource counters, menu, settings, and aiming at ${width}px`,
  async run(t) {
    await t.page.setViewportSize({ width, height });
    await t.eval(language => {
      const rt = __prehistoricRuntime;
      rt.selectLanguage(language);
      S.enter(11);
      S.look(14, 44);
      S.step(10);
      rt.game.cameraBFlag = false;
      rt.mainArrays.aShort[0].fill(666, 1, 5);
      rt.mainArrays.aShort[0][16] = 66;
      rt.mainArrays.aShort[0][7] = 3;
      S.step(1);
    }, language);
    const tap = selector => t.page.locator(selector).tap({ timeout: 3500 });
    const layout = await t.eval(async () => {
      const bar = document.querySelector(".hud-bar");
      await Promise.all([...bar.querySelectorAll("img")].map(img => img.decode()));
      const counts = [...bar.querySelectorAll(".hud-count")];
      const edges = counts.map(c => c.lastElementChild.lastElementChild.getBoundingClientRect().right);
      const starts = [...counts.slice(1), document.querySelector(".hud-menu-button")].map(c => c.getBoundingClientRect().left);
      return { gaps: edges.map((x,i) => starts[i]-x), width: bar.scrollWidth, caps: counts.slice(1).map(c => c.querySelectorAll("span img").length) };
    });
    t.expect.deepEqual(layout.caps, [3,3,3,3]);
    t.expect.ok(layout.width <= width && layout.gaps.every(gap => gap >= 0), JSON.stringify(layout));
    await tap(".hud-menu-button");
    const settings = '.hud-menu-item[data-ui-label="menu.settings"]';
    await tap(settings);
    const card = t.page.locator("dialog.settings");
    const box = await card.boundingBox();
    t.expect.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 24 && box.y + box.height <= height);
    const values = () => t.eval(() => {
      const g = __prehistoricRuntime.game;
      return [g.eByte !== 0, g.lInt !== 0, g.frameLayoutAq];
    });
    const [music,hints] = await values();
    await tap('.settings input[name="music"]');
    await tap('.settings input[name="hints"]');
    for (const mode of [0, 2, 1]) {
      await tap(`.settings input[name="info"][value="${mode}"]`);
      t.expect.deepEqual(await values(), [!music,!hints,mode]);
    }
    const slider = card.locator('input[type="range"]');
    await slider.focus();
    await slider.press("End");
    t.expect.equal(await slider.inputValue(), await slider.getAttribute("max"));
    t.expect.match(await card.locator("output").textContent(), /^\d+ × \d+$/);
    await slider.press("Home");
    await tap(".settings .no");
    await tap(settings);
    t.expect.equal(await card.locator('input[name="info"]:checked').inputValue(), "1");
    t.expect.equal(await card.locator(".no img").getAttribute("src"), "hd/ui/btn-x.webp");
    await tap(".settings .no");
    await tap(".hud-menu-button");
    await t.tapTile(11,47,0);
    await tap('.hud-item[data-code="2"]');
    const tick = await t.page.locator(".hud-fab").boundingBox();
    const back = await t.page.locator(".hud-action.cancel:visible").boundingBox();
    t.expect.ok(tick.width >= 44 && tick.y === back.y && tick.x + tick.width < back.x);
    await tap(".hud-action.cancel:visible");
    t.expect.ok(await t.visible(".hud-sheet"));
  },
}));
