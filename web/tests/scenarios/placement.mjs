// Actual taps on the placement panel. No intervening game tick is needed to
// swap a build list for its prompt, or to get back to the horn after a flag.
const tap = (t, selector) => t.page.locator(selector).tap({timeout:3000});
const shot = async (t, name) => {
  if (!process.env.PLACEMENT_SHOTS) return;
  await t.eval(async () => {
    __prehistoricPixiMap.update();
    __prehistoricPixiMap.render();
    await Promise.all([...document.images].filter(img => img.src && img.getClientRects().length)
      .map(img => img.decode()));
  });
  await t.page.screenshot({path:process.env.PLACEMENT_SHOTS + "/" + name + ".png"});
};
async function start(t, chinese) {
  await t.page.addStyleTag({content:"pre[aria-label] {display:none}"});
  await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
  await t.eval(chinese => {
    if (chinese) __prehistoricRuntime.selectLanguage(5);
    S.enter(11);
    S.look(14,42);
    S.step(10);
    __prehistoricRuntime.game.cameraBFlag = false;
  },chinese);
}
async function checkPanel(t, icon, chinese) {
  const state = await t.eval(() => {
    const el = selector => document.querySelector(selector);
    const panel = el(".hud-placement"), r = panel.getBoundingClientRect();
    const hit = selector => {
      const button = el(selector), b = button.getBoundingClientRect();
      return {left:b.left,top:b.top,right:b.right,ok:b.width >= 44 && b.height >= 44 &&
        button.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))};
    };
    const line = panel.querySelector(".hud-prompt-line");
    return {tick:hit(".hud-place"),back:hit(".hud-fab"),y:r.y,
      fits:r.bottom <= innerHeight+1 && line.scrollWidth <= line.clientWidth && line.scrollHeight <= line.clientHeight,
      text:line.innerText,icon:line.querySelector("img").src,
      panels:document.querySelectorAll(".hud-prompt:not([hidden]),.hud-sheet:not([hidden])").length};
  });
  const {tick,back,y} = state;
  t.expect.equal(state.panels,1);
  t.expect.ok(state.fits && tick.ok && back.ok && tick.top === back.top && tick.right < back.left &&
    Math.abs(tick.top + 22 - y) < 4 && back.right <= t.page.viewportSize().width,JSON.stringify(state));
  t.expect.ok(state.icon.endsWith(icon+".webp"),state.icon);
  t.expect.ok(state.text.includes(chinese ? "拖动" : "Drag"),state.text);
  return [tick.left,tick.top,back.left,back.top];
}
export default [
  {
    name:"placement: all four horn commands fit above a short screen (BUG-134)",
    viewport:{width:320,height:340},
    async run(t) {
      await t.page.addStyleTag({content:":root { --safe-top:20px }"});
      await start(t,true);
      await tap(t,".hud-cmd");
      await shot(t,"short-menu");
      const positions = await t.eval(() => {
        const bar = document.querySelector(".hud-bar").getBoundingClientRect();
        return [...document.querySelectorAll(".hud-cmd-item")].map(item => {
          const r = item.getBoundingClientRect();
          return { top:r.top, bar:bar.bottom, clear:r.top >= bar.bottom &&
            document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest("button") === item };
        });
      });
      t.expect.equal(positions.length,4);
      t.expect.ok(positions.every(p => p.clear),JSON.stringify(positions));
    }
  },
  ...[[320,568,true],[390,844,true],[320,568,false],[320,340,true]].map(([width,height,chinese])=>({
    name: "placement: fixed controls for buildings and both flag orders at " + width + "x" + height + (chinese?" zh":" en"),
    viewport:{width,height},
    async run(t) {
      await start(t,chinese);
      const tag = width + "-" + height + (chinese?"zh":"en");
      await tap(t,".hud-build-button");
      await tap(t,'.hud-card[data-kind="2"]');
      await t.eval(() => {S.look(19,42);S.step(2);});
      const buttons = await checkPanel(t,"ub-hut",chinese);
      t.expect.ok(await t.visible(".hud-place:enabled"));
      await shot(t,"build-"+tag);
      await t.eval(() => {S.look(11,47);S.step(2);});
      t.expect.deepEqual(await checkPanel(t,"ub-hut",chinese),buttons);
      t.expect.ok(await t.visible(".hud-place:disabled"));
      await shot(t,"blocked-"+tag);
      await tap(t,".hud-fab");
      t.expect.ok(await t.visible(".hud-card"));
      await tap(t,".hud-sheet-close");
      for (const [command,icon,cancel] of [["formUp","cmd-rally","disband"],["callToArms","cmd-arms","backToWork"]]) {
        await tap(t,".hud-cmd");
        await tap(t,'[data-ui-label="orders.'+command+'"]');
        await t.eval(() => {S.look(16,40);S.step(2);});
        t.expect.deepEqual(await checkPanel(t,icon,chinese),buttons);
        await shot(t,command+"-"+tag);
        await tap(t,".hud-place");
        await t.step(2);
        t.expect.ok(!await t.visible(".hud-placement") && !await t.visible(".hud-ghost"));
        t.expect.ok(await t.visible(".hud-cmd .badge"));
        t.expect.ok((await t.page.locator(".hud-cmd .badge").getAttribute("src")).endsWith(icon+".webp"));
        await shot(t,command+"-active-"+tag);
        await tap(t,".hud-cmd");
        await shot(t,command+"-cancel-"+tag);
        await tap(t,'[data-ui-label="orders.'+cancel+'"]');
        t.expect.ok(!await t.visible(".hud-cmd .badge") && !await t.visible(".hud-order-flag"));
      }
    },
  })),
  {
    name:"placement: cannot confirm a valid site after panning it offscreen",
    async run(t) {
      await start(t,true);
      await tap(t,".hud-build-button");
      await tap(t,'.hud-card[data-kind="2"]');
      await t.eval(() => {S.look(19,42);S.step(2);});
      t.expect.ok(await t.visible(".hud-place:enabled"));
      await t.eval(() => { __prehistoricScreen.centerOn(42,20); });
      await t.page.waitForSelector(".hud-place:disabled",{timeout:2500});
      await t.tap(".hud-place",0);
      t.expect.ok(await t.eval(() => __prehistoricRuntime.touchMap.placing && !T.buildings().some(b=>b.site)));
      await t.eval(() => { __prehistoricScreen.centerOn(19,42); });
      await t.page.waitForSelector(".hud-place:enabled",{timeout:2500});
      await tap(t,".hud-place");
      t.expect.ok(await t.eval(() => T.buildings().some(b=>b.site && b.plannedKind === 2)));
    },
  },
];
