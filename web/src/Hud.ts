import type { LegacyRuntimeState } from "./core/LegacyRuntimeState";
import { OriginalKey } from "./platform/Input";
import { oldArt } from "./platform/OldArt";
import { BUILDING_KEYS, capitalise, labelKey, messageKey, setLabel, ui } from "./text/UiText";
import { BUILDING_ICONS, previewKind, price } from "./ui/BuildingStatus";
import { BLD_KIND, RES_KIND, UNIT_AGE, UNIT_CARRY_AMOUNT, UNIT_CARRY_KIND, UNIT_ENERGY, UNIT_FOOD, UNIT_GENDER, UNIT_HELD_ITEM, UNIT_HOME_X, UNIT_HOME_Y, UNIT_HP, UNIT_MAX_HP, UNIT_OFFSET_X, UNIT_OFFSET_Y, UNIT_TARGET_X, UNIT_TARGET_Y, UNIT_TYPE, UNIT_X, UNIT_Y } from "./core/DenseLayout";
import type { PauseItem, TouchControls } from "./TouchControls";
import { SHEET_HEIGHT, type WideScreen } from "./WideScreen";
import { villagerPanelOf } from "./render/WideView";
import { idle } from "./ui/WorkOrders";
import { members, SQUADS, type SquadRow } from "./ui/TouchSquads";
import { attachMiniMap } from "./MiniMap";
import { hdArt } from "./render/HdArt";

/** The round-3 UI's pictures (scripts/import-hd.mjs copies them from design/). */
const UI = "hd/ui/";

/**
 * The touch HUD (phase 3, approved by the user 2026-10-17; not in the original), replacing the row
 * of virtual buttons under the screen:
 *
 * - top right, at the resource bar's right end: the game menu. Opening it pauses the game -- it
 *   enters the original's pause menu, while the screen keeps the map -- and drops down Save, Load,
 *   Settings, Help, Quit. The HUD handles confirmations, notices, settings and help. Tapping elsewhere or
 *   the icon again closes it and the game goes on (the original's RESUME);
 * - the top bar: HD counters (round 3);
 * - bottom right, for the right thumb (round 3): the build button (it opens the original's build
 *   cards, shown as the build list in the bottom sheet), the command button above it (call to arms,
 *   form up, the map -- the original's command bar items) and the squads at the right edge (the
 *   original's 7 / 9 groups); hold a saved squad to disband it;
 * - cancel clears the selection or closes the open panel;
 * - placing a building: ✕ goes back to the list. ✓ on the prompt confirms a valid site;
 * - a building's bar (one tap on it) as the building panel in the bottom sheet, ✓ left of its ✕
 *   when something waits for confirming; a weapon or spell for a villager is aimed by tapping one.
 */

export function attachHud(
  app: HTMLElement,
  runtime: LegacyRuntimeState,
  screen: WideScreen,
  touch: TouchControls,
  openSettings: () => void,
  openHelp: () => void,
  notify: (text: string, icon?: string, alert?: boolean) => (() => void) | undefined,
): { update(advance?: boolean): void; track(): void } {
  const game = runtime.game;
  const hud = document.createElement("div");
  hud.className = "hud";
  app.append(hud);

  const button = (className: string, text: string, label?: string) => {
    const element = document.createElement("button");
    element.type = "button";
    element.className = className;
    element.textContent = text;
    if (label) setLabel(element, label);
    return element;
  };

  // ---- the top bar (round 3, user 2026-10-20): the HD bar, its resource icons and digits (people
  // up to 99 / 99, each resource up to 999) -- the original's f.a(byte,int,int) for command 0 shows
  // a:[[S row 0 at t146[0..4] (people, food, wood, stone, bones) and the living space, row 0 [16] ----
  const bar = document.createElement("div");
  bar.className = "hud-bar";
  bar.hidden = true;
  bar.innerHTML = `<img class="hud-bar-bg" src="${UI}bar-bg.webp" alt=""><img class="hud-bar-deco left" src="${UI}deco-top-left.webp" alt=""><img class="hud-bar-deco right" src="${UI}deco-top-right.webp" alt="">`;
  const counters = ([["people", "a11y.people"], ["food", "a11y.food"], ["wood", "a11y.wood"], ["stone", "a11y.stone"], ["bones", "a11y.bones"]] as const).map(([icon, name]) => {
    const group = document.createElement("div");
    group.className = `hud-count ${icon}`;
    group.setAttribute("role", "img");
    group.innerHTML = `<img src="${UI}icon-${icon}.webp" alt="">`;
    const digits = document.createElement("span");
    group.append(digits);
    bar.append(group);
    return { group, digits, name, text: "" };
  });
  const drawCounts = () => {
    const row = runtime.mainArrays.aShort[0];
    const table = runtime.packedOffsets[146] ?? 0;
    const value = (i: number) => row?.[runtime.packedBytes[table + i] ?? 0] ?? 0;
    const texts = [
      `${Math.min(99, value(0))}/${Math.min(99, row?.[16] ?? 0)}`,
      ...[1, 2, 3, 4].map((i) => String(Math.min(999, Math.max(0, value(i))))),
    ];
    counters.forEach((counter, i) => {
      const text = texts[i]!;
      if (text === counter.text) return;
      counter.text = text;
      counter.group.setAttribute("aria-label", `${ui(counter.name)} ${text}`);
      counter.digits.innerHTML = Array.from(text, (c) => `<img src="${UI}digit-${c === "/" ? "slash" : c}.webp" alt="">`).join("");
    });
  };

  // ---- top right: the game menu, which pauses the game: a stone plate (pressed while open), the
  // items as plates with glyphs dropping down under it ----
  const menuButton = button("hud-menu-button", "", "a11y.gameMenu");
  const pausePlate = (glyph: string) =>
    `<img class="up" src="${UI}plate-normal.webp" alt=""><img class="down" src="${UI}plate-pressed.webp" alt="">${glyph}`;
  menuButton.innerHTML = pausePlate(
    `<img class="glyph pause" src="${UI}pause-bones.webp" alt=""><img class="glyph resume" src="${UI}resume-arrow.webp" alt="">`);
  const menuList = document.createElement("div");
  menuList.className = "hud-menu";
  menuList.id = "pause-menu";
  menuButton.setAttribute("aria-controls", menuList.id);
  menuButton.setAttribute("aria-expanded", "false");
  menuList.hidden = true;
  const menuShade = document.createElement("div");
  menuShade.className = "hud-menu-shade";
  menuShade.hidden = true;
  // The vine links hang in front of the foliage, behind the pause button.
  hud.append(menuShade, menuList, bar, menuButton);
  /** The pause menu's screens (Q 10 with a save, 11 without). */
  const inPauseMenu = () => game.screen === 10 || game.screen === 11;
  let paused = false;
  /** The still screen is the game menu's own (the start-up has one too, main.ts). */
  let stillIsMine = false;
  const pause = () => {
    paused = true;
    stillIsMine = true;
    screen.freeze();
    touch.openPause();
  };
  const resume = () => {
    paused = false;
    menuList.hidden = true;
    touch.pauseMenu("resume");
  };
  menuButton.addEventListener("click", () => (paused ? resume() : pause()));
  document.addEventListener("pointerdown", (event) => {
    const target = event.target as Node;
    if (paused && !menuList.hidden && !menuList.contains(target) && !menuButton.contains(target) && !confirmBox.open && !document.querySelector("dialog[open]")) resume();
  });

  const img = (name: string, cls = "") => `<img${cls ? ` class="${cls}"` : ""} src="${UI}${name}.webp" alt="">`;
  // A yes / no box for the original's prompts (/t 63 load, 64 overwrite a save, 65 quit), as the UI
  // design's card ("提示与消息" A, 2026-10-27): the menu item's plate and glyph, ✓ / ✕ on its edge.
  const confirmBox = document.createElement("dialog");
  confirmBox.className = "card confirm";
  confirmBox.innerHTML = `<form method="dialog">${img("deco-vine", "deco top")}${img("deco-grass", "deco bottom")}`
    + `<span class="plate">${img("plate-normal")}${img("glyph-quit", "glyph")}</span><p></p>`
    + `<button class="corner yes" value="yes" data-ui-label="a11y.ok">${img("btn-tick")}</button>`
    + `<button class="corner no" value="no" data-ui-label="a11y.cancel">${img("btn-x")}</button></form>`;
  confirmBox.addEventListener("keydown", (event) => event.stopPropagation());
  app.append(confirmBox);
  const ask = (glyph: string, text: string, then: () => void) => {
    confirmBox.querySelector<HTMLImageElement>(".plate .glyph")!.src = `${UI}glyph-${glyph}.webp`;
    confirmBox.querySelector("p")!.textContent = text;
    confirmBox.returnValue = "no";
    confirmBox.onclose = () => { if (confirmBox.returnValue === "yes") then(); };
    confirmBox.showModal();
  };
  // The pause menu's messages: game saved (/t 67), not enough memory to save (66, red-edged).
  const run = (item: PauseItem) => touch.pauseMenu(item, (record) => notify(ui(record === 66 ? "alerts.saveFailed" : "alerts.saved"), "glyph-save", record === 66));
  const menuItems: { label: string; glyph: string; act: () => void; enabled?: () => boolean }[] = [
    { label: "menu.save", glyph: "save", act: () => (game.screen === 10 ? ask("save", ui("confirm.save"), () => run("save")) : run("save")) },
    { label: "menu.load", glyph: "load", enabled: () => game.screen === 10, act: () => ask("load", ui("confirm.load"), () => { paused = false; menuList.hidden = true; run("load"); }) },
    { label: "menu.settings", glyph: "settings", act: openSettings },
    // Help: the web help card (HelpCard.ts, BUG-035), over the game menu like the settings.
    { label: "menu.help", glyph: "help", act: openHelp },
    { label: "menu.quit", glyph: "quit", act: () => ask("quit", ui("confirm.quit"), () => { paused = false; menuList.hidden = true; run("quit"); }) },
  ];
  const menuEntries = menuItems.map((item, index) => {
    const entry = button("hud-menu-item", "", item.label);
    entry.style.setProperty("--step", String(index));
    const face = pausePlate(`<img class="glyph" src="${UI}glyph-${item.glyph}.webp" alt="">`);
    entry.innerHTML = `<span class="pendant">${face}</span>`;
    entry.addEventListener("click", item.act);
    menuList.append(entry);
    return { entry, item };
  });

  // Touch capture keeps sending events to the original button even after a
  // finger slides off it. Cancel its timer and the click that can follow a swipe.
  let press: { id: number; entry: Element; x: number; y: number } | null = null;
  let holdTimer = 0;
  let skipClick = false;
  const endHold = () => {
    window.clearTimeout(holdTimer);
  };
  const abortPress = () => {
    if (press) skipClick = true;
    press = null;
    endHold();
  };
  document.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    abortPress();
    const secondary = event.pointerType === "touch" && !event.isPrimary;
    skipClick = secondary;
    const entry = event.target instanceof Element && event.target.closest("button");
    if (!entry || !hud.contains(entry)) return;
    if (secondary) {
      event.stopPropagation();
      // A second finger on the HUD (including the box's X) cancels
      // the map gesture instead of committing either action.
      touch.cancelGesture();
      return;
    }
    press = { id: event.pointerId, entry, x: event.clientX, y: event.clientY };
  }, true);
  const checkPress = (event: PointerEvent) => {
    if (press?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 10) {
      skipClick = true;
      endHold();
    }
  };
  document.addEventListener("pointermove", checkPress, true);
  document.addEventListener("pointerup", event => {
    if (press?.id !== event.pointerId) return;
    checkPress(event);
    endHold();
    press = null;
  }, true);
  document.addEventListener("pointercancel", event => {
    if (press?.id === event.pointerId) abortPress();
  }, true);
  document.addEventListener("lostpointercapture", event => {
    if (press?.id === event.pointerId) abortPress();
  }, true);
  window.addEventListener("blur", abortPress);
  document.addEventListener("visibilitychange", () => { if (document.hidden) abortPress(); });
  document.addEventListener("click", event => {
    if (skipClick && event.detail > 0 && event.target instanceof Element &&
      hud.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  /** HD digits for a number badge. */
  const digits = (text: string) => Array.from(text, (c) => img(`digit-${c === "/" ? "slash" : c}`)).join("");

  // ---- bottom right (round 3, user 2026-10-21/22; mock-up "命令与小队"): the build button, the
  // command button above it, the squads at the right edge. Everything for the right thumb. ----
  const buildButton = button("hud-build-button", "", "a11y.build");
  buildButton.innerHTML = img("build-a", "up") + img("build-b", "down");
  buildButton.addEventListener("click", () => touch.openBuildList());

  // ✓ / ✕ where something waits for confirming or going back: aiming a weapon or spell, placing
  // (back to the build list).
  const fab = button("hud-fab", "", "a11y.ok");
  fab.innerHTML = img("btn-tick", "tick") + img("btn-x", "back");
  fab.addEventListener("click", () => {
    if (picking) { confirmPick(); hudView.update(false); track(); return; }
    touch.cancelPlacement();
  });

  // The horn carries the active flag. Tap the crossed flag in its menu to cancel.
  const cmdButton = button("hud-cmd", "", "a11y.commands");
  cmdButton.innerHTML = img("cmd-plate") + img("cmd-horn", "glyph") + img("cmd-arms", "badge");
  const cmdShade = document.createElement("div");
  cmdShade.className = "hud-cmd-shade";
  cmdShade.hidden = true;
  const cmdMenu = document.createElement("div");
  cmdMenu.className = "hud-cmd-menu";
  cmdMenu.hidden = true;
  const closeCommands = () => {
    if (cmdMenu.hidden) return;
    cmdMenu.hidden = true;
    cmdShade.hidden = true;
  };
  cmdButton.addEventListener("click", () => {
    cmdMenu.hidden = !cmdMenu.hidden;
    cmdShade.hidden = cmdMenu.hidden;
  });
  cmdShade.addEventListener("click", closeCommands);
  const miniMap = attachMiniMap(app, runtime, screen);
  const commands = [
    { glyph: "cmd-arms", name: () => (game.callToArmsActive ? "orders.backToWork" : "orders.callToArms"), active: () => game.callToArmsActive, act: () => touch.command([12, 15]) },
    { glyph: "cmd-rally", name: () => (game.formUpActive ? "orders.disband" : "orders.formUp"), active: () => game.formUpActive, act: () => touch.command([11, 14]) },
    // The villager list: the command bar's VILLAGERS (13), a row of heads (the original's
    // f.r list).
    { glyph: "cmd-villagers", name: () => "orders.villagers", active: () => false, act: () => touch.command([13]) },
    { glyph: "cmd-map", name: () => "orders.map", active: () => false, act: () => miniMap.open() },
  ].map((command, index) => {
    const entry = button("hud-cmd-item", "", command.name());
    entry.innerHTML = img("cmd-plate") + img(command.glyph, "glyph");
    entry.style.setProperty("--i", String(index));
    entry.addEventListener("click", () => { closeCommands(); command.act(); });
    cmdMenu.append(entry);
    return { entry, command };
  });
  const drawCommands = () => {
    const running = game.callToArmsActive ? "cmd-arms" : game.formUpActive ? "cmd-rally" : "";
    if (running) {
      const label = ui(game.callToArmsActive ? "orders.callToArms" : "orders.formUp");
      if (cmdButton.getAttribute("aria-description") !== label) cmdButton.setAttribute("aria-description", label);
    } else cmdButton.removeAttribute("aria-description");
    const badge = cmdButton.querySelector<HTMLImageElement>(".badge")!;
    badge.hidden = running === "";
    if (running && !badge.src.endsWith(`${running}.webp`)) badge.src = `${UI}${running}.webp`;
    for (const { entry, command } of commands) {
      if (entry.dataset.uiLabel !== command.name()) setLabel(entry, command.name());
      entry.classList.toggle("active", command.active());
      // A running order's item cancels it: its icon with a red cross (UI design, 2026-10-22).
      const glyph = entry.querySelector<HTMLImageElement>(".glyph")!;
      const src = `${UI}${command.glyph}${command.active() ? "-cancel" : ""}.webp`;
      if (!glyph.src.endsWith(src)) glyph.src = src;
    }
  };

  // ---- form up (rally) and call to arms (UI design "小地图、集结与备战", 2026-10-22; BUG-028, user
  // 2026-10-29; BUG-046, user 2026-11-02): placed like a building, with its code. The order's flag, a
  // villager high, starts on the tile in the middle of the screen and stays on its map tile.
  // The placed flag stays on its tile until the command is cancelled from the horn.
  const orderFlag = document.createElement("div");
  orderFlag.className = "hud-order-flag";
  orderFlag.innerHTML = `<i class="ring"></i><i class="ring late"></i><img alt="">`;
  orderFlag.hidden = true;
  const orderFlagPicture = orderFlag.querySelector("img")!;
  app.append(orderFlag);

  // A slot keeps its position even if the other squad is empty. Long press
  // confirms disband only; an ordinary tap replaces only after a fresh box.
  const squadBox = document.createElement("div");
  squadBox.className = "hud-squads";
  let question: { row: SquadRow; action: "store" | "disband" } | null = null;
  const askSquad = (row: SquadRow, action: "store" | "disband") => {
    question = { row, action };
    hudView.update(false);
  };
  document.addEventListener("pointerdown", event => {
    if (!question || !(event.target instanceof Element) || sheet.contains(event.target)) return;
    question = null;
    hudView.update(false);
    // Dismiss on a map tap without giving an order underneath the prompt.
    if (event.target === screen.element) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
  const squadChips = SQUADS.map((row, index) => {
    const chip = button("hud-squad", "");
    chip.dataset.squad = String(index + 1);
    chip.style.gridRow = String(index + 1);
    chip.innerHTML = img("cmd-villagers", "head") + img("digit-" + (index + 1), "number")
      + img("squad-plus", "add") + '<span class="count"></span>';
    chip.addEventListener("pointerdown", event => {
      if (press?.id !== event.pointerId || chip.classList.contains("plus")) return;
      holdTimer = window.setTimeout(() => {
        if (!chip.getClientRects().length || !members(runtime, row).length) return;
        skipClick = true;
        askSquad(row, "disband");
      }, 450);
    });
    chip.addEventListener("pointerleave", () => { if (press?.entry === chip) endHold(); });
    chip.addEventListener("contextmenu", event => event.preventDefault());
    chip.addEventListener("click", () => {
      if (question || touch.boxing) return;
      viewing = 0;
      if (!touch.canStore) touch.squad(row, "recall");
      else if (members(runtime, row).length) askSquad(row, "store");
      else touch.squad(row, "store");
    });
    squadBox.append(chip);
    return { chip, row, count: chip.querySelector<HTMLElement>(".count")!, shown: -1 };
  });
  const drawSquads = () => {
    for (const entry of squadChips) {
      const { chip, row } = entry;
      const count = members(runtime, row).length;
      chip.hidden = !count && !touch.canStore && !touch.boxing;
      chip.disabled = touch.boxing || !!question;
      const selected = game.selectionGroup === row;
      chip.classList.toggle("active", selected);
      chip.setAttribute("aria-pressed", String(selected));
      if (count === entry.shown) continue;
      entry.shown = count;
      chip.classList.toggle("plus", !count);
      setLabel(chip, count ? "hud.squad" : "a11y.newSquad", { n: row - 1, count });
      entry.count.innerHTML = count ? digits(String(count)) : "";
    }
  };

  hud.append(cmdShade, squadBox, cmdMenu, cmdButton, buildButton, fab);

  // ---- left of it: the actions that apply right now ----
  const actions = document.createElement("div");
  actions.className = "hud-actions";
  hud.append(actions);
  // Fallback for an original horizontal list without a touch sheet.
  const left = button("hud-action prev", "", "a11y.left");
  const right = button("hud-action next", "", "a11y.right");
  left.innerHTML = right.innerHTML = img("btn-next");
  const cancel = button("hud-action cancel", "", "a11y.cancel");
  const cancelBox = button("hud-action cancel", "", "a11y.cancelBox");
  cancel.innerHTML = cancelBox.innerHTML = img("btn-x");
  actions.append(left, right, cancelBox, cancel);
  touch.bindKey(left, OriginalKey.LEFT);
  touch.bindKey(right, OriginalKey.RIGHT);
  // Aiming a weapon or spell, it goes back to the building menu only.
  cancel.addEventListener("click", () => (picking ? touch.cancelAim() : touch.closeBars()));
  cancelBox.addEventListener("click", () => touch.cancelGesture());

  // ---- the bottom sheet (round 3): one panel for the build list (and, later, the building and
  // villager panels), sliding up from the bottom, a ✕ at its top right ----
  const sheet = document.createElement("div");
  sheet.className = "hud-sheet";
  sheet.hidden = true;
  sheet.innerHTML = img("deco-grass", "deco bottom") + img("deco-vine", "deco top");
  const sheetClose = button("hud-sheet-close", "", "a11y.close");
  sheetClose.innerHTML = img("btn-x");
  // Return from portrait details without dismissing the underlying group or roster.
  sheetClose.addEventListener("click", () => {
    if (question) { question = null; hudView.update(false); return; }
    if (confirming) { confirming = false; drawBuildingMenu(); return; }
    if (viewing) { viewing = 0; hudView.update(false); return; } // back to the row of several villagers
    if (insideId) { insideId = 0; hudView.update(false); return; } // back to the building
    if (choosing) return;
    touch.closeBars();
  });
  hud.append(sheet);

  // The build list: the original's build cards' buildings (WideScreen hides the cards), left to right
  // in their order, one size each, the price as a badge at the right (never red: being short does
  // not stop the placing, user 2026-10-17 / UI design 2026-10-22), pages swiped sideways; a tap picks
  // a card directly to start placing.
  const buildList = document.createElement("div");
  buildList.className = "hud-sheet-list";
  const pageDots = document.createElement("div");
  pageDots.className = "hud-sheet-dots";
  sheet.append(buildList, pageDots, sheetClose);
  const RESOURCES = ["wood", "stone", "bones"];
  const priceHtml = (need: number[]) => need
    .map((amount, i) => (amount > 0 ? `<span data-material="${i}">${img(`icon-${RESOURCES[i]}`)}<span class="n">${digits(String(amount))}</span></span>` : ""))
    .join("");
  let shownKinds = "";
  const drawBuildList = () => {
    const kinds = screen.buildKinds();
    const key = kinds.join(",");
    if (key !== shownKinds) {
      shownKinds = key;
      buildList.scrollLeft = 0;
      buildList.replaceChildren(...kinds.map((kind, index) => {
        const entry = document.createElement("button");
        entry.type = "button";
        entry.className = "hud-card";
        setLabel(entry, BUILDING_KEYS[kind] ?? "");
        entry.dataset.kind = String(kind);
        entry.innerHTML = `<span class="pic">${img(`ub-${BUILDING_ICONS[kind]}`)}</span><span class="cost">${priceHtml(price(runtime, kind))}</span>`;
        entry.addEventListener("click", () => touch.pickInBar(index));
        return entry;
      }));
    }
    drawDots(buildList, kinds.length, 97);
  };
  /** One dot per page of a sideways list of `count` items `step` pixels apart, the shown one lit. */
  const drawDots = (list: HTMLElement, count: number, step: number) => {
    const perPage = Math.max(1, Math.floor(list.clientWidth / step));
    const pages = Math.ceil(count / perPage);
    const page = Math.round(list.scrollLeft / (perPage * step));
    if (pageDots.childElementCount !== pages) pageDots.replaceChildren(...Array.from({ length: pages }, () => document.createElement("i")));
    Array.from(pageDots.children).forEach((dot, i) => dot.classList.toggle("on", i === page));
  };
  buildList.addEventListener("scroll", () => drawBuildList());

  // The prompt (UI design "提示与消息" D, 2026-10-27): a panel at the bottom like the sheet, the
  // icon and the words in the middle; ✓ (the function button) on its top edge.
  const promptPanel = (icon: string) => {
    const panel = document.createElement("div");
    panel.className = "hud-prompt";
    panel.hidden = true;
    panel.innerHTML = `${img("deco-grass", "deco bottom")}${img("deco-vine", "deco top")}<div class="hud-prompt-line"><img class="icon" src="${icon.includes("/") ? icon : `${UI}${icon}.webp`}" alt=""><span></span></div>`;
    hud.append(panel);
    return { panel, icon: panel.querySelector<HTMLImageElement>(".icon")!, words: panel.querySelector("span")! };
  };
  const boxPrompt = promptPanel("cmd-villagers");
  boxPrompt.words.dataset.ui = "panel.boxSelect";
  // The prompt and the selected villager's details share a single, mandatory choice.
  const chiefPrompt = promptPanel("chief-hat");
  chiefPrompt.panel.classList.add("hud-chief-prompt");
  let choosing = false;
  let candidate = 0;
  const eligible = (id: number) => id > 0 && id <= 50 && runtime.denseState[UNIT_HP + id] > 0 &&
    runtime.denseState[UNIT_AGE + id] >= 12;
  let dismissAgeHint: (() => void) | undefined;
  const tapWhileChoosing = (villager: number) => {
    if (!villager) return;
    if (!eligible(villager)) {
      dismissAgeHint = notify(ui("chief.adultsOnly"), "pt-child");
      return;
    }
    dismissAgeHint?.();
    dismissAgeHint = undefined;
    candidate = villager;
  };
  let crowned = 0; // the new chief, while the hat stays over them
  let crownedUntil = 0;
  const CROWNED_MS = 1800; // the hat's stay, its fade (styles.css) included
  const confirmChief = () => {
    const id = candidate;
    if (!eligible(id) || !touch.appointChief(id)) return;
    crowned = id;
    crownedUntil = performance.now() + CROWNED_MS;
    notify(ui("chief.chosen", { name: capitalise(runtime.unitNames[id] ?? "") }), "chief-hat");
    track();
  };
  const chiefMark = document.createElement("div");
  chiefMark.className = "hud-chief-mark";
  chiefMark.innerHTML = img("chief-hat", "hat");
  chiefMark.hidden = true;
  const chiefConfirm = button("hud-chief-confirm", "", "a11y.makeChief");
  chiefConfirm.innerHTML = img("btn-tick");
  chiefConfirm.addEventListener("click", confirmChief);
  sheet.append(chiefConfirm);
  app.append(chiefMark);

  // ---- the building panel (round 3, user 2026-10-20/21): a building selected with one tap shows
  // its bar (f.r:[B, filled by f.Z() from aa(), ab(), ac()) in the bottom sheet, left to right:
  // demolish, repair, upgrade (or their cancels), the building's own items, the villagers inside
  // (heads whose hat shows the job). A tap does what FIRE on that item does; a villager's portrait
  // opens their villager panel (✕ back to the building) and ✓ there selects them as a tap on the map
  // does. Upgrades, weapons and traps show their price under them (the original's cost box, user
  // 2026-10-28); no skill a weapon needs (BUG-058, it read as a price). The command bar (w 2, slot 5: what the order
  // spot's ✕ goes back to, or keys) and the VILLAGERS row it opens show in the same row;
  // demolish turns the sheet into the question with ✓ / ✕; a tap on one of the armoury's weapons
  // makes one more, the small − beside a count above 0 one fewer (BUG-058, user
  // 2026-11-03: no swipe). The chief's camp shows the faint "nothing to do here". ----
  const ARMOURY = 0;
  const CHIEFS_HUT = 3;
  const barCodes = () => Array.from(runtime.mainArrays.r.slice(0, game.frameLayoutAR));
  /** The open building's kind; -1 for the command bar. */
  const buildingKind = () => (screen.buildingMenuOpen ? runtime.denseState[BLD_KIND + game.qCounter] ?? 0 : -1);
  /** The names the bar's items have in the original's labels: weapons and traps /s 12.., the
   *  commands /s 21.. (code 10 is "build"); a villager's own name. */
  const itemName = (code: number) => (code < 0 ? capitalise(runtime.unitNames[-code] ?? "") : ui(labelKey(code <= 8 ? code + 12 : code + 11)));
  /** The panel icon of a bar code (design/panels). */
  const PANEL_ICONS: Record<number, string> = {
    0: "club", 1: "stone", 2: "spear", 3: "stone-axe", 4: "bone-mace", 5: "tomahawk", 6: "net-trap", 7: "spring-trap", 8: "pit-trap",
    16: "upgrade", 17: "demolish", 19: "healing", 20: "defence", 21: "love-potion", 22: "disease",
    26: "repair", 27: "cancel-upgrade", 28: "cancel-repair", 29: "unload",
    // The command bar: build, form up, call to arms, villagers, dismiss, back to work, map info
    // (all / selected / none); villagers and the map info are stand-ins.
    10: "build-a", 11: "cmd-rally", 12: "cmd-arms", 13: "pt-man", 14: "cmd-rally-cancel", 15: "cmd-arms-cancel",
    23: "cmd-map", 24: "cmd-map", 25: "cmd-map",
  };
  /** Under an item of building `kind`: the price of an upgrade (the kind's) and of the armoury's
   *  weapons and traps. */
  const costHtml = (code: number, kind: number) => {
    const column = code === 16 ? kind : kind === ARMOURY && code >= 0 && code <= 8 ? (code <= 5 ? 12 + code : 14 + code) : -1;
    if (column < 0) return "";
    return `<span class="cost"><span class="line">${priceHtml(price(runtime, column, code === 16))}</span></span>`;
  };
  /** Left-to-right group of a bar code: demolish, repair, upgrade, own items, villagers. */
  const group = (code: number) => (code === 17 ? 0 : code === 26 || code === 28 ? 1 : code === 16 || code === 27 ? 2 : code < 0 ? 4 : 3);
  /** A villager's head in building `kind`'s panel: the chief's horns, a child; else the face by
   *  gender (dense 1515, 0 a man), and whoever works in a kitchen wears the cook's hat, on a site
   *  (kinds 12..19) the builder's hard hat. A hat is a whole picture over the face, as big as it (BUG-081). */
  const portrait = (id: number, kind: number, cls = "") => {
    const e = runtime.denseState;
    if (id === (runtime.mainArrays.aShort[0]?.[17] ?? 0)) return img("pt-chief", cls);
    if ((e[UNIT_TYPE + id] ?? 0) === 17 || (e[UNIT_AGE + id] ?? 20) < 12) return img("pt-child", cls);
    const face = (e[UNIT_GENDER + id] ?? 0) === 0 ? "pt-man" : "pt-woman";
    // By the job they keep when out of their building too (BUG-075: a builder off the site showed no
    // helmet): dense 2222 = t41[job], 9 a cook, 12 a builder.
    const job = e[2222 + id] ?? 0;
    const hat = kind === 4 || job === 9 ? "hat-cook" : kind >= 12 || job === 12 ? "hat-builder" : "";
    if (!hat) return img(face, cls);
    return `<img${cls ? ` class="${cls}"` : ""} src="${UI}${hat}.webp" style="background:url(${UI}${face}.webp) center/contain no-repeat" alt="">`;
  };
  const panelRow = document.createElement("div");
  panelRow.className = "hud-sheet-row";
  const confirmRow = document.createElement("div");
  confirmRow.className = "hud-sheet-confirm";
  confirmRow.innerHTML = `${img("demolish")}<span data-ui="confirm.demolish"></span>`;
  const sheetTick = button("hud-sheet-tick", "", "a11y.ok");
  sheetTick.innerHTML = img("btn-tick");
  // An item confirming (w == 4, BUG-019): the original's own line for it ("nothing to do here" ...)
  // in the sheet, closed with its ✕.
  const noticeRow = document.createElement("div");
  noticeRow.className = "hud-sheet-confirm";
  const squadPrompt = document.createElement("div");
  squadPrompt.className = "hud-prompt-line hud-squad-question";
  squadPrompt.setAttribute("role", "status");
  sheet.append(panelRow, confirmRow, noticeRow, squadPrompt, sheetTick);
  let confirming = false;
  sheetTick.addEventListener("click", () => {
    if (question) {
      const { row, action } = question;
      question = null;
      touch.squad(row, action);
      return;
    }
    if (confirming) {
      confirming = false;
      const at = barCodes().indexOf(17);
      if (at >= 0 && screen.buildingMenuOpen) touch.pickInBar(at, 2); // FIRE: w = 4 ... FIRE: l(-2)
      return;
    }
    if (insideId > 0) touch.selectVillager(insideId);
  });
  let shownBar = "";
  let insideId = 0; // a villager whose portrait was tapped: their panel shows
  touch.setViewedVillager(() => insideId);
  const tapBarItem = (index: number, code: number) => {
    if (code < 0) {
      if (game.barMode !== 2 || !barCodes().includes(code)) return;
      insideId = -code;
      hudView.update(false);
      return;
    }
    if (buildingKind() === ARMOURY && code <= 5) { touch.adjustInBar(index, 1); return; }
    if (code === 17) { confirming = true; drawBuildingMenu(); return; }
    touch.pickInBar(index);
  };
  const drawBuildingMenu = () => {
    const codes = barCodes();
    const kind = buildingKind();
    const key = `${kind}:${game.qCounter}:${codes.join(",")}`;
    if (key !== shownBar) {
      shownBar = key;
      confirming = false;
      const entries = codes
        .map((code, index) => ({ code, index }))
        .filter(({ code }) => !(kind === CHIEFS_HUT && code === 17))
        .sort((a, b) => group(a.code) - group(b.code) || a.index - b.index);
      const items: HTMLElement[] = [];
      if (kind === CHIEFS_HUT) {
        const nothing = document.createElement("span");
        nothing.className = "hud-item nothing";
        nothing.setAttribute("role", "img");
        setLabel(nothing, "panel.nothingHere");
        nothing.innerHTML = img("nothing");
        items.push(nothing);
      }
      entries.forEach(({ code, index }, n) => {
        if (n > 0 && group(entries[n - 1]!.code) <= 2 && group(code) > 2) {
          const sep = document.createElement("span");
          sep.className = "hud-sep";
          items.push(sep);
        }
        const entry = document.createElement("button");
        entry.type = "button";
        entry.className = "hud-item";
        entry.dataset.index = String(index);
        entry.dataset.code = String(code);
        entry.setAttribute("aria-label", itemName(code));
        entry.innerHTML = `${code < 0 ? portrait(-code, kind) : img(PANEL_ICONS[code] ?? "nothing")}<span class="n"></span>${costHtml(code, kind)}`;
        entry.addEventListener("dragstart", event => event.preventDefault());
        if (kind === ARMOURY && code >= 0 && code <= 5) {
          const fewer = document.createElement("span");
          fewer.className = "fewer";
          fewer.setAttribute("role", "button");
          setLabel(fewer, "a11y.fewer");
          fewer.addEventListener("click", (event) => { event.stopPropagation(); touch.adjustInBar(index, -1); });
          entry.append(fewer);
        }
        entry.addEventListener("click", () => tapBarItem(index, code));
        items.push(entry);
      });
      panelRow.replaceChildren(...items);
    }
    const counts = runtime.mainArrays.s;
    for (const entry of Array.from(panelRow.querySelectorAll<HTMLElement>("button.hud-item"))) {
      const index = Number(entry.dataset.index);
      const code = Number(entry.dataset.code);
      entry.classList.toggle("active", index === game.menuCursor && kind === ARMOURY && code >= 0 && code <= 5);
      const n = entry.querySelector<HTMLElement>(".n")!;
      const text = code >= 0 && code <= 8 ? String(counts[index] ?? 0) : "";
      if (n.dataset.text !== text) { n.dataset.text = text; n.innerHTML = text ? digits(text) : ""; }
      entry.classList.toggle("some", text !== "" && text !== "0");
    }
    const notice = game.barMode === 4 && !confirming;
    // The line l(int) put up (d[4] = /t 33 + its number: "nothing to do here" ...).
    const line = game.zlDShorts[4] ?? 0;
    const words = notice && line > 0 ? ui(messageKey(line)) : "";
    if (noticeRow.textContent !== words) noticeRow.textContent = words;
    if (notice || confirming) insideId = 0;
    show(panelRow, !confirming && !notice && !insideId);
    show(confirmRow, confirming);
    show(noticeRow, notice);
    // A roster has no default choice. Only a displayed portrait can be confirmed.
    show(sheetTick, confirming || (!notice && insideId > 0));
  };

  // ---- the villager panel (BUG-017; UI design "村民面板", user 2026-10-23: follow it): in the bottom
  // sheet, the portrait (hat by job, no name) and three aligned columns -- gender + age / mood + resting
  // / weapon + pouch; health, hunger, tiredness bars; the skills, two per row. What it shows is what
  // the original's panel (frame command 4) drew, read back with WideView.villagerPanelOf (its composites
  // and numbers by frame position), the pictures swapped for the HD ones. Several villagers: their
  // portraits in a row, each with their weapon; inspecting one keeps the group selected. ----
  /** Skill composites (docs/hd-art-handoff.md §8): 560 + n, 577 + n the highlighted ones. */
  const SKILLS: Record<number, string> = {
    561: "basket", 562: "basket-wood", 563: "basket-meat", 564: "basket-ice", 565: "basket-stone", 566: "basket-mushroom",
    567: "basket-bone", 568: "hammer", 569: "chef", 570: "horseshoe", 571: "mask", 572: "hardhat", 573: "bush", 574: "spark",
    575: "spear", 576: "eyes",
  };
  /** What a villager carries (dense 3535, table 40 by their type) as the gathering skill's basket
   *  holding it: meat, wood, stone, bones, berries, mushrooms, fish (BUG-051); else the pouch. */
  const CARGO_ICONS: Record<number, string> = {
    1: "sk-basket-meat", 2: "sk-basket-wood", 3: "sk-basket-stone", 4: "sk-basket-bone", 5: "sk-basket", 6: "sk-basket-mushroom", 7: "sk-basket-ice",
  };
  const WEAPON_BASE = 659; // + the held item (0..8; 9 none draws nothing)
  const MOOD_BASE = 674; // 675 (angriest) .. 679 (happiest): the HD mood-5 .. mood-1
  const villagerBox = document.createElement("div");
  villagerBox.className = "hud-villager";
  const groupRow = document.createElement("div");
  groupRow.className = "hud-sheet-row hud-group";
  sheet.append(villagerBox, groupRow);
  const cellImg = (name: string, cls = "") => img(name, cls);
  const statBar = (icon: string, part: number, number = "") =>
    `<span class="hud-stat">${cellImg(icon)}<span class="hud-meter"><i style="width:${Math.round(Math.max(0, Math.min(1, part)) * 100)}%"></i></span>${number ? `<span class="n">${digits(number)}</span>` : ""}</span>`;
  const cell = (icon: string, number = "", cls = "") => `<span class="hud-cell ${cls}">${icon ? cellImg(icon) : ""}${number ? `<span class="n">${digits(number)}</span>` : ""}</span>`;
  let shownVillager = "";
  const drawVillager = (id: number, cells: typeof runtime.villagerPanelDraft) => {
    const e = runtime.denseState;
    const key = `${id}:${runtime.unitNames[id]}:${cells.map((c) => `${c.asset}${c.text}@${c.x},${c.y}`).join(" ")}:${e[UNIT_HP + id]}:${e[UNIT_FOOD + id]}:${e[UNIT_ENERGY + id]}:${e[UNIT_CARRY_KIND + id]}:${e[UNIT_CARRY_AMOUNT + id]}:${e[2222 + id]}`;
    if (key === shownVillager) return;
    shownVillager = key;
    const textAt = (x: number, y: number) => cells.find((c) => c.asset < 0 && Math.abs(c.x - x) <= 3 && Math.abs(c.y - y) <= 3)?.text ?? "";
    const asset = (test: (asset: number) => boolean) => cells.find((c) => c.asset >= 0 && test(c.asset));
    const gender = asset((a) => a === 619 || a === 620);
    const mood = asset((a) => a > MOOD_BASE && a <= MOOD_BASE + 5);
    const rest = asset((a) => a === 560 || a === 577);
    const weapon = asset((a) => a >= WEAPON_BASE && a < WEAPON_BASE + 9);
    // The skills: each number right of the panel's middle, with the icon just left of it; the one
    // without an icon is speed (its legs are part of the panel's background).
    const skills = cells
      .filter((c) => c.asset < 0 && c.x >= 160)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((c) => {
        const icon = cells.find((d) => d.asset >= 0 && Math.abs(d.y - c.y) <= 1 && c.x - d.x >= 10 && c.x - d.x <= 20);
        const base = icon ? (icon.asset >= 577 ? icon.asset - 17 : icon.asset) : -1;
        if (icon && !SKILLS[base]) oldArt.note("村民面板 技能", `组合图 ${icon.asset}`);
        return cell(icon ? `sk-${SKILLS[base] ?? "z"}` : "sk-legs", c.text, icon && icon.asset >= 577 ? "lit" : "");
      });
    const age = gender ? textAt(gender.x + 24, gender.y + 1) : "";
    // Carrying = an amount above 0 (BUG-067 / BUG-072): the kind stays set between trips. Read live,
    // not from the panel's picture, which is made only every couple of seconds.
    const carried = e[UNIT_CARRY_AMOUNT + id] ?? 0;
    const maxHp = Math.max(1, e[UNIT_MAX_HP + id] ?? 1);
    const row = (...items: string[]) => `<span class="hud-row">${items.join("")}</span>`;
    // The name on the first line beside the head, as in the original's unit panel (BUG-054).
    villagerBox.innerHTML = `${portrait(id, -1, "face")}<span class="hud-vinfo"><span class="hud-name">${capitalise(runtime.unitNames[id] ?? "")}</span><span class="hud-cols">
      <span class="hud-col">${row(cell(gender?.asset === 619 ? "male" : "female", age))}${row(cell(mood ? `mood-${MOOD_BASE + 6 - mood.asset}` : ""), rest ? cell("zzz", "", rest.asset === 577 ? "lit" : "faint") : "")}${row(cell(weapon ? PANEL_ICONS[weapon.asset - WEAPON_BASE] ?? "empty-hand" : "empty-hand"), cell(carried > 0 ? CARGO_ICONS[e[UNIT_CARRY_KIND + id] ?? 0] ?? "pouch" : "pouch", carried > 0 ? String(carried) : "", carried > 0 ? "" : "faint"))}</span>
      <span class="hud-col bars">${statBar("heart", (e[UNIT_HP + id] ?? 0) / maxHp, String(e[UNIT_HP + id] ?? 0))}${statBar("hunger", (e[UNIT_FOOD + id] ?? 0) / 99)}${statBar("sleep", (e[UNIT_ENERGY + id] ?? 0) / 99)}</span>
      <span class="hud-col skills">${skills.join("")}</span></span></span>`;
  };
  // The roster, box selection and saved squads share the same scrolling row.
  const filters = document.createElement("div");
  filters.className = "hud-filters";
  sheet.append(filters);
  let filter = "all";
  const choices = [
    ["all", "cmd-villagers"], ["idle", "empty-hand"], ["armed", "spear"], ["children", "pt-child"],
  ].map(([key, icon]) => {
    const entry = button("hud-filter", "", "roster." + key);
    entry.innerHTML = img(icon);
    entry.addEventListener("click", () => {
      filter = key;
      groupRow.scrollLeft = 0;
      hudView.update(false);
    });
    filters.append(entry);
    return { key, entry };
  });
  const rosterIds = () => {
    const e = runtime.denseState;
    const ids = barCodes().filter(code => code < 0 && code >= -50 && e[UNIT_HP - code] > 0).map(code => -code);
    return ids.filter(id => {
      const child = e[UNIT_TYPE + id] === 17 || e[UNIT_AGE + id] < 12;
      const weapon = e[UNIT_HELD_ITEM + id];
      if (filter === "children") return child;
      if (filter === "armed") return weapon >= 0 && weapon <= 5;
      if (filter === "idle") return !child && id !== runtime.mainArrays.aShort[0][17] && idle(runtime, id);
      return true;
    });
  };
  let shownGroup = "";
  let listSource = "";
  const drawGroup = (ids: number[], roster: boolean) => {
    const e = runtime.denseState;
    const source = roster ? "roster" : String(game.selectionGroup);
    if (source !== listSource) { groupRow.scrollLeft = 0; listSource = source; }
    const key = source + ":" + ids.map(id =>
      [id, e[UNIT_HELD_ITEM + id], e[2222 + id], e[UNIT_TYPE + id] === 17, e[UNIT_AGE + id], e[UNIT_GENDER + id],
        id === runtime.mainArrays.aShort[0][17], runtime.unitNames[id]].join("/")).join(",");
    if (key === shownGroup) return;
    shownGroup = key;
    groupRow.replaceChildren(...ids.map(id => {
      const entry = button("hud-item hud-member", "");
      entry.dataset.id = String(id);
      if (roster) entry.dataset.code = String(-id);
      const held = e[UNIT_HELD_ITEM + id] ?? 9;
      const item = held >= 0 && held < 9 ? PANEL_ICONS[held] : "empty-hand";
      entry.setAttribute("aria-label", [capitalise(runtime.unitNames[id] ?? ""), held < 9 ? itemName(held) : ""].filter(Boolean).join(" · "));
      entry.innerHTML = portrait(id, -1) + img(item, "weapon");
      entry.addEventListener("click", () => {
        if (roster) tapBarItem(0, -id);
        else { viewing = id; hudView.update(false); }
      });
      return entry;
    }));
    if (!ids.length) groupRow.innerHTML = '<span class="hud-no-members">' + digits("0") + '</span>';
  };
  groupRow.addEventListener("scroll", () => {
    if (!groupRow.hidden) drawDots(groupRow, groupRow.childElementCount, 66);
  });
  // A list member shown alone (UI design "多选：看单人（返回）", 2026-10-23): the
  // selection stays as it is; their panel is the original's, drawn privately (villagerPanelOf),
  // again every few seconds while it shows; ✕ turns into back.
  let viewing = 0;
  let soloId = 0; // Single tap on the map, outside a list.
  let viewedId = 0;
  let viewedCells: typeof runtime.villagerPanelDraft = [];
  let viewedAt = 0;
  const VIEW_REFRESH_MS = 2000;

  // ---- aiming a building's item at a villager (w == 3 with the building's bar behind it, slot 2):
  // the store's weapons (f.s = -code - 1) and the sanctuary's healing, defence, love potion
  // (f.s 0..2). A tap on a villager marks them with the item's picture; ✓ applies the item directly
  // and returns to the building menu. ----
  const prompt = promptPanel("club");
  const marker = document.createElement("img");
  marker.className = "hud-pick-marker";
  marker.alt = "";
  marker.hidden = true;
  app.append(marker);
  /** The bar code being aimed (a weapon 0..5 or a spell 19..21), or -1. */
  const pickCode = () => {
    if (game.loopMode !== 1 || game.barMode !== 3 || !game.selectionFlags[2]) return -1;
    if (game.cSInt < 0) return -game.cSInt - 1;
    return game.cSInt <= 2 ? 19 + game.cSInt : -1;
  };
  let picking = false;
  let pickTarget = 0;
  const confirmPick = () => {
    const tile = pickTarget > 0 ? touch.villagerTile(pickTarget) : null;
    if (tile) touch.fireAt(tile[0], tile[1]);
    pickTarget = 0;
  };

  // The command flash belongs to the issued order, even if the view moves.
  const actionIcon = document.createElement("img");
  actionIcon.className = "hud-action-icon";
  actionIcon.alt = "";
  actionIcon.hidden = true;
  app.append(actionIcon);
  const ACTION_FRAMES: Record<number, number> = { 35: 5 }; // the move arrows' animation
  const ACTION_SIZE = 0.85; // tiles
  const MOVE_ARROWS_WIDTH = 104; // pixels: the widest frame of icon 35 (hd/effects/35-0.webp)
  const VILLAGER_H = 24; // game pixels: about a grown villager's height (the rally's icon, BUG-028)
  const ACTION_FLASH_MS = 800;

  // The target follows its map tile. Only the two buttons at the corner
  // of the bottom prompt commit or cancel the placement.
  const placement = promptPanel("build-a");
  placement.panel.classList.add("hud-placement");
  // Use the same pending flags as stepLegacyX. They are reset on cancel,
  // unlike the active flags which also drive the horn badge.
  const placementTarget = () => {
    if (game.barMode !== 3 || !runtime.touchMap?.preview) return null;
    if (game.cSInt === 100) {
      const flag = game.xOFlag ? "cmd-arms" : "cmd-rally";
      return { flag, picture: UI + flag + ".webp", icon: flag,
        label: game.xOFlag ? "orders.callToArms" : "orders.formUp" };
    }
    const kind = previewKind(runtime);
    return kind < 0 ? null : { flag: "", picture: `hd/buildings/${kind}-1.webp`,
      icon: "ub-" + BUILDING_ICONS[kind], label: BUILDING_KEYS[kind] };
  };
  let preview: ReturnType<typeof placementTarget> = null;
  const ghost = document.createElement("div");
  ghost.className = "hud-ghost";
  ghost.hidden = true;
  ghost.innerHTML = '<i class="patch"></i><img alt="" draggable="false">';
  const ghostPatch = ghost.querySelector<HTMLElement>(".patch")!;
  const ghostPicture = ghost.querySelector<HTMLImageElement>("img")!;
  const placeTick = button("hud-place", "", "a11y.place");
  placeTick.innerHTML = img("btn-tick");
  placeTick.hidden = true;
  app.append(ghost);
  hud.append(placeTick);
  placeTick.addEventListener("click", () => touch.place());
  /** One selected villager's job, for the icon that stays on it (user, 2026-10-26): his work spot --
   *  the original's return position (6262 / 6363: the tree, rock, bush or fish he keeps going back
   *  to, or where he was sent) -- or the animal he hunts (his target, 3131 / 3232), with the icon the
   *  original's cursor shows on that cell (c(int,int): 44 tree, 45 rock, 46 bones, 43 the other
   *  resources and animals); plain ground while he walks there: the move arrows. Children, idlers
   *  and work inside buildings show nothing. */
  const jobIcon = (id: number): { icon: number; tx: number; ty: number } | null => {
    const e = runtime.denseState;
    if ((e[UNIT_TYPE + id] ?? 0) === 17) return null;
    const cell = (x: number, y: number) => runtime.gridC[y]?.[x] ?? 0;
    const tx = e[UNIT_TARGET_X + id] ?? 0;
    const ty = e[UNIT_TARGET_Y + id] ?? 0;
    const target = cell(tx, ty);
    if (target >= 101 && target <= 122) return { icon: 43, tx, ty };
    const hx = e[UNIT_HOME_X + id] ?? 0;
    const hy = e[UNIT_HOME_Y + id] ?? 0;
    const home = cell(hx, hy);
    if (home === -124) return { icon: 44, tx: hx, ty: hy };
    if (home === -125) return { icon: 45, tx: hx, ty: hy };
    if (home <= -61 && home >= -110) return { icon: (e[RES_KIND - (home + 61)] ?? 0) === 7 ? 46 : 43, tx: hx, ty: hy };
    const away = (e[UNIT_X + id] ?? 0) !== hx || (e[UNIT_Y + id] ?? 0) !== hy;
    if (home === 0 && away && touch.villagerTile(id)) return { icon: 35, tx: hx, ty: hy };
    return null;
  };

  const track = () => {
    // Shown for a moment after a tap: the order a tap gives (one tap, user 2026-10-26); with one
    // villager selected, his job's icon stays on it.
    const onMap = screen.touchPlay && game.loopMode === 1 && game.barMode === 1 && !screen.frozen;
    const feedback = runtime.touchMap?.feedback;
    const flash = onMap && feedback && performance.now() - feedback.at < ACTION_FLASH_MS ? feedback : null;
    const job = flash?.work?.assigned.length === 0 ? null : flash ?? (onMap && screen.villagerSheet ? jobIcon(soloId) : null);
    const icon = job?.icon ?? 0;
    if (job && icon) {
      const frames = ACTION_FRAMES[icon] ?? 1;
      const src = `hd/effects/${icon}-${frames > 1 ? Math.floor(performance.now() / 150) % frames : 0}.webp`;
      if (!actionIcon.src.endsWith(src)) actionIcon.src = src;
      const at = screen.tileToCss(job.tx, job.ty);
      const tile = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x;
      // The arrows close in: each frame at its own size, not blown up to the box (the last, 32 pixels wide, was a block; BUG-083).
      const size = tile * ACTION_SIZE * (frames > 1 && actionIcon.naturalWidth ? actionIcon.naturalWidth / MOVE_ARROWS_WIDTH : 1);
      Object.assign(actionIcon.style, { left: `${at.x + tile / 2 - size / 2}px`, top: `${at.y + (tile * 16) / 22 / 2 - size / 2}px`, width: `${size}px`, height: `${size}px` });
    }
    // Not until its picture is in: the browser keeps showing the last one meanwhile (BUG-041: wood on
    // a rock, for as long as the stone's picture took to load).
    actionIcon.hidden = icon === 0 || !actionIcon.complete;
    // The placed order's flag on its tile (f.q:[B), a villager high, while the order is on.
    const k22 = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x; // CSS pixels per 22 game pixels
    const flagSize = (k22 * VILLAGER_H) / 22;
    const placed = game.callToArmsActive ? "cmd-arms" : game.formUpActive ? "cmd-rally" : "";
    const flagShown = placed !== "" && screen.onMap && !screen.frozen;
    if (flagShown && orderFlag.hidden) {
      // Just placed (or back on the map): pop and rings, then the blink.
      orderFlag.classList.remove("burst");
      void orderFlag.offsetWidth;
      orderFlag.classList.add("burst");
    }
    orderFlag.hidden = !flagShown;
    if (flagShown) {
      if (!orderFlagPicture.src.endsWith(`${placed}.webp`)) orderFlagPicture.src = `hd/ui/${placed}.webp`;
      const spot = screen.tileToCss(game.outerLoopRowEndMarker[0]!, game.outerLoopRowEndMarker[1]!);
      Object.assign(orderFlag.style, { left: `${spot.x + k22 / 2 - flagSize / 2}px`, top: `${spot.y + (k22 * 16) / 22 - flagSize}px`, width: `${flagSize}px`, height: `${flagSize}px` });
    }
    // The chief's hat over the new chief's candidate; the hat alone, fading, over the new chief.
    if (crowned && performance.now() > crownedUntil) crowned = 0;
    const wearer = choosing && candidate > 0 ? candidate : crowned;
    const hat = wearer > 0 && !screen.frozen ? touch.villagerTile(wearer) : null;
    chiefMark.hidden = !hat;
    chiefMark.classList.toggle("crowned", !choosing && crowned > 0);
    if (hat) {
      const head = screen.tileToCss(hat[0], hat[1]);
      const k = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x;
      const scale = k / 22;
      chiefMark.style.left = `${head.x + k / 2 + runtime.denseState[UNIT_OFFSET_X + wearer] * scale}px`;
      chiefMark.style.top = `${head.y + (runtime.denseState[UNIT_OFFSET_Y + wearer] - 3) * scale}px`;
    }
    // The aimed item over the chosen villager's head.
    const tile = picking && pickTarget > 0 ? touch.villagerTile(pickTarget) : null;
    marker.hidden = !tile || screen.frozen;
    if (tile) {
      const head = screen.tileToCss(tile[0], tile[1]);
      const k = screen.tileToCss(1, 1).x - screen.tileToCss(0, 0).x; // CSS pixels per 22 game pixels
      marker.style.left = `${head.x + k / 2}px`;
      marker.style.top = `${head.y - k * 0.35}px`;
    }
    const area = touch.footprint();
    if (!area || !preview || screen.frozen) { placeTick.hidden = true; ghost.hidden = true; return; }
    const spot = preview.flag;
    const from = screen.tileToCss(area.column, area.row);
    const to = screen.tileToCss(area.column + area.columns, area.row + area.rows);
    // A fixed confirmation button must never place a target panned out of view.
    const bounds = screen.placementBounds();
    const cx = (from.x + to.x) / 2, cy = (from.y + to.y) / 2;
    const visible = cx >= 0 && cx < screen.element.clientWidth && cy >= bounds.top && cy < bounds.bottom;
    const blocked = !game.cRFlag || !visible;
    if (placeTick.disabled !== blocked) placeTick.disabled = blocked;
    ghost.classList.toggle("order", spot !== "");
    ghost.classList.toggle("blocked", blocked);
    placeTick.classList.toggle("blocked", blocked);
    Object.assign(ghostPatch.style, { left: `${from.x}px`, top: `${from.y}px`, width: `${to.x - from.x}px`, height: `${to.y - from.y}px` });
    const src = preview.picture;
    if (!ghostPicture.src.endsWith(src)) ghostPicture.src = src;
    // The picture at the map's scale: its pixels / the HD scale = game pixels, standing on the footprint
    // (an order's flag: a villager high).
    const cssPerGame = (screen.tileToCss(1, 0).x - screen.tileToCss(0, 0).x) / 22;
    const k = hdArt.scale();
    const w = spot ? flagSize : (ghostPicture.naturalWidth / k) * cssPerGame;
    const h = spot ? flagSize : (ghostPicture.naturalHeight / k) * cssPerGame;
    const left = cx - w / 2;
    const top = to.y - h;
    Object.assign(ghostPicture.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` });
    ghost.hidden = false;
    placeTick.hidden = false;
  };

  const show = (element: HTMLElement, on: boolean) => { element.hidden = !on; };
  // A scripted scene (Q 17 / 20) from the map ends what was going on there: back on the map,
  // placing and selections are closed (BUG-010, user 2026-10-16; the original keeps them, and so
  // does play that has not touched the screen -- keys, the oracle's replays). A selection stays when
  // the player's own tap just led to it (a villager's answer, Q 20); placing never does (BUG-048,
  // user 2026-11-03: the finger is on the ghost when a scene comes). Counted in game ticks, not wall time: the
  // same taps give the same game however fast it runs (a slow phone, the scenario tests).
  let ticks = 0;
  let lastTouchTick = -1;
  const SCENE_AFTER_TAP_TICKS = 12; // about 1.5 s
  document.addEventListener("pointerdown", () => { lastTouchTick = ticks; }, true);
  let sceneFromMap = false;
  let wasOnMap = false;
  // Nothing shows before the game's first frame (the splash, the start-up questions).
  for (const element of [menuButton, fab, actions]) element.hidden = true;

  const hudView = {
    track,
    update(advance = true) {
      if (advance) ticks += 1;
      const nowOnMap = game.loopMode === 1;
      if (wasOnMap && !nowOnMap && (game.screen === 17 || game.screen === 20) && lastTouchTick >= 0 && (ticks - lastTouchTick > SCENE_AFTER_TAP_TICKS || game.barMode === 3)) sceneFromMap = true;
      if (nowOnMap && sceneFromMap) { sceneFromMap = false; if (game.barMode !== 0 && !game.choosingChief) touch.closeBars(); }
      wasOnMap = nowOnMap;
      // Choosing a chief: take the map taps, hide everything else.
      const nowChoosing = nowOnMap && game.choosingChief;
      if (nowChoosing !== choosing) {
        choosing = nowChoosing;
        dismissAgeHint?.();
        dismissAgeHint = undefined;
        if (choosing) {
          miniMap.close();
          crowned = 0;
          touch.cancel();
        }
        touch.setMapTapHandler(choosing ? tapWhileChoosing : null);
        chiefPrompt.words.textContent = ui("chief.prompt");
        candidate = 0;
      }
      if (candidate && !eligible(candidate)) candidate = 0;
      const code = choosing ? -1 : pickCode();
      if ((code >= 0) !== picking) {
        picking = code >= 0;
        pickTarget = 0;
        if (picking) {
          // The aimed item over the villager: its HD icon (the original's small picture until 2026-10-29).
          marker.src = `${UI}${PANEL_ICONS[code] ?? "club"}.webp`;
          marker.width = marker.height = 28;
          prompt.words.textContent = ui("panel.selectVillager");
          prompt.icon.alt = itemName(code);
          prompt.icon.src = `${UI}${PANEL_ICONS[code] ?? "club"}.webp`;
        }
        prompt.panel.hidden = !picking;
        if (!choosing) touch.setMapTapHandler(picking ? (villager) => { pickTarget = villager; } : null);
      }
      const layout = screen.hudLayout();
      const onMap = layout !== null && game.loopMode === 1 && !choosing;
      if (layout) {
        hud.style.setProperty("--hud-safe-bottom", `${layout.safeBottom}px`);
        hud.style.setProperty("--hud-bottom", "0px");
        app.style.setProperty("--hud-panels-bottom", `${layout.barBottom}px`);
      }
      // The pause menu's screens leave the map (v:B 0); the menu shows over them.
      // Detect a return to the map without releasing the frozen frame during pending input (BUG-011).
      if (paused && game.loopMode === 1 && !touch.busy) paused = false;
      // The still screen covers the pause menu, its prompts (Q 16) and messages (Q 21); it goes once
      // the game is back on the map or elsewhere (Quit).
      if (stillIsMine && !paused && (game.loopMode === 1 || ![10, 11, 16, 21].includes(game.screen))) {
        screen.frozen = false;
        stillIsMine = false;
      }
      // The bar stays over the game menu's still screen (the original's own bar was part of it).
      show(menuButton, (layout !== null || paused) && !choosing);
      menuList.hidden = !(paused && inPauseMenu());
      menuShade.hidden = menuList.hidden;
      if (menuButton.classList.contains("open") !== paused) {
        menuButton.classList.toggle("open", paused);
        menuButton.setAttribute("aria-expanded", String(paused));
        setLabel(menuButton, paused ? "a11y.backToGame" : "a11y.gameMenu");
      }
      show(bar, layout !== null || paused);
      if (layout) drawCounts();
      for (const { entry, item } of menuEntries) entry.disabled = item.enabled ? !item.enabled() : false;
      const w = game.barMode;
      const building = onMap && screen.buildCardsOpen;
      preview = onMap && !picking && !screen.frozen ? placementTarget() : null;
      screen.placementSheet = !!preview;
      show(placement.panel, screen.placementSheet);
      if (preview) {
        const src = UI + preview.icon + ".webp";
        if (!placement.icon.src.endsWith(src)) placement.icon.src = src;
        const label = ui(preview.label);
        if (placement.icon.alt !== label) placement.icon.alt = label;
        const message = preview.flag ? "panel.dragFlag" : "panel.dragBuilding";
        if (placement.words.dataset.ui !== message) {
          placement.words.dataset.ui = message;
          placement.words.textContent = ui(message);
        }
      }
      // The command bar a touch script passes through (opening an order, backing out) is not shown.
      const menu = onMap && (screen.buildingMenuOpen || (screen.commandBarOpen && !touch.busy));
      // The plain map (nothing open, at most villagers selected): build, commands, squads.
      const plain = onMap && (w === 0 || w === 1) && !picking && !menu;
      const roster = menu && screen.commandBarOpen && game.entityFocusFlag;
      if (!roster) filter = "all";
      const group = roster ? rosterIds() : plain && w === 1 ? members(runtime, game.selectionGroup) : [];
      const listed = roster || group.length > 0;
      if (!group.includes(viewing)) viewing = 0;
      if (question && (!plain || !members(runtime, question.row).length ||
          (question.action === "store" && !touch.canStore))) question = null;
      const obscured = !!question || touch.boxing;
      soloId = plain && w === 1 && !listed && game.selectionFlags[4] ? game.selectedId : 0;
      const single = soloId > 0;
      // The panel the original draws for them (all rows, drawn privately): on a new villager and every
      // few seconds -- its own redraws are only the rows that changed.
      if (!menu || w !== 2 || (insideId > 0 && !barCodes().includes(-insideId))) insideId = 0;
      const chiefSheet = choosing && candidate > 0;
      show(sheetClose, !choosing);
      show(chiefConfirm, chiefSheet);
      const shownId = viewing || insideId || (chiefSheet ? candidate : 0) || soloId;
      if (shownId && (shownId !== viewedId || performance.now() - viewedAt > VIEW_REFRESH_MS)) {
        viewedId = shownId;
        viewedCells = villagerPanelOf(runtime, shownId);
        viewedAt = performance.now();
      }
      if (!shownId) viewedId = 0;
      const villager = shownId > 0;
      screen.villagerSheet = single;
      const listVisible = listed && !villager && !obscured;
      show(villagerBox, villager && !obscured);
      show(groupRow, listVisible);
      show(filters, roster && listVisible);
      if (roster) {
        for (const { entry, key } of choices) entry.setAttribute("aria-pressed", String(key === filter));
      }
      show(pageDots, building || listVisible);
      if (villager) drawVillager(shownId, viewedCells); else shownVillager = "";
      if (listVisible) { drawGroup(group, roster); drawDots(groupRow, group.length, 66); }
      if (!listed && listSource) { listSource = shownGroup = ""; groupRow.replaceChildren(); }
      const back = !question && (viewing > 0 || insideId > 0);
      const closeIcon = back ? "back" : "btn-x";
      if (sheetClose.dataset.icon !== closeIcon) { sheetClose.dataset.icon = closeIcon; sheetClose.innerHTML = img(closeIcon); setLabel(sheetClose, back ? "a11y.back" : "a11y.close"); }
      // A villager panel up: no build or command button (user, 2026-10-23, as with the building
      // panel); the squads stay, above the sheet (their "+" needs the selection).
      const sheetUp = (villager && !insideId) || listed || obscured;
      show(buildButton, plain && !sheetUp);
      show(cmdButton, plain && !sheetUp);
      show(squadBox, plain);
      if (!plain || sheetUp) closeCommands();
      if (plain) { drawCommands(); drawSquads(); }
      if (sheetUp || picking || preview) hud.style.setProperty("--hud-bottom", `${SHEET_HEIGHT}px`);
      chiefPrompt.panel.hidden = !choosing || chiefSheet;
      show(boxPrompt.panel, onMap && touch.boxing);
      show(sheet, !touch.boxing && (building || menu || villager || listed || !!question));
      show(squadPrompt, !!question);
      if (question) {
        const { row, action } = question;
        const replace = action === "store";
        const text = ui(replace ? "confirm.replaceSquad" : "confirm.disbandSquad", { n: row - 1 });
        let transfer = "";
        if (replace) {
          const other = row === 2 ? 3 : 2;
          const from = members(runtime, other);
          const count = from.filter(id => group.includes(id)).length;
          if (count) transfer = ui("confirm.transfer", { n: other - 1, count, left: from.length - count });
        }
        if (squadPrompt.textContent !== text + transfer) {
          squadPrompt.innerHTML = img(replace ? "cmd-replace" : "cmd-disband", "icon");
          const words = document.createElement("span");
          words.textContent = text;
          if (transfer) {
            const note = document.createElement("small");
            note.textContent = transfer;
            words.append(note);
          }
          squadPrompt.append(words);
        }
      }
      show(buildList, building);
      if (building) drawBuildList();
      if (!menu || roster) {
        if (shownBar) { shownBar = ""; panelRow.replaceChildren(); }
        confirming = false;
        show(panelRow, false);
        show(confirmRow, false);
        show(noticeRow, false);
        show(sheetTick, !!question || (roster && insideId > 0));
      }
      // ✓ / ✕: choosing a chief, aiming at a villager (✓); placing (✕, back).
      fab.classList.toggle("placing", !!preview);
      show(fab, picking || (onMap && w === 3));
      fab.classList.toggle("is-tick", picking);
      setLabel(fab, picking ? "a11y.ok" : preview ? "a11y.cancel" : "a11y.back");
      fab.disabled = picking && pickTarget === 0;
      if (choosing) {
        show(actions, false);
        return;
      }
      show(actions, onMap && (touch.boxing || (!building && !menu && !villager && !listed && !question && !touch.busy)));
      if (!onMap) return;
      if (menu && !roster) drawBuildingMenu();
      show(left, w === 2 && !building && !menu);
      show(right, w === 2 && !building && !menu);
      actions.classList.toggle("boxing", touch.boxing);
      show(cancelBox, touch.boxing);
      // No ✕ for a selection (BUG-038, user 2026-11-02): its panel or queue has its own.
      show(cancel, !touch.boxing && ((w !== 0 && w !== 1 && w !== 3) || picking));
    },
  };
  return hudView;
}
