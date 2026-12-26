// Stable map-11 group for order/stock tests. Gesture and membership tests use dragBox below.
export const stageGroup = (t, ids = [2,3,4,5,6,7,8,9,10,11], row = 4) =>
  t.eval(({ ids, row }) => {
    const rt = __prehistoricRuntime, g = rt.game;
    rt.mainArrays.aByte[row].fill(0);
    rt.mainArrays.aByte[row].set(ids);
    for (const id of ids) rt.denseState[909 + id] = row;
    g.kByte = g.selectedId = 0;
    g.barMode = 1;
    g.selectionGroup = row;
    rt.runSelectionFlagsRefresh(true, true, false, false);
    S.step();
  }, { ids, row });

export async function dragBox(t, first, last = first) {
  const [start, end] = await t.eval(points => {
    const s = __prehistoricScreen, b = s.element.getBoundingClientRect();
    return points.map(({ x, y }) => {
      const p = s.tileToCss(x, y), q = s.tileToCss(x+1, y+1);
      return [b.left + (p.x + q.x) / 2, b.top + (p.y + q.y) / 2];
    });
  }, [first, last]);
  await t.page.mouse.move(...start);
  await t.page.mouse.down();
  await t.page.waitForFunction(() => !!__prehistoricRuntime.touchMap.boxEnd, null, {timeout: 3500});
  await t.page.mouse.move(...end);
  await t.page.mouse.up();
}
