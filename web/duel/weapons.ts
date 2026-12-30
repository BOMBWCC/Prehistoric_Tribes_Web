import type { LegacyRuntimeState } from "../src/core/LegacyRuntimeState";
import { BLD_KIND, BLD_X, BLD_Y, UNIT_GENDER } from "../src/core/DenseLayout";
import { price } from "../src/ui/BuildingStatus";
import { ui } from "../src/text/UiText";
import { get, type selection } from "./selection";
import { forgeCodes, swapSeat, weaponArt, type ArmsAction, type View } from "./shared";

const art = (name: string) => `<img src="hd/ui/${name}.webp" alt="">`;
const digits = (n: number) => Array.from(String(n),d=>art("digit-"+d)).join("");

export function weapons(rt: LegacyRuntimeState, selected: ReturnType<typeof selection>,
  say: (key:string,ms?:number)=>void,
  send: (x:number,y:number,action:ArmsAction,ids:number[])=>void) {
  const e = rt.denseState, panel = get("#weapons"), row = get("#weapons .hud-sheet-row");
  const close = get("#weapons .hud-sheet-close"), ok = get("#weapons .hud-sheet-tick");
  let current: View;
  let building = 0, aiming = -1, target = 0;
  let buttons: {code:number; button:HTMLButtonElement; minus:HTMLButtonElement}[] = [];
  const staff = document.createElement("button");
  staff.className = "hud-item staff";
  close.setAttribute("aria-label",ui("a11y.close"));
  ok.setAttribute("aria-label",ui("a11y.ok"));
  function short(code:number) {
    return price(rt,12+code).some((n,i)=>n>[current.wood,current.stone,current.bones][i]);
  }
  function issue(action:ArmsAction, ids:number[] = []) {
    send(e[BLD_X+building],e[BLD_Y+building],action,ids);
  }
  function dismiss() {
    panel.hidden = ok.hidden = true;
    building = target = 0;
    aiming = -1;
    say("");
  }
  close.onclick = dismiss;
  ok.onclick = () => {
    if (aiming < 0 || !target) return;
    issue({action:"equip",code:aiming},[target]);
    dismiss();
  };

  function update(view:View) {
    if (!building) return;
    current = view;
    const id = building+30*view.seat;
    const forge = view.armouries[id];
    if (!view.buildings.some(b=>b[0] === id && b[1] === e[BLD_KIND+building])) return dismiss();
    if (forge) {
      const worker = forge.worker && swapSeat(forge.worker,view.seat);
      const name = !worker ? "pt-man" : worker===1 ? "pt-chief" : e[UNIT_GENDER+worker] ? "pt-woman" : "pt-man";
      const state = [worker,name,forge.canRelease].join("/");
      if (staff.dataset.state !== state) {
        staff.dataset.state = state;
        staff.innerHTML = art(name) + '<span class="action">'+
          art(!worker ? "squad-plus" : forge.canRelease ? "back" : "sk-hammer")+'</span>';
        staff.setAttribute("aria-label",ui(!worker ? "duel.staff" : forge.canRelease ? "duel.release" : "duel.working"));
        staff.disabled = !!worker && !forge.canRelease;
        staff.onclick = () => {
          if (!worker && !selected.ids.length) return say("duel.selectWorker",2500);
          issue({action:worker ? "release" : "staff"},worker ? [worker] : selected.ids);
          const next = forgeCodes.find(code=>current.armouries[building+30*current.seat]?.counts[code]);
          if (!worker && next !== undefined && short(next)) say("duel.forgeShort",3000);
          else say("");
        };
      }
    }
    for (const {code,button,minus} of buttons) {
      const count = (forge?.counts ?? view.weapons)[code];
      const busy = forge?.busy === code;
      if (button.dataset.count !== String(count)) {
        button.dataset.count = String(count);
        button.querySelector(".quantity")!.innerHTML = digits(count);
        button.setAttribute("aria-label",ui("items."+weaponArt[code])+" "+count);
      }
      button.disabled = forge ? count >= 9 : !count;
      button.classList.toggle("active",busy || aiming===code);
      minus.hidden = !forge || count <= Number(busy);
    }
  }

  function open(id:number, view:View) {
    dismiss();
    building = id;
    const making = e[BLD_KIND+id] === 0;
    panel.hidden = false;
    panel.setAttribute("aria-label",ui(making ? "buildings.armoury" : "buildings.store"));
    row.replaceChildren();
    if (making) row.append(staff);
    buttons = (making ? forgeCodes : [0,1,2]).map(code => {
      const cell = document.createElement("div");
      cell.className = "weapon-slot";
      const button = document.createElement("button"), minus = document.createElement("button");
      button.className = "hud-item";
      button.dataset.code = String(code);
      button.innerHTML = art(weaponArt[code])+'<span class="n quantity"></span>';
      if (making) {
        const cost = price(rt,12+code).map((n,i) => n ?
          '<span>'+art("icon-"+["wood","stone","bones"][i])+'<span class="n">'+digits(n)+'</span></span>' : "").join("");
        button.innerHTML += '<span class="cost"><span class="line">'+cost+'</span></span>';
      }
      button.onclick = () => {
        if (making) {
          issue({action:"add",code});
          const state = current.armouries[building+30*current.seat];
          if (!state?.worker) say("duel.staffHint",3000);
          else if (short(code))
            say("duel.forgeShort",3000);
          else say("");
          return;
        }
        if (selected.ids.length && aiming < 0) {
          issue({action:"equip",code},selected.ids);
          dismiss();
        } else {
          aiming = code;
          target = 0;
          ok.hidden = true;
          say("duel.selectWorker");
          for (const entry of buttons) entry.button.classList.toggle("active",entry.code === code);
        }
      };
      minus.className = "reduce";
      minus.setAttribute("aria-label",ui("a11y.fewer")+" "+ui("items."+weaponArt[code]));
      minus.onclick = () => issue({action:"remove",code});
      cell.append(button,minus);
      row.append(cell);
      return {button,minus,code};
    });
    if (making) {
      const state = view.armouries[id+view.seat*30];
      say(!state?.worker ? "duel.staffHint" : "duel.makeHint",3200);
    } else if (!view.weapons.some(Boolean)) say("duel.empty",2500);
    update(view);
  }
  function tap(id:number, view:View) {
    if (aiming >= 0 && id>0 && id<=50) {
      target = id;
      selected.pick([id]);
      ok.hidden = false;
      update(view);
      return;
    }
    dismiss();
  }
  return {open,dismiss,update,tap,get active(){return !panel.hidden;}};
}
