import type { LegacyRuntimeState } from "../src/core/LegacyRuntimeState";
import { UNIT_HP, UNIT_Y, UNIT_GENDER, UNIT_SELECTION, UNIT_HELD_ITEM } from "../src/core/DenseLayout";
import { SQUADS, members, writeSquad, type SquadRow } from "../src/ui/TouchSquads";
import { ui } from "../src/text/UiText";
import { roster, weaponArt } from "./shared";

export const get = (s: string) => document.querySelector<HTMLElement>(s)!;
const img = (name: string, cls: string) => `<img src="hd/ui/${name}.webp" alt="" class="${cls}">`;

// Selection and squad membership are private to the browser. Only an explicit
// move/work command ever converts these local ids back to server ids.
export function selection(rt: LegacyRuntimeState, changed: (follow: boolean) => void) {
  const e = rt.denseState, rows = rt.mainArrays.aByte;
  const sheet = get("#squad"), group = get(".hud-group"), prompt = get(".hud-squad-question");
  const close = get("#squad .hud-sheet-close"), ok = get("#squad .hud-sheet-tick"), dock = get(".hud-squads");
  const portrait = (id: number) => id === 1 ? "pt-chief" : e[UNIT_GENDER+id] ? "pt-woman" : "pt-man";
  let ids: number[] = [], source = -1;
  let question: {row: SquadRow; disband: boolean} | undefined;
  for (const row of [...SQUADS,4]) rows[row].fill(0);
  close.setAttribute("aria-label",ui("a11y.close"));
  ok.setAttribute("aria-label",ui("a11y.ok"));

  function draw() {
    sheet.hidden = !question && source === -1;
    group.hidden = !!question;
    ok.hidden = prompt.hidden = !question;
    get("#focus").hidden = !!question;
    for (const {chip,row,count} of chips) {
      const n = row-1, size = members(rt,row).length;
      chip.hidden = !size && source !== 4;
      chip.disabled = !!question;
      chip.classList.toggle("plus", !size);
      chip.classList.toggle("active", source === row);
      chip.setAttribute("aria-pressed", String(source === row));
      chip.setAttribute("aria-label", ui(size ? "hud.squad" : "a11y.newSquad", {n,count:size}));
      count.innerHTML = size ? Array.from(String(size), d => img("digit-"+d,"")).join("") : "";
    }
  }

  const held = document.createElement("img");
  held.className = "held";
  get("#focus").append(held);
  function updateWeapons() {
    const item = ids.length === 1 ? weaponArt[e[UNIT_HELD_ITEM+ids[0]]] : undefined;
    held.hidden = !item;
    if (item && held.dataset.item !== item) {
      held.dataset.item = item;
      held.src = "hd/ui/"+item+".webp";
    }
    for (const button of Array.from(group.querySelectorAll<HTMLElement>(".hud-member"))) {
      const icon = weaponArt[e[UNIT_HELD_ITEM+Number(button.dataset.id)]] ?? "empty-hand";
      if (button.dataset.item === icon) continue;
      button.dataset.item = icon;
      button.querySelector("img.weapon")!.setAttribute("src","hd/ui/"+icon+".webp");
    }
  }

  function pick(list: number[], row = -1, follow = false) {
    ids = list;
    source = row;
    question = undefined;
    rows[4].fill(0);
    if (row === 4) rows[4].set(list);
    for (const id of roster[0]) e[UNIT_SELECTION+id] = row > 0 && ids.includes(id) ? row : 0;
    rt.game.kByte = ids[0] ?? 0;
    rt.game.barMode = ids.length ? 1 : 0;
    rt.game.selectionGroup = row;
    get("#focus img").setAttribute("src","hd/ui/"+portrait(ids[0] ?? 1)+".webp");
    group.replaceChildren(...ids.map(id => {
      const entry = document.createElement("button");
      entry.className = "hud-item hud-member";
      entry.dataset.id = String(id);
      entry.setAttribute("aria-label",ui("duel.focus")+" "+id);
      entry.innerHTML = img(portrait(id),"") + img("empty-hand","weapon");
      entry.onclick = () => pick([id],-1,true);
      return entry;
    }));
    updateWeapons();
    group.scrollLeft = 0;
    draw();
    changed(follow);
  }

  function commit(row: SquadRow, disband: boolean) {
    writeSquad(rt,row,disband ? [] : ids);
    if (!disband) pick(members(rt,row),row);
    else if (source === row) pick([]);
    else { question = undefined; draw(); }
  }
  function ask(row: SquadRow, disband: boolean) {
    question = {row,disband};
    prompt.textContent = ui(disband ? "confirm.disbandSquad" : "confirm.replaceSquad", {n:row-1});
    if (!disband) {
      const other = row === 2 ? 3 : 2, old = members(rt,other);
      const count = old.filter(id => ids.includes(id)).length;
      if (count) prompt.textContent += " " + ui("confirm.transfer", {n:other-1,count,left:old.length-count});
    }
    draw();
  }
  close.onclick = () => {
    if (question) { question = undefined; draw(); }
    else pick([]);
  };
  ok.onclick = () => { if (question) commit(question.row,question.disband); };

  const chips = SQUADS.map(row => {
    const chip = document.createElement("button");
    chip.className = "hud-squad";
    chip.style.gridRow = chip.dataset.squad = String(row-1);
    chip.innerHTML = img("cmd-villagers","head")+img("digit-"+(row-1),"number")+
      img("squad-plus","add")+'<span class="count"></span>';
    let timer = 0;
    chip.oncontextmenu = event => event.preventDefault();
    chip.onpointerdown = () => {
      if (members(rt,row).length) timer = window.setTimeout(() => ask(row,true),450);
    };
    chip.onpointerup = chip.onpointerleave = chip.onpointercancel = () => clearTimeout(timer);
    chip.onclick = () => {
      if (question) return;
      if (source !== 4) pick(members(rt,row),row,true);
      else if (members(rt,row).length) ask(row,false);
      else commit(row,false);
    };
    dock.append(chip);
    return {chip,row,count:chip.querySelector(".count")!};
  });
  function firstAlive() {
    return roster[0].find(id=>e[UNIT_HP+id]>0 && rt.gridC[e[UNIT_Y+id]]?.[e[id]]===id);
  }
  function removeLost(lost:number[]) {
    const keep = ids.filter(id=>!lost.includes(id));
    if (keep.length !== ids.length) pick(keep,keep.length ? source : -1);
    else draw();
  }
  function save() {
    return {ids,source,squads:SQUADS.map(row=>members(rt,row))};
  }
  function restore(saved:ReturnType<typeof save>,follow:boolean) {
    // Restore local ids only after applying the new authoritative roster.
    const alive=(list:number[])=>list.filter(id=>roster[0].includes(id) && e[UNIT_HP+id]>0);
    for (const [i,row] of SQUADS.entries()) writeSquad(rt,row,alive(saved.squads[i]));
    const list=alive(saved.ids);
    pick(list,list.length ? saved.source : -1,follow && list.length>0);
  }
  return {save, restore, pick, firstAlive, removeLost, updateWeapons, get ids() { return ids; }, get asking() { return !!question; }};
}
