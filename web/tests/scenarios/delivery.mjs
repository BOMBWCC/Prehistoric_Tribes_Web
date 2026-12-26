// Hold every empty spot around the original 3x3 store in the reserved state.
// Only the second store has a free approach in the blocked case.
export default [false, true].map(blocked => ({
  name: `delivery: ${blocked ? "blocked" : "open"} nearest store (BUG-114)`,
  async run(t) {
    await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
    const result = await t.eval(blocked => {
      S.reveal = true;
      S.enter(11);
      S.step(4);
      S.stock(150);
      const backup = S.buildingNear(6, 9, 35);
      const rt = __prehistoricRuntime, e = rt.denseState;
      const id = 3;
      if (blocked) {
        for (let y = 45; y <= 49; y++) for (let x = 9; x <= 13; x++) {
          if (rt.gridC[y][x] === 0) rt.gridC[y][x] = -128;
        }
      }
      S.look(10, 41);
      rt.touchMap.select(id);
      rt.touchMap.order(10, 42, false);
      let firstStore, prev = 0;
      for (let tick = 1; tick <= 650; tick++) {
        S.step();
        if (e[2828 + id] === 21 && e[3636 + id] > 0) firstStore ??= e[4444 + id];
        if (prev && !e[3636 + id]) {
          return { backup, firstStore, tick, amount: prev, stock: T.stock().wood, store: e[4444 + id] };
        }
        prev = e[3636 + id];
      }
      throw new Error(`No delivery after 650 ticks, selected store ${firstStore}`);
    }, blocked);
    if (process.env.ROUTE_REPORT) console.log(JSON.stringify(result));
    t.expect.ok(result.backup > 2);
    t.expect.equal(result.firstStore, blocked ? result.backup : 2);
    t.expect.equal(result.store, result.firstStore);
    t.expect.equal(result.amount, 3);
    t.expect.equal(result.stock, 150 + result.amount);
    t.expect.ok(result.tick <= (blocked ? 330 : 261));
    if (blocked && process.env.ROUTE_SHOTS) {
      await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
      await t.page.screenshot({ path: `${process.env.ROUTE_SHOTS}/delivery.png` });
    }
  },
}));
