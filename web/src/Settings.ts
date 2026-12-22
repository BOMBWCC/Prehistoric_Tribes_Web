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
 * - head info: the original command bar's INFO switch f.aq:B -- which villagers show their health
 *   bar and skill badge (0 all, 1 the selected or pointed-at one, 2 none: the original's start
 *   value; a hurt villager's bar shows anyway);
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

/** Adds the panel; returns the function that opens it. */
export function attachSettings(app: HTMLElement, screen: WideScreen, runtime: LegacyRuntimeState): () => void {
  screen.zoomOut = readZoom();
  const game = runtime.game;

  // The UI design's card ("提示与消息" E, 2026-10-27): the settings plate on top, a row per setting
  // (icon, words, control), ✕ on the top edge; changes apply at once.
  const art = (path: string, cls = "") => `<img${cls ? ` class="${cls}"` : ""} src="hd/${path}.webp" alt="">`;
  const dialog = document.createElement("dialog");
  dialog.className = "card settings";
  dialog.dataset.uiLabel = "menu.settings";
  dialog.innerHTML = `
    <form method="dialog">
      ${art("ui/deco-vine", "deco top")}${art("ui/deco-grass", "deco bottom")}
      <span class="plate">${art("ui/plate-normal")}${art("ui/glyph-settings", "glyph")}</span>
      <div class="rows">
        <label>${art("menu/sound-on")}<span data-ui="settings.music"></span><input type="checkbox" name="music"></label>
        <label>${art("ui/glyph-help")}<span data-ui="settings.hints"></span><input type="checkbox" name="hints"></label>
        <label>${art("ui/heart")}<span data-ui="settings.overhead"></span>
          <select name="info">
            <option value="0" data-ui="settings.overheadAll"></option>
            <option value="1" data-ui="settings.overheadSelected"></option>
            <option value="2" data-ui="settings.overheadHurt"></option>
          </select>
        </label>
        <label>${art("ui/cmd-map")}<span><span data-ui="settings.zoom"></span><output name="zoomText"></output></span><input type="range" name="zoom" min="0" step="1"></label>
      </div>
      <button class="corner no" value="close" data-ui-label="a11y.close">${art("ui/btn-close")}</button>
    </form>`;
  const form = dialog.querySelector("form")!;
  const slider = form.elements.namedItem("zoom") as HTMLInputElement;
  const text = form.elements.namedItem("zoomText") as HTMLOutputElement;
  const music = form.elements.namedItem("music") as HTMLInputElement;
  const hints = form.elements.namedItem("hints") as HTMLInputElement;
  const info = form.elements.namedItem("info") as HTMLSelectElement;

  music.addEventListener("change", () => { if (music.checked !== (game.eByte !== 0)) toggleOption(runtime, 1); });
  hints.addEventListener("change", () => { if (hints.checked !== (game.lInt !== 0)) toggleOption(runtime, 3); });
  info.addEventListener("change", () => { game.frameLayoutAq = Number(info.value); });

  const show = () => {
    music.checked = game.eByte !== 0;
    hints.checked = game.lInt !== 0;
    info.value = String(game.frameLayoutAq);
    const levels = screen.zoomLevels();
    slider.max = String(levels.length - 1);
    slider.value = String(Math.min(screen.zoomOut, levels.length - 1));
    const view = screen.viewTiles(levels[Number(slider.value)]!);
    text.value = ui("settings.zoomTiles", { columns: view.columns, rows: view.rows });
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
