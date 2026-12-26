import { BLD_KIND } from "./core/DenseLayout";
import { BUILDING_ICONS } from "./ui/BuildingStatus";
import type { LegacyRuntimeState } from "./core/LegacyRuntimeState";
import { ALERT_KEYS, capitalise, ui } from "./text/UiText";
import type { TouchControls } from "./TouchControls";

/** The touch feed observes the game's queue. Attack notices come from the strike
 * observer, since the original queue reports only the first blow of a game. */
const MAX_LINES = 3;
const SHOW_MS = 5000;
const FADE_MS = 600;
const QUIET_MS = 15000;
/** The original repeats some messages while the cause lasts ("need resources!" every 50 frames):
 *  a message without a place is shown again only after this long. */
const REPEAT_MS = 30000;
const ATTACK_TYPE = 7;

/** Each queue type's icon (UI design "提示与消息" C, 2026-10-27; hd/ui): born, dead, building ready,
 *  enemy sighted, under attack, building lost, need resources, max buildings, max villagers. */
const TYPE_ICONS: Record<number, string> = {
  1: "pt-child", 2: "pt-child", 3: "notice-skull", 4: "notice-skull", 6: "club", 7: "mood-5", 8: "demolish", 9: "icon-stone", 10: "bld-hut", 11: "icon-people",
};

export function attachAlerts(app: HTMLElement, runtime: LegacyRuntimeState, touch: TouchControls) {
  const feed = document.createElement("div");
  feed.className = "notice-feed";
  feed.setAttribute("role", "log");
  feed.setAttribute("aria-live", "polite");
  app.append(feed);

  const lastShown = new Map<string, number>();
  type Entry = { line: HTMLElement; x: number; y: number; timer: number };
  const live = new Map<string, Entry>();
  const expire = (key: string, entry: Entry) => {
    if (live.get(key) !== entry) return;
    live.delete(key);
    window.clearTimeout(entry.timer);
    entry.line.inert = true;
    entry.line.classList.add("leaving");
    window.setTimeout(() => entry.line.remove(), FADE_MS);
  };

  // The full sentence remains the accessible name even for an icon-only event.
  const post = (text: string, x: number, y: number, attack: boolean, icon: string,
                caption = text, badge = "") => {
    if (!text) return;
    const located = x !== 0 || y !== 0;
    if (!located) {
      const now = performance.now();
      const key = text + "|" + icon;
      if (now - (lastShown.get(key) ?? -Infinity) < REPEAT_MS) return;
      lastShown.set(key, now);
    }
    const key = located ? "map:" + text : text;
    let entry = live.get(key);
    if (entry) {
      // Repeated sightings move the target. A resource shortage can change material.
      window.clearTimeout(entry.timer);
      const picture = entry.line.querySelector<HTMLImageElement>(".notice-icon img");
      if (icon && picture) picture.src = `hd/ui/${icon}.webp`;
      entry.x = x;
      entry.y = y;
      live.delete(key);
    } else {
      const line = document.createElement(located ? "button" : "div");
      line.className = attack ? "notice attack" : "notice";
      line.setAttribute("aria-label", text);
      if (icon) {
        const art = document.createElement("span");
        art.className = "notice-icon";
        art.innerHTML = `<img src="hd/ui/${icon}.webp" alt="">` +
          (badge ? `<img class="badge" src="hd/ui/${badge}.webp" alt="">` : "");
        line.append(art);
      }
      if (caption) {
        const words = document.createElement("span");
        words.textContent = caption;
        line.append(words);
      }
      const created = { line, x, y, timer: 0 };
      if (line instanceof HTMLButtonElement) {
        line.type = "button";
        line.insertAdjacentHTML("beforeend", '<img class="notice-go" src="hd/ui/resume-arrow.webp" alt="">');
        line.addEventListener("click", () => {
          if (line.inert) return;
          touch.focus(created.x, created.y);
          expire(key, created);
        });
      }
      entry = created;
    }
    live.set(key, entry);
    feed.append(entry.line);
    // Never stack a fourth plaque while earlier notices are fading out.
    if (live.size > MAX_LINES) {
      const [oldKey, old] = live.entries().next().value!;
      window.clearTimeout(old.timer);
      live.delete(oldKey);
      old.line.remove();
    }
    if (feed.childElementCount > MAX_LINES) feed.querySelector(".leaving")?.remove();
    const current = entry;
    current.timer = window.setTimeout(() => expire(key, current), SHOW_MS);
    return () => {
      if (live.get(key) !== current) return;
      window.clearTimeout(current.timer);
      live.delete(key);
      current.line.remove();
    };
  };

  let lastBlow = -Infinity;
  runtime.onTribeAttacked = (x, y) => {
    const now = performance.now();
    const quiet = now - lastBlow >= QUIET_MS;
    lastBlow = now;
    if (quiet) post(ui(ALERT_KEYS[ATTACK_TYPE]!), x, y, true, TYPE_ICONS[ATTACK_TYPE]!);
  };

  runtime.onMessage = (type, x, y, value) => {
    if (type === ATTACK_TYPE || type < 1 || type > 11) return;
    const name = capitalise(runtime.unitNames[value] ?? "");
    if ((type === 3 || type === 4) && value > 0 && value === runtime.mainArrays.aShort[0]?.[17]) {
      post(ui("chief.dead", { name }), x, y, false, "chief-hat");
      return;
    }
    const text = ui(ALERT_KEYS[type]!, { name });
    if (type === 5) {
      const id = -(runtime.gridC[y]?.[x] ?? 0);
      const kind = id > 0 && id <= 30 ? BUILDING_ICONS[runtime.denseState[BLD_KIND + id]] : undefined;
      post(text, x, y, false, kind && kind !== "chiefs-hut" ? "ub-" + kind : "bld-hut", "", "btn-tick");
      return;
    }
    const icon = type === 9 && value >= 2 && value <= 4
      ? ["icon-wood", "icon-stone", "icon-bones"][value - 2]
      : TYPE_ICONS[type] ?? "";
    post(text, x, y, false, icon, type <= 4 && name ? name : text);
  };

  // Posted on purpose (e.g. "game saved."): shown every time, not held back like repeats.
  const notify = (text: string, icon = "", alert = false, x = 0, y = 0) => {
    lastShown.delete(text + "|" + icon);
    return post(text, x, y, alert, icon);
  };
  const clear = () => {
    for (const entry of live.values()) window.clearTimeout(entry.timer);
    live.clear();
    lastShown.clear();
    lastBlow = -Infinity;
    feed.replaceChildren();
  };
  return { notify, clear };
}
