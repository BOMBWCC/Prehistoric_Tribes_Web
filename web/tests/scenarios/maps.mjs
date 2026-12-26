async function shot(t, name) {
  if (!process.env.MAP_SHOTS) return;
  await t.page.addStyleTag({ content: "pre[aria-label] {display:none}" });
  await t.eval(() => Promise.all([...document.images].filter(img => img.src && img.getClientRects().length).map(img => img.decode())));
  await t.page.screenshot({ path: process.env.MAP_SHOTS + "/" + name + ".png", animations:"disabled" });
}

export default [{
  name: "map artwork: five custom previews on phones and short screens",
  boot: "real",
  init: () => {
    window.mapTransfers = [];
    new PerformanceObserver(list => {
      for (const item of list.getEntries()) {
        if (item.name.includes("/hd/menu/maps/")) window.mapTransfers.push(item.encodedBodySize);
      }
    }).observe({type:"resource", buffered:true});
  },
  async run(t) {
    const tap = label => t.page.locator('.start-menu [data-ui-label="' + label + '"]').tap({ timeout:4000 });
    await tap("a11y.language");
    await tap("start.custom");
    await tap("start.easy");
    await t.page.locator(".start-map-picture").evaluateAll(images => Promise.all(images.map(i => i.decode())));
    await t.eval(() => { window.firstCards = [...document.querySelectorAll(".start-map-picture")]; });
    for (const [width, height] of [[390,844],[320,568],[320,340],[375,667],[360,740],[412,915]]) {
      await t.page.setViewportSize({width,height});
      await t.eval(height => document.documentElement.style.setProperty("--safe-top", height === 340 ? "20px" : "0px"), height);
      await shot(t,"maps-"+height);
      const layout = await t.eval(() => {
        const list = document.querySelector(".start-maps").getBoundingClientRect();
        const logo = document.querySelector(".start-logo").getBoundingClientRect();
        const corner = document.querySelector(".start-corner").getBoundingClientRect();
        return {
          headerFits: logo.bottom <= list.top && (logo.right <= corner.left || logo.top >= corner.bottom),
          cards: [...document.querySelectorAll(".start-map")].map(card => {
            const photo = card.querySelector(".start-map-picture"), r = card.getBoundingClientRect();
            const badge = card.querySelector(".start-map-number").getBoundingClientRect();
            return {
              label: card.getAttribute("aria-label"),
              ok: photo.naturalWidth === 390 && getComputedStyle(photo).opacity === "1" &&
                getComputedStyle(card, "::after").borderImageSource.includes("map-frame.webp") &&
                !card.innerText && r.height >= 44 && r.top >= list.top - 1 && r.bottom <= list.bottom + 1 &&
                badge.top >= r.top && badge.bottom <= r.bottom &&
                card.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2)),
            };
          }),
        };
      });
      t.expect.ok(layout.headerFits && layout.cards.every(c => c.ok), JSON.stringify({height, layout}));
      t.expect.deepEqual(layout.cards.map(c => c.label), ["大湖","沙漠隘口","森林带","屠杀","一块地"].map((name,i) => "地图 "+(i+1)+"，"+name));
    }
    await t.page.locator(".start-back").tap();
    await tap("start.hard");
    await tap("a11y.language");
    const assets = await t.eval(() => {
      const pictures = [...document.querySelectorAll(".start-map-picture")];
      const resources = window.mapTransfers;
      return {
        same: pictures.every((image,i) => window.firstCards[i] === image && image.complete && image.naturalWidth),
        last: pictures.at(-1).parentElement.getAttribute("aria-label"),
        loaded: resources.length,
        bytes: resources.reduce((sum,r) => sum + r,0),
      };
    });
    t.expect.equal(assets.last, "Map 5, Plot of land");
    t.expect.ok(assets.same && assets.loaded === 5 && assets.bytes > 0 && assets.bytes < 90000, JSON.stringify(assets));
    if (process.env.MAP_SHOTS) console.log("map previews", assets);
  },
}, {
  name: "map artwork: overview follows play, pans and closes",
  async run(t) {
    await t.eval(() => { __prehistoricRuntime.selectLanguage(5); S.enter(11); S.step(10); });
    await t.tap(".hud-cmd", 2);
    await t.tap('.hud-cmd-item[data-ui-label="orders.map"]', 2);
    await shot(t,"overview");
    const frame = await t.eval(() => T.ui().frame);
    const client = await t.page.context().newCDPSession(t.page);
    const swipe = (type, x) => client.send("Input.dispatchTouchEvent", {
      type, touchPoints: x === undefined ? [] : [{ x, y: 300, id: 1 }],
    });
    const left = await t.eval(() => document.querySelector(".minimap-scroll").scrollLeft);
    await swipe("touchStart", 320);
    for (let x = 300; x >= 80; x -= 20) await swipe("touchMove", x);
    await swipe("touchEnd");
    await t.page.waitForFunction(left => document.querySelector(".minimap-scroll").scrollLeft > left + 30, left, {timeout: 2500});
    await t.step(10);
    t.expect.ok(await t.eval(frame => T.ui().frame > frame, frame));
    await t.page.setViewportSize({width:320,height:568});
    await t.page.waitForFunction(() => {
      const get = sel => document.querySelector(sel).getBoundingClientRect();
      const r = get(".minimap-scroll"), c = get(".minimap canvas"), f = get(".minimap-view");
      const game = __prehistoricRuntime.game, v = __prehistoricScreen.viewRect();
      return Math.abs(r.height - c.height) < 1 &&
        Math.abs(f.left - c.left - v.column * c.width / game.mapWidth) < 1 &&
        Math.abs(f.width - v.columns * c.width / game.mapWidth) < 1 &&
        Math.abs(f.height - v.rows * c.height / game.mapHeight) < 1;
    }, null, {timeout:3000});
    await t.page.locator(".minimap-close").tap({timeout:3000});
    t.expect.ok(!(await t.visible(".minimap")));
  },
}, {
  name: "map artwork: the narrowest map and its view stay together on short screens",
  viewport: {width:320, height:340},
  async run(t) {
    await t.eval(() => { S.enter(10); S.step(12); });
    await t.tap(".hud-cmd", 2);
    await t.tap('.hud-cmd-item[data-ui-label="orders.map"]', 2);
    await shot(t, "overview-tall");
    const offset = await t.eval(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const c = rect(".minimap canvas"), f = rect(".minimap-view"), s = rect(".minimap-scroll");
      const view = __prehistoricScreen.viewRect();
      return [Math.abs((c.left-s.left)-(s.right-c.right)),
        Math.abs(f.left-c.left-view.column*c.width/__prehistoricRuntime.game.mapWidth)];
    });
    t.expect.ok(offset.every(value => value < 1), JSON.stringify(offset));
  },
}, ...[0,5].map(lang => ({
  name: "map artwork: settings illustrations in help " + lang,
  viewport: lang ? {width:390,height:844} : {width:320,height:568},
  async run(t) {
    await t.eval(lang => { __prehistoricRuntime.selectLanguage(lang); S.enter(11); S.step(6); }, lang);
    await t.tap(".hud-menu-button");
    await t.tap('.hud-menu-item[data-ui-label="menu.help"]');
    const picker = t.page.locator("dialog.help[open] select:enabled");
    for (const [index, name, count] of [[11,"options",3],[12,"modes",5]]) {
      await picker.selectOption({index});
      const symbols = t.page.locator(".help-symbols:visible");
      t.expect.equal(await symbols.locator("img").count(), count);
      await picker.focus();
      // Move focus off the picker after the simulated native choice.
      await picker.evaluate(element => element.blur());
      await shot(t, name + (lang ? "-zh" : "-en"));
    }
    await t.page.setViewportSize({width:320,height:340});
    const scrolls = await t.eval(() => {
      const box = document.querySelector(".help-content");
      box.scrollTop = box.scrollHeight;
      return box.scrollTop > 0 && box.clientWidth >= box.scrollWidth;
    });
    t.expect.ok(scrolls);
    await picker.selectOption({index:0});
    t.expect.equal(await t.page.locator(".help-symbols:visible").count(), 0);
    t.expect.equal(await t.eval(() => document.querySelector(".help-content").scrollTop), 0);
  },
}))];
