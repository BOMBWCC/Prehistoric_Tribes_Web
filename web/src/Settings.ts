import type { LegacyRuntimeState } from "./core/LegacyRuntimeState";
import { ui } from "./text/UiText";
import { stepAs } from "./ui/UiRuntime";
import type { WideScreen } from "./WideScreen";

/**
 * The settings panel (phase 3, user 2026-10-17; not in the original), opened from the game menu
 * at the top right (Hud.ts) while the game is paused:
 *
 * - music and hints: the original OPTIONS screen's two switches, flipped by its own f.as()
 *   (music e:B 0 / 2, hints l:I 0 / 1), then saved by toggleOption;
 * - head info: f.aq:B controls job icons. Selected and low-health villagers
 *   still show their health bars in all three modes;
 * - view size: each step is a whole number of device pixels per game pixel; a pinch on the map
 *   (2026-10-29) zooms between the steps until the slider is moved again.
 */

const ZOOM_KEY = "pt.zoomOut";
const MUSIC_KEY = "pt.music";

export function savedMusic(): boolean {
  try { return localStorage.getItem(MUSIC_KEY) === "on"; } catch { return false; }
}

/** Both menus use the same options and persistence. Only hints are in the progress record. */
export function toggleOption(runtime: LegacyRuntimeState, row: 1 | 3): void {
  const game = runtime.game;
  const cursor = game.Z;
  game.Z = row;
  try { stepAs(runtime); } finally { game.Z = cursor; }
  if (row === 1) {
    try { localStorage.setItem(MUSIC_KEY, game.eByte ? "on" : "off"); } catch { /* Session only. */ }
  } else runtime.saveOriginalResourceAction(0);
}

function readZoom(): number {
  try {
    return Math.max(0, Number(localStorage.getItem(ZOOM_KEY)) || 0);
  } catch {
    return 0;
  }
}

// Draw the same three layered emblems in Settings and its illustrated help.
export const overheadIcons = [
  ["settings.overheadAll", "cmd-villagers"],
  ["settings.overheadSelected", "pt-man", "selection-corners"],
  ["settings.overheadHurt", "heart", "bandage"],
] as const;

export function overheadArt([, face, mark]: typeof overheadIcons[number]): string {
  const base = `<img src="hd/ui/${face}.webp" alt="">`;
  return base + (mark ? `<img src="hd/ui/${mark}.webp" class="${mark === "selection-corners" ? "corners" : ""}" alt="">` : "");
}

/** Adds the panel; returns the function that opens it. */
export function attachSettings(app: HTMLElement, screen: WideScreen, runtime: LegacyRuntimeState): () => void {
  screen.zoomOut = readZoom();
  const game = runtime.game;

  // The UI design's card ("提示与消息" E, 2026-10-27): the settings plate on top, a row per setting
  // (icon and control), ✕ on the top edge; changes apply at once.
  const art = (path: string, cls = "") => `<img${cls ? ` class="${cls}"` : ""} src="hd/${path}.webp" alt="">`;
  const dialog = document.createElement("dialog");
  dialog.className = "card settings";
  dialog.dataset.uiLabel = "menu.settings";
  dialog.innerHTML = `
    <form method="dialog">
      ${art("ui/deco-vine", "deco top")}${art("ui/deco-grass", "deco bottom")}
      <span class="plate">${art("ui/plate-normal")}${art("ui/glyph-settings", "glyph")}</span>
      <div class="rows">
        <label class="row">
          ${art("menu/sound-on", "sound-on")}${art("menu/sound-off", "sound-off")}
          <input type="checkbox" name="music" data-ui-label="settings.music">
        </label>
        <label class="row">
          ${art("ui/glyph-help")}
          <input type="checkbox" name="hints" data-ui-label="settings.hints">
        </label>
        <div class="row" role="radiogroup" data-ui-label="settings.overhead">
          ${art("ui/heart")}
          <div class="modes">
            ${overheadIcons.map((group, index) =>
              `<label><input type="radio" name="info" value="${index}" data-ui-label="${group[0]}">${overheadArt(group)}</label>`
            ).join("")}
          </div>
        </div>
        <label class="row">
          ${art("ui/cmd-map")}
          <span class="zoom"><input type="range" name="zoom" min="0" step="1" data-ui-label="settings.zoom"><output name="zoomText"></output></span>
        </label>
      </div>
      <button class="corner no" value="close" data-ui-label="a11y.close">${art("ui/btn-x")}</button>
    </form>`;
  const form = dialog.querySelector("form")!;
  const slider = form.elements.namedItem("zoom") as HTMLInputElement;
  const text = form.elements.namedItem("zoomText") as HTMLOutputElement;
  const music = form.elements.namedItem("music") as HTMLInputElement;
  const hints = form.elements.namedItem("hints") as HTMLInputElement;
  const modes = form.querySelectorAll<HTMLInputElement>('input[name="info"]');

  music.addEventListener("change", () => { if (music.checked !== (game.eByte !== 0)) toggleOption(runtime, 1); });
  hints.addEventListener("change", () => { if (hints.checked !== (game.lInt !== 0)) toggleOption(runtime, 3); });
  modes.forEach(mode => mode.addEventListener("change", () => {
    if (mode.checked) game.frameLayoutAq = Number(mode.value);
  }));

  const show = () => {
    music.checked = game.eByte !== 0;
    hints.checked = game.lInt !== 0;
    modes.forEach(mode => { mode.checked = Number(mode.value) === game.frameLayoutAq; });
    const levels = screen.zoomLevels();
    slider.max = String(levels.length - 1);
    slider.value = String(Math.min(screen.zoomOut, levels.length - 1));
    const view = screen.viewTiles(levels[Number(slider.value)]!);
    text.value = `${view.columns} × ${view.rows}`;
    slider.setAttribute("aria-valuetext", ui("settings.zoomTiles", { columns: view.columns, rows: view.rows }));
  };
  slider.addEventListener("input", () => {
    screen.zoomOut = Number(slider.value);
    screen.pinchScale = 0;
    try { localStorage.setItem(ZOOM_KEY, slider.value); } catch { /* not saved */ }
    show();
  });
  // Keys pressed in the panel must not reach the game.
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.addEventListener("keyup", (event) => event.stopPropagation());

  app.append(dialog);
  return () => { show(); dialog.showModal(); };
}
