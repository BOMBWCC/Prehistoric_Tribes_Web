import type { LegacyRuntimeState } from "../src/core/LegacyRuntimeState";
import { BLD_KIND, BLD_X, BLD_Y, UNIT_HELD_ITEM } from "../src/core/DenseLayout";
import { BUILDING_KEYS, ui } from "../src/text/UiText";
import { BUILDING_ICONS } from "../src/ui/BuildingStatus";
import { get } from "./selection";
import { swapSeat, type View } from "./shared";

const img = (name:string) => `<img src="hd/ui/${name}.webp" alt="">`;

export function trainingPanel(rt: LegacyRuntimeState, say:(key:string,ms?:number)=>void,
  send:(x:number,y:number,train:"join"|"leave",ids:number[])=>void) {
  const e = rt.denseState, sheet = get("#training"), row = get("#training .hud-sheet-row");
  const close = get("#training .hud-sheet-close");
  let school = 0, previous = "";
  function dismiss() {
    school = 0;
    sheet.hidden = true;
    previous = "";
    say("");
  }
  close.setAttribute("aria-label",ui("a11y.close"));
  close.onclick = dismiss;

  function update(view:View) {
    if (!school) return;
    const status = view.schools[school+30*view.seat];
    if (!status) return dismiss();
    const key = JSON.stringify(status);
    if (key === previous) return;
    previous = key;
    const kind = e[BLD_KIND+school];
    sheet.setAttribute("aria-label",ui(BUILDING_KEYS[kind]));
    row.innerHTML = img("ub-"+BUILDING_ICONS[kind]);
    for(let slot=0;slot<status.capacity;slot++) {
      const member = status.members[slot];
      const button = document.createElement("button");
      button.className = "hud-item";
      row.append(button);
      if (!member) {
        button.innerHTML = img("empty-hand");
        button.classList.add("vacant");
        button.setAttribute("aria-label",ui("duel.selectWorker"));
        button.onclick = () => { dismiss(); say("duel.trainHint",2800); };
        continue;
      }
      const id = swapSeat(member.id,view.seat);
      const face = id === 1 ? "pt-chief" : member.gender ? "pt-woman" : "pt-man";
      const icon = kind === 1 ? "club" : kind === 5 ? "sk-spear" : "sk-eyes";
      button.dataset.id = String(id);
      button.dataset.inside = String(member.inside);
      button.innerHTML = img(face) +
        '<span class="action">'+img(member.inside ? icon : "sk-legs")+'</span>' +
        '<span class="n">'+img("digit-"+member.level)+'</span>';
      button.disabled = !member.canLeave;
      button.setAttribute("aria-label",ui(member.canLeave ? "duel.leaveTraining" : "duel.training",
        {id,n:member.level}));
      if (member.canLeave) {
        button.innerHTML += '<span class="exit">'+img("back")+'</span>';
        button.onclick = () => send(e[BLD_X+school],e[BLD_Y+school],"leave",[id]);
      }
    }
  }
  function open(id:number,view:View,ids:number[]) {
    dismiss();
    const status = view.schools[id+30*view.seat];
    if (!status) return;
    school = id;
    sheet.hidden = false;
    update(view);
    if (!ids.length) return say("duel.trainHint",2800);
    if (status.members.length >= status.capacity) return say("duel.schoolFull",2300);
    const candidates = ids.filter(id=>!status.members.some(m=>swapSeat(m.id,view.seat)===id));
    if (!candidates.length) return;
    const kind = e[BLD_KIND+id];
    if (kind === 1 && !candidates.some(n=>e[UNIT_HELD_ITEM+n]===0)) return say("duel.trainClub",2500);
    if (kind === 5 && !candidates.some(n=>[1,2].includes(e[UNIT_HELD_ITEM+n]))) return say("duel.trainRange",2500);
    send(e[BLD_X+school],e[BLD_Y+school],"join",candidates);
  }
  return {open,update,dismiss,get active(){return !!school;}};
}
