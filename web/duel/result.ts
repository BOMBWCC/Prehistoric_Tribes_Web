import { ui } from "../src/text/UiText";
import { get } from "./selection";
import type { MatchResult, Seat } from "./shared";

const image = (name:string) => '<img src="hd/'+name+'.webp" alt="">';

// Only the room decides the result. Each player sees their own tribe on the left.
export function showResult(seat:Seat, result:MatchResult) {
  const layer=get("#outcome"), board=get("#outcome .end-score");
  const verdict=result.winner==="draw" ? "draw" : result.winner===seat ? "won" : "lost";
  layer.dataset.verdict=verdict;
  get("#verdict").textContent=ui("duel."+verdict);
  const badge=get("#outcome .end-badge");
  badge.classList.add(verdict);
  badge.innerHTML=verdict==="won" ? image("ui/end-wreath")+image("ui/score-cup")
    : verdict==="lost" ? image("ui/icon-bones")+image("ui/notice-skull")
    : image("ui/spear")+image("ui/spear");

  board.setAttribute("aria-label",ui("duel.summary"));
  const sides=[seat,1-seat];
  board.querySelectorAll<HTMLElement>(".tribe").forEach((column,i)=>{
    const name=ui(i===0 ? "a11y.ours" : "a11y.theirs");
    column.innerHTML=image("ui/digit-"+(sides[i]+1));
    column.append(name);
    column.setAttribute("aria-label",name+" "+(sides[i]+1));
  });

  const caption=get("#outcome .end-caption");
  let selected: HTMLButtonElement | undefined;
  const metrics=[
    ["camp","duel.camp","buildings/3-1"],
    ["villagers","duel.survivors","ui/cmd-villagers"],
    ["buildings","duel.standing","ui/ub-hut"],
  ] as const;
  for (const [key,label,art] of metrics) {
    const row=document.createElement("div");
    row.className="end-row";
    row.dataset.metric=key;
    row.setAttribute("role","row");
    const values=sides.map(side=>{
      const cell=document.createElement("span");
      cell.className="end-value";
      cell.setAttribute("role","cell");
      cell.textContent=String(result.tribes[side][key]);
      return cell;
    });
    const head=document.createElement("div");
    head.setAttribute("role","rowheader");
    const icon=document.createElement("button");
    icon.className="end-metric";
    icon.innerHTML=image(art);
    icon.setAttribute("aria-label",ui(label));
    icon.setAttribute("aria-pressed","false");
    icon.onclick=()=>{
      selected?.setAttribute("aria-pressed","false");
      selected=selected===icon ? undefined : icon;
      caption.textContent=selected ? ui(label) : "";
      selected?.setAttribute("aria-pressed","true");
    };
    head.append(icon);
    row.append(values[0],head,values[1]);
    board.append(row);
  }
  get("#replay span").textContent=ui("duel.replay");
  get("#replay").onclick=()=>location.reload();
  layer.hidden=false;
  layer.focus();
}
