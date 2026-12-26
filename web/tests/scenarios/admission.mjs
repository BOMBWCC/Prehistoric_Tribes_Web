// Exercise the normal simulation, including the walk to each door.
export default [
  ...[[1,61], [5,72], [9,100]].map(([kind,training]) => ({
    name: "admission: only the first two trainees enter building " + kind,
    async run(t) {
      const state = await t.eval(({kind,training}) => {
        S.enter(11); S.step(6); S.stock(120);
        const r = __prehistoricRuntime, e = r.denseState;
        const b = T.building(S.buildingNear(kind, 20, 42)), ids = [2,3,4,5,6,7];
        const group = r.mainArrays.aByte[4];
        group.fill(0);
        group.set(ids);
        for (const id of ids) {
          e[6565+id] = kind === 5 ? 2 : 0;
          e[909+id] = 4;
        }
        r.game.kByte = r.game.selectedId = 0;
        r.game.barMode = 1;
        r.game.selectionGroup = 4;
        r.runSelectionFlagsRefresh(true,true,false,false);
        r.touchMap.order(b.x+1,b.y+1,false);
        const admitted = new Set(), rejected = new Set(), waiting = [];
        const door = r.touchMap.admission, check = door.decide.bind(door);
        door.decide = (rt,id,record,available) => {
          const result = check(rt,id,record,available);
          if (record === b.id && !available) rejected.add(id);
          return result;
        };
        let max = 0;
        for (let tick = 0; tick < 800; tick++) {
          S.step();
          max = Math.max(max, e[8932+b.id]);
          for (const id of ids) {
            if (e[4646+id] >= 0) admitted.add(id);
            if (rejected.has(id) && e[2828+id] === training) waiting.push(id);
          }
        }
        return {max, admitted:admitted.size, rejected:rejected.size, waiting:[...new Set(waiting)]};
      }, {kind,training});
      t.expect.deepEqual(state, {max:2, admitted:2, rejected:4, waiting:[]});
    },
  })),
  ...[false,true].map(cancel => ({
    name: "admission: sanctuary treats patients in arrival order, redirect=" + cancel,
    async run(t) {
      const result = await t.eval(cancel => {
        S.enter(11); S.step(6); S.stock(120);
        const r = __prehistoricRuntime, e = r.denseState;
        const b = T.building(S.buildingNear(8,20,42)), ids = [2,3,4,5,6,7];
        const send = id => r.stepLegacyA2(id,-b.id,{ x:b.x+1, y:b.y+1, run:false });
        send(8); S.step(220);
        for (const id of ids) { e[1919+id] = 4; send(id); }
        const served = [], arrivals = [];
        let redirected = 0, max = 0, moved = false;
        const door = r.touchMap.admission, decide = door.decide.bind(door);
        door.decide = (rt,id,record,available) => {
          if (record === b.id && e[2828+id] === 51 && !arrivals.includes(id)) arrivals.push(id);
          return decide(rt,id,record,available);
        };
        for (let tick = 0; tick < 800; tick++) {
          S.step();
          max = Math.max(max, e[8932+b.id]);
          for (const id of ids) if (e[4646+id] >= 0 && !served.includes(id)) served.push(id);
          if (cancel && !redirected && arrivals.length >= 3 && served.length === 1) {
            redirected = arrivals[1];
            r.stepLegacyA2(redirected,0,{x:12,y:41,run:false});
          }
          if (redirected && e[redirected] === 12 && e[101+redirected] === 41 && !served.includes(redirected)) moved = true;
        }
        return {moved, arrivals, served, max, redirected,
          injured:ids.filter(id => e[1919+id] < e[6767+id])};
      },cancel);
      t.expect.equal(result.arrivals.length,6,JSON.stringify(result));
      t.expect.equal(result.max,2);
      t.expect.equal(!!result.redirected,cancel,JSON.stringify(result));
      t.expect.equal(result.moved,cancel);
      // A still injured villager can seek treatment again after the move.
      const expected = result.arrivals.filter(id => id !== result.redirected);
      if (cancel) expected.push(result.redirected);
      t.expect.deepEqual(result.served,expected,JSON.stringify(result));
      t.expect.deepEqual(result.injured,[],JSON.stringify(result));
    },
  })),
];
