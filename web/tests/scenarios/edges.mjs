// The normal touch layer uses sheets. Only the last two fixtures stage the old
// list and prompt directly to exercise their original key bindings.
async function shot(t, name) {
  if (!process.env.EDGE_SHOTS) return;
  await t.page.addStyleTag({content:"pre[aria-label] {display:none}"});
  await t.eval(async () => {
    await Promise.all([...document.images].filter(i => i.src && i.getClientRects().length).map(i => i.decode()));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await t.page.screenshot({path:process.env.EDGE_SHOTS + "/" + name + ".png", animations:"disabled"});
}

const start = (t, top = 0) => t.eval(top => {
  document.documentElement.style.setProperty("--safe-top", top+"px");
  window.dispatchEvent(new Event("resize"));
  const rt = __prehistoricRuntime;
  rt.selectLanguage(5);
  S.enter(11);
  S.look(14,44);
  S.step(8);
  rt.game.cameraBFlag = false;
  rt.mainArrays.aShort[0].fill(666, 1, 5);
  rt.mainArrays.aShort[0][16] = 66;
  rt.mainArrays.aShort[0][7] = 3; // spears in the store
  S.step(1);
},top);
const tap = (t, selector) => t.page.locator(selector).tap({timeout:3000});

const noArrows = async t => t.expect.ok(!await t.visible(".hud-action.prev, .hud-action.next"));

async function checkBar(t, inset) {
  const bar = await t.eval(() => {
    const el = document.querySelector(".hud-bar");
    const r = el.getBoundingClientRect();
    const fill = getComputedStyle(el,"::before");
    const pause = document.querySelector(".hud-menu-button").getBoundingClientRect();
    const counters = [...el.querySelectorAll(".hud-count")].map(n => n.getBoundingClientRect());
    return {
      start: r.top + parseFloat(fill.top),
      bottom: parseFloat(fill.height) + parseFloat(fill.top),
      seam: el.querySelector(".hud-bar-bg").getBoundingClientRect().top - r.top,
      art: fill.backgroundImage, top: r.top, pause: pause.y,
      clear: counters.every((c,i) => c.top >= r.top && c.right <= (counters[i+1] ?? pause).left),
      hudTop: __prehistoricScreen.hudLayout().barTop,
    };
  });
  t.expect.match(bar.art,/bar-bg\.webp/);
  t.expect.equal(bar.start,0,"texture starts at the top of the viewport");
  t.expect.ok(bar.bottom >= bar.seam && bar.clear && bar.pause >= inset && bar.top === inset, JSON.stringify(bar));
  t.expect.ok(Math.abs(bar.hudTop - inset) <= 1, "canvas and HTML agree about the inset");
}

export default [
  ...[[320,568,0,1],[390,844,57,1],[412,915,69,1],[375,812,54,3]].map(([width,height,top,dpr])=>({
    name: "edges: resource strip at "+width+"px with "+top+"px reserved",
    viewport:{width,height}, dpr,
    async run(t) {
      await start(t,top);
      await checkBar(t,top);
      await shot(t,"bar-"+width);
      await tap(t,".hud-menu-button");
      await checkBar(t,top);
      await shot(t,"pause-"+width);
      await tap(t,'.hud-menu-item[data-ui-label="menu.quit"]');
      t.expect.ok(await t.visible("dialog.confirm[open]"));
      t.expect.ok(!await t.visible(".menu-corner"), "no old soft keys under the touch prompt");
      await shot(t,"quit-"+width);
      await tap(t,"dialog.confirm .no");
      await tap(t,".hud-menu-button");
      await t.step(2);
      await checkBar(t,top);
      await t.eval(() => {
        document.documentElement.style.setProperty("--safe-top","24px");
        window.dispatchEvent(new Event("resize"));
        S.step(1);
      });
      await checkBar(t,24);
    }
  })),
  {
    name: "edges: map, roster, building and touch build list do not expose the fallback keys",
    async run(t) {
      await start(t);
      await noArrows(t);
      await tap(t,".hud-cmd");
      await tap(t,'.hud-cmd-item[data-ui-label="orders.villagers"]');
      await t.step(4);
      t.expect.ok(await t.visible(".hud-group"));
      await noArrows(t);
      await tap(t,".hud-sheet-close");
      await t.step(3);
      await t.tapTile(11,47,1);
      t.expect.ok(await t.visible('.hud-item[data-code="2"]'));
      await noArrows(t);
      await tap(t,".hud-sheet-close");
      await t.step(4);
      await tap(t,".hud-build-button");
      await t.step(4);
      t.expect.ok(await t.visible(".hud-card"));
      await noArrows(t);
    }
  },
  {
    name: "edges: original horizontal list moves one slot in either direction",
    async run(t) {
      await start(t);
      await tap(t,".hud-build-button");
      await t.step(6);
      // Keep a populated w=2 list, but mask the build-card flag to exercise
      // the original fallback without claiming it is a normal player path.
      await t.eval(() => {
        __prehistoricRuntime.game.selectionFlags[6] = false;
        __prehistoricDebugRender();
      });
      await shot(t,"arrows");
      const cursor = () => t.eval(() => __prehistoricRuntime.game.menuCursor);
      t.expect.equal(await cursor(),0);
      for (const [key,rotation,index] of [["right","-90deg",1],["left","90deg",0]]) {
        const selector = '.hud-action[data-ui-label="a11y.'+key+'"]';
        const art = t.page.locator(selector+" img");
        t.expect.equal(await art.getAttribute("src"),"hd/ui/btn-next.webp");
        t.expect.equal(await art.evaluate(img => getComputedStyle(img).rotate),rotation);
        await tap(t,selector);
        await t.step(3);
        t.expect.equal(await cursor(),index);
      }
    }
  },
  {
    name: "edges: original quit prompt uses its corner keys",
    async run(t) {
      await start(t);
      // Bypass the web pause sheet and take the original quit row to Q16.
      for (const key of ["back","yes"]) {
        const state = await t.eval(async () => {
          const rt = __prehistoricRuntime;
          const {openGameplayPause} = await import("/src/ui/LegacyGameplayCommand.ts");
          openGameplayPause(rt.game);
          rt.game.Z = rt.game.screen === 10 ? 5 : 4;
          rt.stepDefaultAo();
          S.step(10);
          return [rt.game.screen, rt.game.vInt];
        });
        t.expect.deepEqual(state,[16,65]);
        const selector = ".menu-corner."+key;
        t.expect.equal(await t.page.locator(selector+" img").getAttribute("src"),
          "hd/ui/btn-"+(key==="yes"?"tick":"x")+".webp");
        await tap(t,selector);
        await t.step(5);
        t.expect.equal(await t.eval(() => __prehistoricRuntime.game.screen), key==="yes"?0:11);
      }
    }
  }
];
