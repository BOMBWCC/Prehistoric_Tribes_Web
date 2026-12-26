// PLOT OF LAND with the starting store, normal income, fog, needs and raids.
// BALANCE_REPORT=1 compares two build orders across difficulties and RNG offsets.
// This is a scripted opening, separate from the subsidised training run in pacing.mjs.
const report = process.env.BALANCE_REPORT === "1";

function opening(first, mode, offset, release = false) {
  const name = [first, mode, release ? "flex" : "fixed", offset].join("-");
  const difficulty = Number(mode === "hard");
  return {
    name: "balance: " + name,
    async run(t) {
      await t.page.waitForFunction(() => __prehistoricPixiMap.ready);
      const result = await t.eval(({ first, mode, release, difficulty, offset, minutes }) => {
        const rt = __prehistoricRuntime, g = rt.game, e = rt.denseState;
        const stock = rt.mainArrays.aShort[0], { UNIT, BLD } = S;
        g.difficulty = difficulty;
        S.enter(11);
        S.step(4);
        // Change only future rolls. The same roster and resources start every run.
        for (let i = 0; i < offset; i++) rt.random.nextInt();
        // Diagnostic controls only. In flex the builders can also arm after construction.
        if (mode === "quiet") rt.subsystemArrays.bAQ = 2 ** 30;
        const start = g.missionFrame, initial = T.stock(), store = T.building(2);
        // Identical footprints in both orders. Leave lanes to the store and work sites.
        const kitchen = [4, 18, 37], armoury = [0, 14, 46];
        const plan = [first === "kitchen" ? kitchen : armoury, [2, 11, 38], [2, 7, 44],
          first === "kitchen" ? armoury : kitchen, [1, 18, 43], [5, 12, 49], [2, 7, 47], [2, 15, 41]];
        const sites = [], waves = [], samples = [], staffing = new Map();
        const order = (id, x, y) => {
          rt.touchMap.select(id);
          rt.touchMap.order(x, y, false);
        };
        const adult = id => e[UNIT.HP + id] > 0 && e[UNIT.AGE + id] >= 12;
        const outside = id => rt.gridC[e[UNIT.Y + id]]?.[e[UNIT.X + id]] === id;
        const send = (id, site) => order(id, site.x + 1, site.y + 1);
        for (const [id, x, y] of [
          [7, 10, 42], [9, 9, 42], [10, 15, 34], [2, 8, 42], [6, 9, 41],
          [3, 10, 43], [4, 10, 43], [5, 10, 43],
        ]) order(id, x, y);

        const build = tick => {
          for (const s of sites) {
            if (s.done || s.lost) continue;
            if (e[BLD.KIND + s.id] === s.kind && e[BLD.HP + s.id] > 0) {
              s.done = tick;
              if (s.kind === 4) staffing.set(5, s);
              if (s.kind === 0) {
                // The same queue as the armoury panel. Production and pickup take game time.
                const queue = rt.mainArrays.aByte3[0].find(row => row[11] === s.id);
                queue[0] = queue[2] = 5;
                staffing.set(4, s);
              }
            } else if (e[BLD.KIND + s.id] < 12) {
              s.lost = tick;
            } else if (tick % 100 === 0 && adult(s.builder) && outside(s.builder)
              && [69, 84].includes(e[UNIT.TYPE + s.builder])) send(s.builder, s);
          }
          // Indoor selection only requests an exit. Wait through courtship too:
          // a worker on the way to a hut would otherwise resume berry picking.
          for (const [worker, site] of staffing) {
            if (!adult(worker) || !outside(worker) || [109, 110, 111].includes(e[UNIT.TYPE + worker])) continue;
            send(worker, site);
            site.assigned = tick;
            staffing.delete(worker);
          }
          if (tick % 10 || !plan.length) return;
          const builder = [8, 11].find(id => adult(id) && outside(id)
            && !sites.some(s => s.builder === id && !s.done && !s.lost));
          if (!builder) return;
          const [kind, x, y] = plan[0];
          // t138 rows 10..12: wood, stone, bones. Builders collect in batches later.
          if ([2, 3, 4].some(i => stock[i] < rt.packedBytes[rt.packedOffsets[138] + (8 + i) * 26 + kind])) return;
          if (!rt.canPlaceFootprint(rt.gridC, x, y, kind, true)) return;
          const id = S.site(kind, x, y);
          if (id <= 0) return;
          const site = { kind, id, x, y, builder, placed: tick };
          plan.shift();
          sites.push(site);
          send(builder, site);
        };

        // Keep the chief, two builders, cook, armourer and one gatherer per resource.
        // The other three gatherers and new adults may pick up a weapon from the store.
        const reserved = new Set([2, 3, 4, 5, 7, 8, 11]);
        const held = id => e[6565 + id];
        const equip = () => {
          if (release && !plan.length && sites.every(s => s.done)) {
            reserved.delete(8);
            reserved.delete(11);
          }
          const code = stock[5] > 0 ? 0 : stock[7] > 0 ? 2 : -1;
          if (code < 0 || e[BLD.HP + store.id] <= 0) return;
          for (let id = 1; id <= 50; id++) {
            if (reserved.has(id) || id === stock[17] || !adult(id) || !outside(id)
              || held(id) !== 9 || [44, 46].includes(e[UNIT.TYPE + id])) continue;
            order(id, store.x, store.y);
            const slot = rt.mainArrays.r.slice(0, g.frameLayoutAR).indexOf(code);
            if (g.barMode === 2 && slot >= 0) {
              g.menuCursor = slot;
              rt.stepGameplayZAf();
            }
            break;
          }
        };

        // The alert also fires for animals. Count only enemy tribe strikes that land.
        const strike = rt.entityStrikeGate, alert = rt.onTribeAttacked;
        let team, firstHit = null, hits = 0, schedule = g.subsystemAR;
        rt.entityStrikeGate = function(...args) {
          const previous = team;
          team = args[3]; // attacker, x, y, team, ...
          try { return strike.apply(this, args); }
          finally { team = previous; }
        };
        rt.onTribeAttacked = function(x, y) {
          if (team === 1) {
            firstHit ??= g.missionFrame - start;
            hits++;
          }
          alert?.call(this, x, y);
        };
        const observeRaid = tick => {
          if (schedule === g.subsystemAR) return;
          schedule = g.subsystemAR;
          let count = 0, hp = 0;
          for (let id = 51; id <= 100; id++) {
            if (e[UNIT.HP + id] <= 0 || !(e[7979 + id] & 64)) continue;
            count++;
            hp += e[UNIT.HP + id];
          }
          if (count) waves.push({ tick, count, hp });
        };

        // Per-tick net changes, including material withdrawals and raw -> cooked food.
        const before = Array.from(stock.slice(0, 5)), income = before.map(() => 0), spent = before.map(() => 0);
        let firstWeapon = null, enoughAdults = null, ten = null, peak = 0;
        let births = 0, deaths = 0, lastPopulation = stock[11];
        let tick = 0;
        while (true) {
          for (let i = 0; i < before.length; i++) {
            const change = stock[i] - before[i];
            if (change > 0) income[i] += change;
            else spent[i] -= change;
            before[i] = stock[i];
          }
          births += Math.max(0, stock[11] - lastPopulation);
          deaths += Math.max(0, lastPopulation - stock[11]);
          lastPopulation = stock[11];
          let adults = 0, clubs = 0, spears = 0;
          for (let id = 1; id <= 50; id++) {
            if (!adult(id)) continue;
            adults++;
            if (held(id) === 0) clubs++;
            if (held(id) === 2) spears++;
          }
          if (clubs + spears > 0) firstWeapon ??= tick;
          if (adults >= 18) enoughAdults ??= tick;
          if (clubs && spears && clubs + spears >= 10) ten ??= tick;
          peak = Math.max(peak, clubs + spears);
          observeRaid(tick);
          const end = tick >= minutes * 500 || g.loopMode !== 1;
          if (tick % 1000 === 0 || tick === 7500 || end) {
            samples.push({ tick, people: stock[11], adults, clubs, spears, stock: [...before], ready: stock[5] + stock[7], hits });
          }
          if (end) break;
          build(tick);
          if (tick % 25 === 0 && clubs + spears < 10) equip();
          let stalled = 0;
          do {
            S.step();
            if (++stalled > 300) throw new Error("stalled on screen " + g.screen);
          } while (g.missionFrame === start + tick && g.loopMode === 1);
          tick = g.missionFrame - start;
        }
        rt.entityStrikeGate = strike;
        rt.onTribeAttacked = alert;
        return { initial, difficulty: g.difficulty, samples, sites, waves, firstHit, firstWeapon, enoughAdults, ten, peak, births, deaths, income, spent };
      }, { first, mode, release, difficulty, offset, minutes: report ? 20 : 8 });
      if (report) console.log(JSON.stringify({ name, ...result }));
      t.expect.deepEqual(result.initial, { people: 11, room: 1, food: 10, wood: 20, stone: 10, bones: 5 });
      t.expect.equal(result.difficulty, difficulty);
      t.expect.ok(result.income[2] > 0 && result.income[3] > 0, "wood and stone delivered");
      t.expect.ok(result.sites[0]?.done > 0 && result.spent[2] > 0 && result.spent[3] > 0, "first building paid and finished");
      if (mode === "quiet") t.expect.equal(result.waves.length, 0);
      if ((mode === "easy" && offset === 0) || (mode === "hard" && first === "kitchen" && offset === 1)) {
        const armoury = result.sites.find(s => s.kind === 0);
        t.expect.ok(armoury?.assigned >= armoury?.done, "armourer dispatched after construction");
        t.expect.ok(result.firstWeapon > 0, "weapon produced and picked up");
      }
      if (process.env.BALANCE_SHOTS && !offset && mode === "easy") {
        await t.eval(() => {
          S.look(14, 42);
          S.step(2);
          __prehistoricPixiMap.update();
          __prehistoricPixiMap.render();
        });
        await t.page.addStyleTag({ content: "pre[aria-label] { display:none }" });
        await t.page.screenshot({ path: process.env.BALANCE_SHOTS + "/" + name + ".png" });
      }
    },
  };
}

export default report
  ? [0, 1, 2].flatMap(offset => ["easy", "hard", "quiet"].flatMap(mode =>
      ["kitchen", "armoury"].flatMap(first => [opening(first, mode, offset), opening(first, mode, offset, true)])))
  : [opening("armoury", "easy", 0), opening("kitchen", "easy", 0)];
