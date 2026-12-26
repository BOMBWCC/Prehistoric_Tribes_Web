// Test animation timing on the same call stack as pause. Wall clock waits
// would miss the first frames of a short transition on a busy machine.
export default ["no-preference", "reduce"].map(reducedMotion => ({
  name: `pause plates: immediate freeze, stable controls and fast resume (${reducedMotion})`,
  async run(t) {
    await t.page.emulateMedia({ reducedMotion });
    // A short portrait viewport with only 320px of usable height. Landscape
    // on phones intentionally shows the rotate notice above the game.
    if (reducedMotion === "reduce") {
      await t.page.setViewportSize({ width: 320, height: 340 });
      await t.page.addStyleTag({ content: ":root { --safe-top: 20px; }" });
    }
    const state = await t.eval(() => {
      S.enter(11);
      S.step(4);
      const button = document.querySelector(".hud-menu-button");
      const menu = document.querySelector(".hud-menu");
      const origin = button.getBoundingClientRect();
      const startFrame = T.ui().frame;
      button.click();
      const opened = __prehistoricScreen.frozen && __prehistoricRuntime.game.loopMode === 0 &&
        !menu.hidden && button.getAttribute("aria-expanded") === "true" &&
        button.querySelector(".resume").getClientRects().length > 0;
      const faces = [...menu.querySelectorAll(".pendant")];
      const bottom = faces.at(-1).closest("button").getBoundingClientRect().bottom;
      const animations = faces.flatMap(face => face.getAnimations());
      const times = animations.map(a => a.effect.getComputedTiming().endTime);
      const stable = [0, 60, 160].every(ms => {
        for (const a of animations) { a.pause(); a.currentTime = ms; }
        return faces.every(face => {
          const item = face.closest("button");
          const r = item.getBoundingClientRect();
          return r.left === origin.left && r.width === origin.width &&
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("button") === item;
        });
      });
      S.step(5);
      const frozen = T.ui().frame === startFrame;
      for (const a of animations) a.currentTime = 30;
      button.click();
      const resumed = !__prehistoricScreen.frozen && menu.hidden &&
        __prehistoricRuntime.game.loopMode === 1 && button.getAttribute("aria-expanded") === "false" &&
        button.querySelector(".pause").getClientRects().length > 0;
      return { opened, frozen, stable, resumed, size: origin.width, times, bottom, height: innerHeight };
    });
    t.expect.ok(state.opened && state.frozen && state.stable && state.resumed, JSON.stringify(state));
    t.expect.ok(state.size >= 44);
    t.expect.ok(state.bottom <= state.height, JSON.stringify(state));
    if (reducedMotion === "reduce") t.expect.deepEqual(state.times, []);
    else {
      t.expect.equal(state.times.length, 5);
      t.expect.ok(state.times.every((end, i) => end <= 160 && end > (state.times[i - 1] ?? 0)));
    }
  },
}));
