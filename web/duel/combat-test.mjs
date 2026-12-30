import assert from "node:assert/strict";

const advance = (room,n)=>{ for (let i=0;i<n;i++) room.step(); };
function moveFixture(rt,id,x,y) {
  const e=rt.denseState;
  assert.equal(rt.gridC[y][x],0);
  rt.gridC[e[101+id]][e[id]]=0;
  rt.gridC[y][x]=id;
  e[id]=x;
  e[101+id]=y;
}
function encounter(fresh,seat,weapon) {
  const room=fresh(), rt=room.rt, e=rt.denseState;
  const id=1+50*seat, target=51-50*seat;
  const turn=n=>seat?63-n:n;
  moveFixture(rt,id,turn(29),turn(32));
  moveFixture(rt,target,turn(32),turn(32));
  e[6565+id]=weapon;
  room.reveal();
  const cmd={seq:1,x:e[target],y:e[101+target],ids:[id],attack:target};
  return {room,rt,e,id,target,cmd};
}

// Paired starts at 60 different idle times. Only check for systematic
// lockout, not a 50/50 win rate or identical movement in a live game.
function checkInitiative(fresh) {
  for (const weapon of [9,0,1,2]) {
    const wins=[0,0];
    for (let delay=0;delay<60;delay++) {
      const room=fresh(), rt=room.rt, e=rt.denseState;
      advance(room,delay);
      moveFixture(rt,1,30,32);
      moveFixture(rt,51,33,31);
      e[6565+1]=e[6565+51]=weapon;
      room.reveal();
      assert.ok(room.order(0,{seq:1,ids:[1],attack:51,x:33,y:31}));
      assert.ok(room.order(1,{seq:1,ids:[51],attack:1,x:30,y:32}));
      for (let i=0;i<1000;i++) {
        room.step();
        if (e[1919+1]<=0 || e[1919+51]<=0) {
          wins[e[1919+1]>0?0:1]++;
          break;
        }
      }
    }
    assert.equal(wins[0]+wins[1],60);
    assert.ok(wins.every(n=>n>0));
    console.log("PASS simultaneous attacks, weapon",weapon,"first/second survivals",wins);
  }
}

export function checkCombat(fresh) {
  checkInitiative(fresh);
  for (const seat of [0,1]) {
    const home=fresh(), own=1+50*seat, enemy=51-50*seat;
    const base={seq:1,x:seat?18:45,y:seat?32:31,ids:[own],attack:enemy};
    assert.ok(!home.order(seat,base)); // hidden
    // BUG-157: same four-point hit with and without the seat's own chief.
    for (const near of [false,true]) {
      const room=fresh(), rt=room.rt, e=rt.denseState;
      const attacker=own+1, target=enemy+1;
      moveFixture(rt,attacker,31,32);
      moveFixture(rt,target,32,32);
      if (near) moveFixture(rt,own,30,32);
      room.reveal();
      rt.game.bTeam=seat;
      const before=e[1919+target];
      assert.ok(rt.entityStrikeGate(attacker,32,32,seat,1,target,0,4,0));
      assert.equal(before-e[1919+target],near?6:4);
      moveFixture(rt,target,31,23);
      room.reveal();
      assert.ok(!room.view(seat).hits.some(h=>h[0]===target));
      assert.ok(!rt.entityStrikeGate(attacker,31,23,seat,1,target,0,4,0));
    }
    // BUG-159: the original visibility bitmap is not the practice player's sight.
    for (const distance of [6,8]) {
      const {room,rt,e,id,target,cmd}=encounter(fresh,seat,2);
      moveFixture(rt,id,cmd.x+(seat?distance:-distance),cmd.y);
      room.reveal();
      if (distance===8) {
        assert.ok(!room.order(seat,cmd));
        e[7575+id]=5;
        room.reveal();
      }
      const hp=e[1919+target];
      assert.ok(room.order(seat,cmd));
      advance(room,1);
      assert.equal(e[2828+id],5);
      advance(room,90);
      assert.ok(e[1919+target]<hp);
    }
    for (const weapon of [9,0,1,2]) {
      const {room,e,id,target,cmd}=encounter(fresh,seat,weapon);
      const start=e[1919+target];
      for (const invalid of [{ids:[target]},{ids:[id,target]},{ids:[]},{x:cmd.x+1},{attack:target+1},
        {attack:id,x:e[id]},{attack:0,x:cmd.x+1},{build:2},{train:"join"},{arms:{action:"staff"}}])
        assert.ok(!room.order(seat,{...cmd,...invalid}));
      assert.ok(room.order(seat,cmd));
      assert.ok(!room.order(seat,cmd));
      room.step();
      assert.deepEqual(room.view(seat).receipt,{x:cmd.x,y:cmd.y,cell:target,count:1,attack:true});
      let hit=false, counter=false;
      for (let i=0;i<480;i++) {
        room.step();
        const v=room.view(seat);
        if (!hit && e[1919+target]<start) {
          hit=true;
          assert.ok(v.hits.some(h=>h[0]===target));
          if (weapon===2) assert.ok(Math.abs(e[id]-e[target])>1);
        }
        if (e[1919+id]<start) counter=true;
        if (e[1919+target]<=0 || e[1919+id]<=0) break;
      }
      assert.ok(hit && counter);
      const dead = e[1919+target]<=0 ? target : id;
      assert.ok(e[1919+dead]<=0);
      for (const side of [0,1]) {
        const v=room.view(side);
        assert.ok(!v.actors.some(a=>a.id===dead) && !v.indoors.includes(dead));
      }
      assert.ok(!room.order(seat,{...cmd,seq:2}));
    }
    const chase=encounter(fresh,seat,0);
    assert.ok(chase.room.order(seat,chase.cmd));
    advance(chase.room,3);
    moveFixture(chase.rt,chase.target,seat?23:40,32);
    chase.room.reveal();
    advance(chase.room,100);
    assert.ok(Math.abs(chase.e[chase.id]-(seat?34:29))<=1);
    assert.ok(!chase.room.view(seat).actors.some(a=>a.id===chase.target));

    // Siege both the store and the camp from the corresponding mirrored tiles.
    for (const building of [1,2]) {
      const room=fresh(), rt=room.rt, e=rt.denseState, record=building+30*(1-seat);
      const x=e[8383+record],y=e[8444+record], ids=[1,2,3,4,5,6].map(n=>n+50*seat);
      const turn=n=>seat?n:63-n;
      for (const [i,id] of ids.entries()) {
        moveFixture(rt,id,turn(building===1?11:15),turn((building===1?31:25)+i-2));
        e[6565+id]=2;
      }
      room.reveal();
      assert.ok(room.order(seat,{seq:1,x,y,ids,attack:-record}));
      const hp=e[8505+record];
      let hit=false,defended=false,destroyed=0;
      for(let i=1;i<=220;i++) {
        room.step();
        if (i===1) assert.equal(room.view(seat).receipt.count,6);
        if (e[8505+record]<hp && e[8505+record]>0) hit=true;
        if (ids.some(id=>e[1919+id]<e[6767+id])) defended=true;
        if (!destroyed && e[8505+record]===-1) {
          destroyed=i;
          for (const side of [0,1]) {
            const v=room.view(side);
            assert.ok(v.dust.some(([id])=>id===record));
            assert.ok(!v.buildings.some(([id])=>id===record));
          }
        }
        if (destroyed && building===2) {
          assert.equal(room.view(seat).result.winner,seat);
          assert.equal(room.view(seat).frame,destroyed);
        } else if (destroyed && i===destroyed+20) {
          assert.equal(room.view(seat).result,undefined);
          assert.equal(e[8505+record],0);
          assert.notEqual(rt.gridC[y][x],-record);
          assert.ok(!room.view(seat).dust.some(([id])=>id===record));
        }
      }
      assert.ok(hit && defended && destroyed>0 && destroyed<=200);
    }
  }
  console.log("PASS mirrored melee, stones, spears, retaliation, fog, losses, store and camp destruction");
}

// Both players see the near corner. Only one sees the top-left tile.
export async function checkCampTouch(a,b) {
  for (const p of [a,b]) await p.page.waitForSelector("#focus");
  for (const x of [23,28,33,38,40]) {
    for (const p of [a,b]) {
      const own=p.last().actors.find(v=>v.cargo);
      await p.tap((p===a?x:63-x)-own.fields[0],0);
    }
    for (const p of [a,b]) await p.wait(v=>{
      const own=v?.actors?.find(actor=>actor.cargo);
      return own && own.fields[0]===(p===a?x:63-x) && !own.fields[2] && !own.fields[3];
    },8000);
    await a.page.waitForTimeout(350);
  }
  for (const [seat,p] of [a,b].entries()) {
    const target=seat?2:32, sign=seat?-1:1;
    const camp=p.last().buildings.find(b=>b[0]===target);
    assert.ok(camp);
    assert.equal(p.last().visible.includes(camp[3]*64+camp[2]),!seat);
    await p.shot("corner"+seat);
    await p.tap(4*sign,3*sign);
  }
  for (const [seat,p] of [a,b].entries()) {
    const target=seat?2:32;
    await p.wait(()=>p.packets.some(v=>v.receipt?.attack && v.receipt.cell===-target),3000);
    await p.wait(v=>v.buildings.some(b=>b[0]===target && b[4]<b[5]),8000);
    await p.shot("camp-hit"+seat);
  }
  console.log("PASS both seats attack the visible corner of a camp");
}

// Start from the actual spawn. Both phones follow their own chief.
export async function checkCombatTouch(a,b) {
  for (const p of [a,b]) await p.page.waitForSelector("#focus");
  for (const x of [23,28,30]) {
    for (const p of [a,b]) {
      const own=p.last().actors.find(v=>v.cargo);
      await p.tap((p===a?x:63-x)-own.fields[0],0);
    }
    for(const p of [a,b]) await p.wait(v=>v?.actors?.find(actor=>actor.cargo).fields[0]===(p===a?x:63-x));
    await a.page.waitForTimeout(350);
  }
  await a.tap(3,-1);
  await b.tap(-3,1);
  for (const [seat,p] of [a,b].entries()) {
    await p.wait(()=>p.packets.some(v=>v.receipt?.attack && v.receipt.cell===(seat?1:51)),4000);
    await p.wait(v=>v.actors.filter(a=>a.fields[13]<a.fields[14]).length>=2,9000);
    await p.shot("combat"+seat);
  }
  await a.wait(v=>v.actors.length<12,25000);
  const loser = a.last().actors.some(actor=>actor.id===1)?b:a;
  await loser.page.waitForSelector(".hud-build-button",{state:"hidden",timeout:3000});
  await loser.page.locator("#focus").tap();
  await loser.page.waitForSelector(".hud-build-button",{timeout:3000});
  console.log("PASS touch attack in both languages, casualties and refocus on survivor");
}
