import type { LegacyRuntimeState } from "../src/core/LegacyRuntimeState";
import type { WideScreen } from "../src/WideScreen";
import type { Tile } from "../src/TouchMap";
import { hdArt } from "../src/render/HdArt";
import { BUILDING_KEYS, ui } from "../src/text/UiText";
import { BUILDING_ICONS, price } from "../src/ui/BuildingStatus";
import { buildKinds, siteType, SIZE, type View } from "./shared";
import { get } from "./selection";

export function construction(rt: LegacyRuntimeState, screen: WideScreen,
  redraw: () => void, send: (area: Tile, kind: number) => void, status: (short: boolean) => void, current: () => View | undefined) {
  const touch = rt.touchMap!, g = rt.game;
  const open = get(".hud-build-button"), sheet = get("#build");
  const close = get("#build .hud-sheet-close"), confirm = get("#build .hud-sheet-tick") as HTMLButtonElement;
  const ghost = get(".hud-ghost"), patch = get(".hud-ghost .patch");
  const picture = get(".hud-ghost img") as HTMLImageElement;
  let kind = -1, previous = 0;
  open.setAttribute("aria-label",ui("a11y.build"));
  confirm.setAttribute("aria-label",ui("a11y.place"));
  close.setAttribute("aria-label",ui("a11y.cancel"));

  const cards = buildKinds.map(k => {
    const card = document.createElement("button");
    card.className = "hud-card";
    card.dataset.kind = String(k);
    card.setAttribute("aria-label",ui(BUILDING_KEYS[k]));
    const costs = price(rt,k).map((n,i) => !n ? "" :
      `<span><img src="hd/ui/icon-${["wood","stone","bones"][i]}.webp" alt=""><span class="n">` +
      Array.from(String(n),d=>`<img src="hd/ui/digit-${d}.webp" alt="${d}">`).join("")+"</span></span>").join("");
    card.innerHTML = `<span class="pic"><img src="hd/ui/ub-${BUILDING_ICONS[k]}.webp" alt=""></span><span class="cost">${costs}</span>`;
    card.onclick = () => {
      kind = k;
      const stock = current();
      if (stock) status(price(rt,k).some((n,i) => n > [stock.wood,stock.stone,stock.bones][i]));
      for (const button of cards) button.setAttribute("aria-pressed",String(button === card));
      g.barMode = 3;
      g.cSInt = siteType(rt,k);
      picture.src = "hd/buildings/"+k+"-1.webp";
      redraw();
    };
    get("#build .hud-sheet-list").append(card);
    return card;
  });

  function update() {
    if (sheet.hidden) return;
    const area = touch.footprint();
    ghost.hidden = confirm.hidden = !area;
    if (!area) return;
    const {column:x,row:y,columns:w,rows:h} = area;
    const a = screen.tileToCss(x,y), b = screen.tileToCss(x+w,y+h);
    const cx = (a.x+b.x)/2, cy = (a.y+b.y)/2;
    const onScreen = cx >= 0 && cx < screen.element.clientWidth && cy > 42 && cy < screen.element.clientHeight-112;
    const valid = onScreen && x>=2 && y>=2 && x+w<=SIZE-2 && y+h<=SIZE-2 && touch.validate();
    ghost.classList.toggle("blocked",!valid);
    confirm.disabled = !valid;
    Object.assign(patch.style,{left:a.x+"px",top:a.y+"px",width:b.x-a.x+"px",height:b.y-a.y+"px"});
    const scale = (b.x-a.x)/(w*22*hdArt.scale());
    const width = picture.naturalWidth*scale, height = picture.naturalHeight*scale;
    Object.assign(picture.style,{left:cx-width/2+"px",top:b.y-height+"px",width:width+"px",height:height+"px"});
  }
  picture.onload = update;
  function dismiss() {
    if (sheet.hidden) return;
    sheet.hidden = ghost.hidden = true;
    touch.preview = null;
    g.barMode = previous;
    g.cSInt = 0;
    kind = -1;
    status(false);
    for (const card of cards) card.setAttribute("aria-pressed","false");
    redraw();
  }
  close.onclick = dismiss;
  confirm.onclick = () => {
    update();
    const area = touch.footprint();
    if (!area || confirm.disabled) return;
    send({x:area.column,y:area.row},kind);
    dismiss();
  };
  return {
    update, dismiss,
    get active() { return !sheet.hidden; },
    open() {
      previous = g.barMode;
      sheet.hidden = false;
      get("#build .hud-sheet-list").scrollLeft = 0;
      cards[0].click();
    },
    preview(tile: Tile) {
      touch.preview = tile;
      redraw();
    },
  };
}
