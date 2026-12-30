import { checkSpearDeliveries } from "./armoury-test.mjs";
import assert from "node:assert/strict";

// First free building records on this map. Read the simulation directly to
// check every tick without serializing two fog-of-war snapshots each time.
const BLD_HP = 8505, BLD_KIND = 8749;
const left = 3, right = 33;

export function checkConstruction(fresh) {
  for (const [build,width,plots] of [[2,2,66],[0,3,39]]) {
    for (const delay of [0,160]) {
      const ids = delay ? [3,4] : build === 2 ? [1] : [1,2];
      const start = () => {
        const game = fresh();
        for (let t=0; t<delay; t++) game.step();
        return game;
      };
      let room = start(), count = 0;
      for (let y=2; y<=60; y++) for (let x=2; x<=62-width; x++) {
        const label = `build=${build} at ${x},${y} after ${delay} ticks`;
        const accepted = room.order(0,{seq:1,ids,build,x,y});
        assert.equal(room.order(1,{seq:1,ids:ids.map(id=>id+50),build,x:64-width-x,y:62-y}),accepted,label);
        if (!accepted) continue;
        const e = room.rt.denseState, [a,b] = room.rt.mainArrays.aShort;
        let t = 0;
        do {
          room.step();
          t++;
          if (e[BLD_HP+left] !== e[BLD_HP+right] || e[BLD_KIND+left] !== e[BLD_KIND+right] ||
              a[2] !== b[2] || a[3] !== b[3]) assert.fail(`${label} diverged at tick ${t}`);
          if (t === 1) assert.equal(e[BLD_KIND+left],build === 2 ? 18 : 17,label);
        } while (e[BLD_KIND+left] !== build && t < 1800);
        assert.equal(e[BLD_KIND+left],build,label);
        assert.deepEqual([a[2],a[3]],build === 2 ? [5,5] : [0,0],label);
        if (build === 0 && !delay) checkSpearDeliveries(room,x,y);
        count++;
        room = start();
      }
      assert.equal(count,plots);
      if (build === 0 && !delay) console.log("PASS mirrored spear deliveries", count);
      console.log("PASS mirrored construction", {build,delay,count});
    }
  }
}
