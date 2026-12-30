import type { LegacyRuntimeState } from "./core/LegacyRuntimeState";
import { missionKey, setLabel, ui } from "./text/UiText";
import { ZH_LANGUAGE } from "./text/LegacyZhText";
import { savedMusic, toggleOption } from "./Settings";
import { loadHelp } from "./HelpCard";
import { hdArt } from "./render/HdArt";
import type { WideScreen } from "./WideScreen";

/**
 * The start-up picture and the start menus (round 4, user 2026-10-22; design: canvas artboard
 * "开始菜单", art: docs/hd-art-handoff.md §6). Not in the original: a page over the game while the
 * original sits on its main menu (Q 0). After loading, apply the chosen rows directly and let
 * the game loop handle map entry, saved games and the opening story.
 *
 * - main: CAMPAIGN, CUSTOM, FRIEND ROOM, ABOUT (no back button);
 * - CAMPAIGN / CUSTOM: CONTINUE / NEW GAME when that mode has a save, else straight on; NEW GAME asks
 *   the original's "... will be lost! continue?" (YES / NO); then EASY / HARD; custom then the map;
 *   custom is open from the start (user 2026-11-03; the original wanted the tutorial passed first);
 * - ABOUT: menu legend and credits from the guide;
 * - language flag and sound at the top right, back at the bottom right, on every page but the
 *   splash and the loading bar. The loading bar takes at least LOADING_MS (user: entering the game
 *   is so quick it feels abrupt) and until every HD picture is loaded (BUG-057, user 2026-11-03:
 *   none fetched while playing); they start loading with the splash, the game only after them.
 *
 * Startup preferences are applied before the first game tick.
 */

const ART = "hd/menu/";
const LANGUAGE_KEY = "pt.language";
/** One row per language: the stored code, the flag (flag-<art>.webp), and the
 *  original's language list row. The menu icons are language-independent. */
const LANGUAGES = [
  { code: "en", art: "en", row: 0 },
  { code: "zh", art: "cn", row: ZH_LANGUAGE },
] as const;
const LOADING_MS = 1500;
/** Where each cloud is on its way across at the start, in seconds of its drift (styles.css). */
const CLOUD_START_S = [100, 75, 30, 60];
const MAPS = 5; // the custom maps, q 7..11 (the original's Q 9 list)
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* not kept */ } };

/** After initializeOriginalLoop, confirm the saved language (Q 14) and music (Q 16)
 *  directly so the first game tick starts on the main menu. */
export function applyStartupPreferences(runtime: LegacyRuntimeState): void {
  const code = read(LANGUAGE_KEY);
  runtime.game.Z = (LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]).row;
  runtime.stepDefaultAo();
  runtime.game.Z = 0;
  if (savedMusic()) runtime.stepDefaultAo();
  else runtime.stepDefaultAn();
}

type Page = "splash" | "main" | "mode" | "question" | "difficulty" | "maps" | "about" | "loading";

type StartPlan = { custom: boolean; resume: boolean; difficulty: 1 | 2; map: number };

/** Apply the web menu's confirmed choices. Stop at the load screen (Q 22). */
function beginGame(runtime: LegacyRuntimeState, plan: StartPlan): void {
  const game = runtime.game;
  const chooseRow = (row: number) => {
    game.Z = row;
    runtime.stepDefaultAo();
    runtime.stepDefaultAd();
  };
  chooseRow(0); // Play
  chooseRow(plan.custom ? 1 : 0);
  if (game.screen === 3) {
    chooseRow(plan.resume ? 0 : 1);
    if (plan.resume) return;
  }
  // The web menu already confirmed replacing campaign progress.
  if (game.screen === 16 && game.vInt === 62) chooseRow(0);
  chooseRow(plan.difficulty);
  if (plan.custom) {
    chooseRow(plan.map);
  } else {
    // With unlocked chapters the original shows a chapter list. A new web
    // campaign always starts at the first chapter with the tutorial enabled.
    if (game.screen === game.progressV) chooseRow(0);
    if (game.screen === 16 && game.vInt === 60) {
      chooseRow(0);
      // The chapter save precedes this prompt. Continue must restore the tutorial choice too.
      runtime.saveOriginalResourceAction(0);
    }
  }
}

export function attachStartMenu(
  app: HTMLElement,
  runtime: LegacyRuntimeState,
  screen: WideScreen,
  clearAlerts: () => void,
): { update(): void; covers(): boolean } {
  const game = runtime.game;
  const layer = document.createElement("div");
  layer.className = "start-menu";
  app.append(layer);

  let page: Page | null = "splash";
  const history: Page[] = [];
  let custom = false;
  let difficulty: 1 | 2 = 1;
  let loadingStart = 0;
  let pending: StartPlan | null = null;
  // Start these before the full art queue. Reuse the decoded nodes on
  // return from difficulty selection or on a language change.
  const previews = Array.from({ length: MAPS }, (_, i) => {
    const image = hdArt.menuPreview(i + 1);
    image.className = "start-map-picture";
    image.alt = "";
    image.draggable = false;
    return image;
  });
  void hdArt.preloadAll();

  const language = () => LANGUAGES.find((l) => l.row === runtime.language) ?? LANGUAGES[0];
  const picture = (name: string, cls: string) => `<img class="${cls}" src="${ART}${name}" alt="" draggable="false">`;

  const button = (cls: string, label: string, html: string, onClick: () => void, values?: Record<string, string | number>) => {
    const element = document.createElement("button");
    element.type = "button";
    element.className = cls;
    setLabel(element, label, values);
    element.innerHTML = html;
    element.addEventListener("click", onClick);
    return element;
  };
  const message = (key: string, tag: "span" | "p" = "p") => {
    const text = document.createElement(tag);
    text.className = "start-text";
    text.textContent = ui(key);
    return text;
  };
  const options = {
    campaign: ["start.campaign", "menu-scroll"],
    custom: ["start.custom", "cmd-map", "glyph-settings"],
    friends: ["duel.friends", "cmd-villagers", "digit-2"],
    about: ["start.about", "menu-info"],
    continue: ["start.continue", "glyph-save", "resume-arrow"],
    newgame: ["start.newgame", "cmd-map", "squad-plus"],
    easy: ["start.easy", "spear"],
    hard: ["start.hard", "spear", "spear", "spear"],
  } as const;
  type Option = keyof typeof options;
  const glyph = (key: Option) => {
    const [, ...art] = options[key];
    return `<span class="start-glyph ${key}">` +
      art.map(name => `<img src="hd/ui/${name}.webp" alt="" draggable="false">`).join("") + "</span>";
  };
  const item = (key: Option, onClick: () => void) => {
    const [label] = options[key];
    const control = button("start-item", label, glyph(key), onClick);
    if (key === "easy" || key === "hard") control.append(message(label, "span"));
    return control;
  };

  const go = (next: Page) => { if (page) history.push(page); show(next); };
  const back = () => show(history.pop() ?? "main");

  const hasSave = () => (custom ? game.actionWFlag : game.sByte > -1);
  const choose = (isCustom: boolean) => {
    custom = isCustom;
    go(hasSave() ? "mode" : "difficulty");
  };
  const start = (resume: boolean, map = 0) => {
    history.length = 0;
    pending = { custom, resume, difficulty, map };
    loadingStart = performance.now();
    show("loading");
    requestAnimationFrame(fill);
  };

  const toggleMusic = () => {
    toggleOption(runtime, 1);
    show(page!);
  };
  const nextLanguage = () => {
    const next = LANGUAGES[(LANGUAGES.indexOf(language()) + 1) % LANGUAGES.length];
    runtime.selectLanguage(next.row);
    runtime.loadLanguageResource(0);
    runtime.loadLanguageResource(1);
    game.H = true; // the original's own screens lay themselves out again in the new language
    write(LANGUAGE_KEY, next.code);
    show(page!);
  };

  const group = (cls: string, ...items: HTMLElement[]) => {
    const element = document.createElement("div");
    element.className = cls;
    element.append(...items);
    return element;
  };
  function about(): HTMLElement {
    const panel = document.createElement("section");
    panel.className = "start-about";
    setLabel(panel, "start.about");
    const title = document.createElement("h2");
    title.textContent = ui("start.about");
    const legend = document.createElement("div");
    legend.className = "start-legend";
    for (const key of ["campaign", "custom", "friends", "continue", "newgame"] as const) {
      const entry = document.createElement("span");
      entry.innerHTML = glyph(key);
      entry.append(ui(options[key][0]));
      legend.append(entry);
    }
    const body = document.createElement("p");
    panel.append(group("start-about-content", title, legend, body));
    // The same credits as the in-game guide. A language switch or Back detaches
    // the panel, so a slow response can only update its own copy.
    void loadHelp(runtime.language).then(help => {
      const credits = help.sections.flatMap(section => section.pages).find(p => p.id === "about");
      if (!credits) throw new Error("Missing credits");
      title.textContent = credits.title;
      body.textContent = credits.text;
    }).catch(() => { body.textContent = ui("a11y.helpUnavailable"); });
    return panel;
  }

  const mapCard = (index: number) => {
    const n = index + 1;
    const card = button("start-map", "start.map",
      `<span class="start-map-number"><img src="hd/ui/digit-${n}.webp" alt=""></span>`,
      () => start(false, index), { n, name: ui(missionKey(87 + index)) });
    const preview = previews[index]!;
    // Retry a failed early fetch when the player actually visits the list.
    if (preview.complete && !preview.naturalWidth) preview.src = preview.src;
    card.prepend(preview);
    return card;
  };

  /** The clouds over the cloudless sky (user 2026-10-28, UI design 2026-10-29): a CSS drift, each
   *  cloud started where it would be by now, so a new page does not put them back. */
  function clouds(): HTMLElement {
    const sky = document.createElement("div");
    sky.className = "start-clouds";
    for (let i = 1; i <= 4; i += 1) {
      const cloud = document.createElement("img");
      cloud.className = `start-cloud c${i}`;
      cloud.src = `${ART}cloud-${i}.webp`;
      cloud.alt = "";
      cloud.draggable = false;
      cloud.style.animationDelay = `${-(performance.now() / 1000 + CLOUD_START_S[i - 1]!)}s`;
      sky.append(cloud);
    }
    return sky;
  }

  function show(next: Page | null): void {
    page = next;
    layer.hidden = next === null;
    layer.dataset.page = next ?? "";
    if (next === null) return;
    layer.replaceChildren();
    layer.insertAdjacentHTML("beforeend", picture(next === "splash" ? "bg-splash.jpg" : "bg-menu-sky.jpg", "start-bg"));
    if (next !== "splash") layer.append(clouds());
    layer.insertAdjacentHTML("beforeend", picture("logo.webp", "start-logo"));
    if (next === "splash") {
      layer.insertAdjacentHTML("beforeend", picture("chars.webp", "start-chars"));
      return;
    }
    if (next === "loading") {
      layer.insertAdjacentHTML("beforeend",
        `<div class="start-loading">${picture("loading-empty.webp", "")}<div class="start-loading-fill">${picture("loading-full.webp", "")}</div></div>`);
      return;
    }

    if (next === "main") layer.append(group("start-options",
      item("campaign", () => choose(false)),
      item("custom", () => choose(true)),
      item("friends", () => location.assign("./duel.html")),
      item("about", () => go("about")),
    ));
    else if (next === "mode") layer.append(group("start-options", item("continue", () => start(true)), item("newgame", () => go("question"))));
    else if (next === "question") {
      const choices = document.createElement("div");
      choices.className = "start-choices";
      choices.append(
        button("start-choice", "a11y.yes", '<img src="hd/ui/btn-tick.webp" alt="">', () => go("difficulty")),
        button("start-choice", "a11y.no", '<img src="hd/ui/btn-x.webp" alt="">', back),
      );
      layer.append(group("start-warning", message(custom ? "confirm.save" : "confirm.newCampaign"), choices));
    }
    else if (next === "difficulty") {
      const pick = (level: 1 | 2) => () => { difficulty = level; if (custom) go("maps"); else start(false); };
      layer.append(group("start-options", item("easy", pick(1)), item("hard", pick(2))));
    } else if (next === "maps") {
      const list = document.createElement("div");
      list.className = "start-maps";
      for (let i = 0; i < MAPS; i += 1) list.append(mapCard(i));
      layer.append(list);
    } else if (next === "about") {
      layer.append(about());
    }

    const corner = document.createElement("div");
    corner.className = "start-corner";
    corner.append(
      button("start-round", "a11y.language", picture(`flag-${language().art}.webp`, ""), nextLanguage),
      button("start-round", game.eByte !== 0 ? "a11y.soundOn" : "a11y.soundOff", picture(game.eByte !== 0 ? "sound-on.webp" : "sound-off.webp", ""), toggleMusic),
    );
    layer.append(corner);
    if (next !== "main") layer.append(button("start-back", "a11y.back", picture("back.webp", ""), back));
  }

  /** The loading bar: fills over LOADING_MS at the least, as far as the pictures are loaded (most of
   *  it), and waits short of the end until the game is on. */
  function fill(): void {
    if (page !== "loading") return;
    const elapsed = (performance.now() - loadingStart) / LOADING_MS;
    const loaded = hdArt.preloaded();
    // Keep the simulation out of the loading animation, even on a warm cache.
    if (pending && elapsed >= 1 && loaded === 1) {
      beginGame(runtime, pending);
      pending = null;
    }
    const part = Math.min(elapsed, pending ? 0.9 * loaded : 1);
    const bar = layer.querySelector<HTMLElement>(".start-loading-fill");
    if (bar) bar.style.width = `${part * 100}%`;
    if (pending) requestAnimationFrame(fill);
  }

  /** Called every frame: the menu comes back whenever the original is on its main menu. */
  function update(): void {
    const mainMenu = game.loopMode !== 1 && game.screen === 0 && !screen.frozen;
    if (page === "loading") {
      if (!pending && (game.loopMode === 1 || game.screen === 18)) show(null);
      return;
    }
    if (page === null) {
      if (mainMenu) {
        clearAlerts();
        show("main");
      }
      return;
    }
    if (page === "splash") { if (mainMenu) show("main"); else if (game.loopMode === 1) show(null); return; }
    if (!mainMenu) show(null); // the keyboard took the original's own menus elsewhere
  }

  show("splash");
  return { update, covers: () => page !== null };
}
