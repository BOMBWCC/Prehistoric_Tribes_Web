import { storyOwnsInput } from "./StoryHud";
import { OriginalKey, type KeyState, type OriginalKeyName } from "./platform/Input";
import type { LegacyRuntimeState } from "./core/LegacyRuntimeState";
import { TouchMap } from "./TouchMap";
import { BLD_KIND, UNIT_AGE, UNIT_HP, UNIT_OFFSET_X, UNIT_OFFSET_Y, UNIT_RECORD, UNIT_SELECTION } from "./core/DenseLayout";
import type { WideScreen } from "./WideScreen";
import { adjustWeaponCount } from "./ui/LegacyZAe";
import { clearGameplaySelection } from "./ui/UiRuntime";
import { inBox, members, restoreSquadMarks, writeSquad, type SquadRow } from "./ui/TouchSquads";
import { equipGroup } from "./ui/GroupEquipment";
import { openGameplayPause } from "./ui/LegacyGameplayCommand";
import { stepLegacyEntityRecordCancel } from "./sim/units/LegacyEntityRecordCancel";

/** Map gestures dispatch to tiles or unit IDs. Build cards and horn orders use the active command list. */

const DRAG_PX = 8; // CSS pixels a press may move and still count as a tap
// Box select by long press (docs/box-select-idea.md, user 2026-10-16/17): still for LONG_MS, then
// an arc above the finger fills in ARC_MS; moving more than ARC_SLOP_PX before it is full is a drag.
const LONG_MS = 700;
const ARC_MS = 450;
/** A second tap this soon after an order, within a tile of it, makes the villagers run (gameplay 7.1). */
const DOUBLE_TAP_MS = 350;
const EXIT_WAIT_TICKS = 40; // Keep the existing limit for a blocked exit.
const ARC_SLOP_PX = 12;
const EDGE_BAND = 0.1; // share of the screen at each edge where dragging scrolls the view
const EDGE_SPEED = 110; // CSS pixels per second at the very edge (slow, like Warcraft's)
const TILE_W = 22;
const TILE_H = 16;

type Script = Generator<void, void, void>;

export type TouchControls = {
  /** Call once per tick, before the key edges are forwarded to the game. */
  step(): void;
  /** Complete a portrait selection when the villager emerges on the map. */
  afterStep(): void;
  /** Drops queued taps, drags and box selects (input made before the game started). */
  cancel(): void;
  /** Centres the camera on map tile (tx, ty) (alerts, phase 3). */
  focus(tx: number, ty: number): void;
  /** Makes a DOM button hold an original key while it is pressed. */
  bindKey(button: HTMLElement, key: OriginalKeyName): void;
  squad(row: SquadRow, action: "store" | "recall" | "disband"): void;
  readonly canStore: boolean;
  /** A box select is being dragged (started by a long press on the map). */
  readonly boxing: boolean;
  /** Discard only the active map gesture, preserving the current selection. */
  cancelGesture(): void;
  /** Opens the original's command bar (left soft key) and confirms the item whose code
   *  (f.r:[B, mainArrays.r) is one of `codes` -- 10 build, 11 / 14 form up, 12 / 15 call to arms,
   *  13 villagers. */
  command(codes: readonly number[]): void;
  /** Opens the build list: at once, within the tap (BUG-043), when nothing else is open or running. */
  openBuildList(): void;
  place(): void;
  footprint(): { column: number; row: number; columns: number; rows: number } | null;
  /** In an open bar (w == 2): moves its cursor (f.as:B) to `index` with left / right, then presses
   *  FIRE `presses` times (a row of portraits takes two: pick, then confirm; 0 only moves). */
  pickInBar(index: number, presses?: number): void;
  appointChief(id: number): boolean;
  /** Adjust just the tapped weapon in the open armoury. */
  adjustInBar(index: number, delta: -1 | 1): void;
  cancelAim(): void;
  cancelPlacement(): void;
  fireAt(tx: number, ty: number): void;
  /** Selects our villager `id` as a tap on them on the map would (w == 1); from a building's bar,
   *  one inside is first brought out (get out!). */
  selectVillager(id: number): void;
  /** The map tile our villager `id` stands on (null inside a building). */
  villagerTile(id: number): [number, number] | null;
  /** A scripted key sequence is still running (the game must tick for it). */
  readonly busy: boolean;
  /** While set, a tap on the map goes here instead (with the villager tapped, or 0). */
  setMapTapHandler(handler: ((villager: number) => void) | null): void;
  /** Where to read the villager whose panel is up over a building's row (0: none). */
  setViewedVillager(get: () => number): void;
  /** Told what a finger on the map is selecting (a villager or a building id; 0, 0: nothing), ahead of the game's steps. */
  setPreselectHandler(handler: (villager: number, building: number) => void): void;
  /** Closes any open bar, the build cards or a selection. */
  closeBars(): void;
  /** Opens the original's pause menu (backing out of a selection or an open bar first). */
  openPause(): void;
  /**
   * Picks `item` in the original's pause menu (Q 10 with a save, Q 11 without), answers its yes /
   * no prompt (Q 16) with yes and its message (Q 21) with OK, telling `onMessage` the message's
   * text record (/t 66 no memory, 67 saved). "resume" leaves the menu.
   */
  pauseMenu(item: PauseItem, onMessage?: (record: number) => void): void;
};

export type PauseItem = "resume" | "load" | "save" | "quit";
/** Settings and help open in the HUD but still occupy rows in the original menu. */
const PAUSE_ROWS: Record<number, readonly (PauseItem | "options" | "help")[]> = {
  10: ["resume", "load", "save", "options", "help", "quit"],
  11: ["resume", "save", "options", "help", "quit"],
};

export function attachTouchControls(
  screen: WideScreen,
  runtime: LegacyRuntimeState,
  keys: KeyState,
  refresh: () => void,
): TouchControls {
  const game = runtime.game;
  const canvas = screen.element;
  let script: Script | null = null;
  let viewedVillager: () => number = () => 0;
  let preselectHandler: (villager: number, building: number) => void = () => {};
  let preselected = false;
  let preselectIdle = 0; // ticks with no finger and no keys running
  const preselect = (villager: number, building: number) => {
    preselected = villager > 0 || building > 0;
    preselectIdle = 0;
    preselectHandler(villager, building);
  };
  const map = runtime.touchMap = new TouchMap(runtime);
  // Set by a drag on the map: the camera moves into the view on the next ticks.
  let follow = false;
  // Finger in client pixels. The preview tiles live on the touch map until release.
  let freshBox = false;
  let box: { x: number; y: number } | null = null;
  // The long-press arc: an SVG over the screen, above the finger.
  const arc = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  arc.setAttribute("class", "box-arc");
  arc.setAttribute("viewBox", "0 0 100 60");
  arc.innerHTML = '<path class="track" d="M 14 50 A 42 42 0 0 1 86 50"/><path class="fill" d="M 14 50 A 42 42 0 0 1 86 50" pathLength="100"/>';
  arc.style.display = "none";
  canvas.parentElement?.append(arc);
  const arcFill = arc.querySelector<SVGPathElement>(".fill")!;

  const toGame = (event: PointerEvent) => screen.locate(event.clientX, event.clientY);

  function* tapKey(key: OriginalKeyName): Script {
    keys.press(key);
    yield;
    keys.release(key);
    yield;
  }

  /** Steps a selection index toward `target` one key per press, then optionally confirms. */
  function* navigate(read: () => number, target: number, down: OriginalKeyName, up: OriginalKeyName, confirm: boolean): Script {
    // A screen ignores keys for its first few ticks (f.n:Z), so a press may not move anything;
    // give up only after three presses in a row change nothing.
    // A value seen twice means the target cannot be reached (a menu's title row, a wrapping list).
    const seen = new Set([read()]);
    for (let i = 0, stalls = 0; i < 16 && stalls < 3 && read() !== target; i += 1) {
      const before = read();
      yield* tapKey(read() < target ? up : down);
      stalls = read() === before ? stalls + 1 : 0;
      if (read() !== before && seen.has(read())) return;
      seen.add(read());
    }
    if (confirm && read() === target) yield* tapKey(OriginalKey.FIRE);
  }

  const run = (next: Script) => { script = next; };
  // The last order a tap gave villagers (w 1): a second tap near it soon after makes it a run.
  let lastOrder: { tx: number; ty: number; at: number } | null = null;
  // Capture keeps the moves and the lift coming to the element that saw the press. It throws for
  // a pointer the browser no longer tracks, which must not cost the key press.
  const capture = (element: Element, id: number) => { try { element.setPointerCapture(id); } catch { /* no capture */ } };

  // ---- the map ----
  const mapTop = () => game.selectionBb - game.selectionAx;
  const panelTop = () => 320 - game.selectionBa;
  const rowLimit = () => game.mapHeight - 2 - (game.selectionBa >> 5);
  const tileAt = (x: number, y: number): [number, number] =>
    [game.cameraColumn + Math.floor(x / TILE_W), game.cameraRow + Math.floor((y - mapTop()) / TILE_H)];
  const unitAt = (tx: number, ty: number) => runtime.gridC[ty]?.[tx] ?? 0;
  const tileOf = (id: number): [number, number] | null => {
    for (let y = 0; y < game.mapHeight; y += 1) {
      const row = runtime.gridC[y];
      if (!row) continue;
      const x = row.indexOf(id);
      if (x >= 0) return [x, y];
    }
    return null;
  };

  function movePreview(x: number, y: number) {
    map.preview = { x: Math.max(0, Math.min(game.mapWidth - 1, x)), y: Math.max(0, Math.min(rowLimit() - 1, y)) };
    game.cRFlag = map.validate();
  }

  function startPreview() {
    if (!map.placing || map.preview) return;
    const [tx, ty] = screen.centreTile();
    movePreview(tx, ty);
  }

  function tapMap(x: number, y: number) {
    if (game.loopMode !== 1 || game.cameraBFlag || game.columnScrollDelta || game.rowScrollDelta) return;
    const [rawX, rawY] = tileAt(x, y);
    const tx = Math.max(0, Math.min(game.mapWidth - 1, rawX));
    const ty = Math.max(0, Math.min(rowLimit() - 1, rawY));
    if (game.barMode === 3) {
      if (map.placing) movePreview(tx, ty);
      return;
    }

    const cell = unitAt(tx, ty);
    const villager = villagerAt(x, y);
    if (villager && (screen.buildingMenuOpen || (game.barMode === 1 && villager.id === game.selectedId))) return;
    const barOpen = game.barMode === 2 || game.barMode === 4;
    const viewed = barOpen && cell < 0 && cell >= -30 && runtime.denseState[BLD_KIND - cell] === 6 ? viewedVillager() : 0;
    if (viewed > 0) {
      selectPortrait(viewed, { x: tx, y: ty, building: -cell });
      return;
    }
    const target = tapWillSelect(x, y);
    if (target) {
      leaving = null;
      const [id, building] = target;
      if (building && barOpen && game.qCounter === building) return;
      lastOrder = null;
      const select = () => {
        if (game.loopMode !== 1) return;
        if (id && tileOf(id)) {
          freshBox = false;
          if (game.selectionGroup === 4) closeToMap();
          map.select(id);
        }
        else if (building && unitAt(tx, ty) === -building) {
          game.pendingP = false;
          runtime.stepLegacyF(building);
        }
        refresh();
      };
      if (barOpen || script) afterInput(() => { if (closeToMap()) select(); });
      else select();
      return;
    }
    if (game.barMode !== 1) return;
    freshBox = false;
    const now = performance.now();
    if (lastOrder && now - lastOrder.at <= DOUBLE_TAP_MS && Math.max(Math.abs(tx - lastOrder.tx), Math.abs(ty - lastOrder.ty)) <= 1) {
      lastOrder.at = now;
      map.order(lastOrder.tx, lastOrder.ty, true);
    } else {
      lastOrder = { tx, ty, at: now };
      map.order(tx, ty, false);
    }
    refresh();
  }

  type StoreTarget = { x: number; y: number; building: number };
  let leaving: { id: number; store?: StoreTarget; remaining: number } | null = null;

  function finishPortrait(id: number, store?: StoreTarget) {
    lastOrder = null;
    map.select(id);
    if (store && game.selectedId === id && unitAt(store.x, store.y) === -store.building &&
        runtime.denseState[BLD_KIND + store.building] === 6) map.order(store.x, store.y, false);
  }

  /** The portrait identifies a villager, even when the roster has reordered since the tap. */
  function selectPortrait(id: number, store?: StoreTarget) {
    if (game.loopMode !== 1 || game.barMode !== 2 || game.choosingChief || script ||
        id < 1 || id > 50 || !runtime.mainArrays.r.slice(0, game.frameLayoutAR).includes(-id)) return;
    const dense = runtime.denseState;
    if ((dense[UNIT_HP + id] ?? 0) <= 0) return;
    const inside = !tileOf(id);
    if (inside) {
      // Same exit order as confirming the portrait in LegacyZAf, without moving the menu cursor.
      const building = dense[UNIT_RECORD + id] ?? 0;
      if (building < 1 || building > 30 || (!game.entityFocusFlag && game.qCounter !== building)) return;
      stepLegacyEntityRecordCancel(dense, runtime.gridC, id, building, true, true, (record) => runtime.completeEntityRecord(record));
    }
    runtime.stepZAh();
    leaving = inside ? { id, store, remaining: EXIT_WAIT_TICKS } : null;
    if (!inside) finishPortrait(id, store);
    refresh();
  }

  /** What a tap at (x, y) will select, by tapMap's rules (BUG-085): an order, placing, a panel's
   *  tap on a villager select nothing; [villager, building], or null. */
  const tapWillSelect = (x: number, y: number): [number, number] | null => {
    if (game.loopMode !== 1 || mapTapHandler || game.barMode === 3 || game.cameraBFlag || game.columnScrollDelta !== 0 || game.rowScrollDelta !== 0) return null;
    const villager = villagerAt(x, y);
    if (game.barMode === 1) return villager && villager.id !== game.selectedId ? [villager.id, 0] : null;
    if (villager) return screen.buildingMenuOpen ? null : [villager.id, 0];
    const [rawX, rawY] = tileAt(x, y);
    const cell = unitAt(Math.max(0, Math.min(game.mapWidth - 1, rawX)), Math.max(0, Math.min(rowLimit() - 1, rawY)));
    // IDs 1..30 belong to us. The building's assigned villager can be nonzero.
    if (cell >= 0 || cell < -30) return null;
    if (game.barMode !== 0 && game.barMode !== 2 && game.barMode !== 4) return null;
    if ((game.barMode === 2 || game.barMode === 4) && viewedVillager() > 0 && (runtime.denseState[BLD_KIND - cell] ?? 0) === 6) return null; // theirs: BUG-080
    return [0, -cell];
  };

  /** Our villager (1..50) whose figure is nearest frame point (x, y), within about a tile: the
   *  cells around the tap, each unit placed by its walking offset (e[202 + id], e[303 + id]). */
  const villagerAt = (x: number, y: number): { id: number; tx: number; ty: number } | null => {
    const [tx, ty] = tileAt(x, y);
    const px = game.cameraColumn * TILE_W + x;
    const py = game.cameraRow * TILE_H + y - mapTop();
    let best: { id: number; tx: number; ty: number } | null = null;
    let bestDistance = Infinity;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const id = unitAt(tx + dx, ty + dy);
        if (id < 1 || id > 50) continue;
        const cx = (tx + dx) * TILE_W + TILE_W / 2 + (runtime.denseState[UNIT_OFFSET_X + id] ?? 0);
        const cy = (ty + dy) * TILE_H + TILE_H / 2 + (runtime.denseState[UNIT_OFFSET_Y + id] ?? 0);
        if (Math.abs(px - cx) > 16 || Math.abs(py - cy) > 18) continue;
        const distance = (px - cx) ** 2 + (py - cy) ** 2;
        if (distance < bestDistance) { bestDistance = distance; best = { id, tx: tx + dx, ty: ty + dy }; }
      }
    }
    return best;
  };

  /** Moves the view origin (f.I:B/f.K:B) toward (column, row) inside f.Y()'s bounds; f.A:Z redraws. */
  const panTo = (column: number, row: number) => {
    const minK = game.selectionFlags[4] ? 1 : 0;
    const maxK = game.mapHeight - game.viewRows - 1 - (game.selectionBa >> 5);
    const I = Math.max(0, Math.min(game.mapWidth - game.viewColumns, column));
    const K = Math.max(minK, Math.min(maxK, row));
    if (I === game.cameraColumn && K === game.cameraRow) return;
    game.cameraColumn = I;
    game.cameraRow = K;
    game.AFlag = true; // f.n() redraws the whole view
  };

  /** The camera follows the view while the preview stays on its world tile. */
  const followView = () => {
    if (game.loopMode !== 1) { follow = false; return; }
    if (game.cameraBFlag || game.columnScrollDelta !== 0 || game.rowScrollDelta !== 0) return;
    const want = screen.cameraInView();
    panTo(want.column, want.row);
    if (!gesture) follow = false;
  };

  // ---- screens other than the map: menus, dialogue, story ----
  const tapScreen = (x: number, y: number) => {
    if (storyOwnsInput(game) || game.screen === 22 || game.screen === 23) return;
    // The soft keys' corner icons are covered (WideScreen.menuFrame); the HUD's ✓ / ✗ replace them.
    // The main menu keeps only PLAY and HELP (user, 2026-10-17).
    const rows = game.screen === 0 ? runtime.touchMenuRows.slice(0, 2) : runtime.touchMenuRows;
    if (runtime.touchMenuQ === game.screen && rows.length > 0) {
      // A vertical menu (f.c(III)): a row laid out at offscreen y draws its text 8 lower, and the
      // screen shows offscreen y - 8, so the text's middle is at row y + 6 on screen.
      const half = rows.length > 1 ? Math.abs(rows[1]! - rows[0]!) / 2 : 10;
      let best = -1;
      rows.forEach((rowY, index) => { if (Math.abs(y - (rowY + 6)) <= half && best < 0) best = index; });
      if (best >= 0) run(pickRow(best));
      return;
    }
    run(tapKey(OriginalKey.FIRE)); // remaining legacy pages
  };

  /** A tap on menu row `index`: the highlight (f.Z:I) goes straight there -- UP / DOWN only step it
   *  by one, wrapping at f.ab (f.aB() / f.aC()) -- and FIRE confirms, once the screen takes keys
   *  (f.n:Z). Q 12 / 13 step over rows, so they still get the presses. */
  function* pickRow(index: number): Script {
    if (game.screen === 12 || game.screen === 13 || index >= game.ab) {
      yield* navigate(() => game.Z, index, OriginalKey.UP, OriginalKey.DOWN, true);
      return;
    }
    for (let i = 0; i < 10 && game.nFlag; i += 1) yield;
    game.Z = index;
    yield* tapKey(OriginalKey.FIRE);
  }

  let mapTapHandler: ((villager: number) => void) | null = null;
  const tap = (x: number, y: number, on: Gesture["on"]) => {
    if (on === "map" && mapTapHandler) { mapTapHandler(villagerAt(x, y)?.id ?? 0); refresh(); return; }
    if (on === "screen") tapScreen(x, y);
    else if (on === "map") tapMap(x, y);
  };

  // ---- pointer gestures on the game screen ----
  type Gesture = {
    id: number; sx: number; sy: number; cx: number; cy: number; // CSS pixels: at the press, and now
    x0: number; y0: number; // frame pixels at the press
    drag: boolean; on: "map" | "screen" | "top"; at: number; // performance.now() at the press
    /** Placing a building, pressed on its footprint: the drag moves it (UI design "放置建筑",
     *  2026-10-22), keeping the pressed tile's offset from the centre. */
    grip: [number, number] | null;
  };
  let gesture: Gesture | null = null;
  let gestureFrame = 0;
  let lastFrame = 0;

  // Keep scrolling with the finger over the HUD, but target the nearest unobscured tile.
  function dragPreview(g: Gesture) {
    if (!g.grip || !map.placing || !map.preview || screen.frozen) return;
    const rect = canvas.getBoundingClientRect();
    const scale = 1 / screen.gamePixelsPerCssPixel();
    const bounds = screen.placementBounds(g.cx - rect.left + TILE_W * scale);
    const area = map.footprint();
    if (!area) return;
    // Reserve the rows on either side of the grabbed tile. A finger can
    // continue across the sheet while the whole footprint stays on the map.
    const above = map.preview.y + g.grip[1] - area.row;
    const minY = bounds.top + (game.cSInt === 100 ? 24 : (above + 1) * TILE_H) * scale;
    const maxY = bounds.bottom - (area.rows - above) * TILE_H * scale;
    const y = Math.max(minY, Math.min(maxY, g.cy - rect.top));
    const point = screen.locate(g.cx, rect.top + y);
    const [tx, ty] = tileAt(point.x, point.y);
    movePreview(tx - g.grip[0], ty - g.grip[1]);
  }

  // A second finger on the map while the first drags it: pinch zoom about the point between them
  // (user 2026-10-29), moving both pans too. Never a tap; when one finger lifts, the other drags on.
  let pinch: { id: number; x: number; y: number } | null = null; // client pixels

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (gesture) {
      if (!pinch && !gesture.grip && gesture.on === "map" && toGame(event).on === "map") {
        event.preventDefault();
        capture(canvas, event.pointerId);
        pinch = { id: event.pointerId, x: event.clientX, y: event.clientY };
        gesture.drag = true;
        lastOrder = null;
        if (preselected) preselect(0, 0);
        arc.style.display = "none";
        if (box) { cancelBox(); refresh(); }
      }
      return;
    }
    // The primary touch started on a control, or its gesture was interrupted.
    if (event.pointerType === "touch" && !event.isPrimary) return;
    event.preventDefault();
    capture(canvas, event.pointerId);
    const point = toGame(event);
    const gx = point.x;
    const gy = point.y;
    const { on } = point;
    let grip: [number, number] | null = null;
    const area = on === "map" ? controls.footprint() : null;
    if (area) {
      const [tx, ty] = tileAt(gx, gy);
      if (tx >= area.column && tx < area.column + area.columns && ty >= area.row && ty < area.row + area.rows) {
        if (map.preview) grip = [tx - map.preview.x, ty - map.preview.y];
      }
    }
    gesture = { id: event.pointerId, sx: event.clientX, sy: event.clientY, cx: event.clientX, cy: event.clientY, x0: gx, y0: gy, drag: false, on, at: performance.now(), grip };
    if (on === "map") {
      const will = grip ? null : tapWillSelect(gx, gy);
      if (will) preselect(will[0], will[1]);
      cancelAnimationFrame(gestureFrame);
      lastFrame = performance.now();
      gestureFrame = requestAnimationFrame(frame);
    }
  });

  canvas.addEventListener("pointermove", (event) => {
    if (gesture && pinch && (event.pointerId === gesture.id || event.pointerId === pinch.id)) {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const ax = (gesture.cx + pinch.x) / 2 - rect.left;
      const ay = (gesture.cy + pinch.y) / 2 - rect.top;
      const apart = Math.hypot(gesture.cx - pinch.x, gesture.cy - pinch.y);
      const finger = event.pointerId === gesture.id ? gesture : pinch;
      if (finger === gesture) { gesture.cx = event.clientX; gesture.cy = event.clientY; }
      else { pinch.x = event.clientX; pinch.y = event.clientY; }
      const bx = (gesture.cx + pinch.x) / 2 - rect.left;
      const by = (gesture.cy + pinch.y) / 2 - rect.top;
      const now = Math.hypot(gesture.cx - pinch.x, gesture.cy - pinch.y);
      if (apart > 0 && now > 0) screen.zoomAt(now / apart, ax, ay);
      const k = screen.gamePixelsPerCssPixel();
      screen.panBy((ax - bx) * k, (ay - by) * k);
      follow = true;
      return;
    }
    if (!gesture || event.pointerId !== gesture.id) return;
    event.preventDefault();
    if (box) {
      box.x = event.clientX;
      box.y = event.clientY;
      updateBox();
    } else if (!gesture.drag) {
      // Before the arc shows, a small move already pans; once it shows, it takes a bigger one.
      const moved = Math.hypot(event.clientX - gesture.sx, event.clientY - gesture.sy);
      const arcShown = !gesture.grip && performance.now() - gesture.at >= LONG_MS;
      if (moved > (arcShown ? ARC_SLOP_PX : DRAG_PX)) {
        gesture.drag = true;
        lastOrder = null;
        if (preselected) preselect(0, 0);
        arc.style.display = "none";
      }
    }
    if (!gesture.grip && !box && gesture.drag && gesture.on === "map") {
      const k = screen.gamePixelsPerCssPixel();
      screen.panBy((gesture.cx - event.clientX) * k, (gesture.cy - event.clientY) * k);
      follow = true;
    }
    gesture.cx = event.clientX;
    gesture.cy = event.clientY;
    if (gesture.grip && gesture.drag) dragPreview(gesture);
  });

  /** One finger of a pinch lifted: the other one drags on. */
  const endPinch = (event: PointerEvent): boolean => {
    if (!gesture || !pinch || (event.pointerId !== gesture.id && event.pointerId !== pinch.id)) return false;
    if (event.pointerId === gesture.id) { gesture.id = pinch.id; gesture.cx = pinch.x; gesture.cy = pinch.y; }
    pinch = null;
    return true;
  };
  const finish = (event: PointerEvent) => {
    if (endPinch(event)) return;
    if (!gesture || event.pointerId !== gesture.id) return;
    const g = gesture;
    gesture = null;
    cancelAnimationFrame(gestureFrame);
    arc.style.display = "none";
    if (box) {
      box.x = event.clientX;
      box.y = event.clientY;
      updateBox();
      const end = map.boxEnd!;
      const anchor = map.boxStart!;
      cancelBox();
      if (canBox()) {
        // Preview never edits a saved row. Keep the old selection on an empty
        // drag and keep even a one-person box in the temporary list.
        const ids = inBox(runtime, anchor, end);
        if (ids.length && closeToMap()) {
          const row = runtime.mainArrays.aByte[4];
          row.fill(0);
          row.set(ids);
          for (const id of ids) runtime.denseState[UNIT_SELECTION + id] = 4;
          game.selectedId = game.kByte = 0;
          game.selectionGroup = 4;
          game.barMode = 1;
          runtime.runSelectionFlagsRefresh(true, true, false, false);
          freshBox = true;
        }
      }
      refresh();
      return;
    }
    // A fast swipe may end without a final pointermove.
    if (!g.grip && !g.drag && performance.now() - g.at < LONG_MS &&
      Math.hypot(event.clientX - g.sx, event.clientY - g.sy) <= DRAG_PX) {
      tap(g.x0, g.y0, g.on);
    } else {
      lastOrder = null;
      if (preselected) preselect(0, 0);
    }
  };
  function interrupt() {
    const redraw = !!box;
    gesture = null;
    pinch = null;
    cancelAnimationFrame(gestureFrame);
    arc.style.display = "none";
    if (preselected) preselect(0, 0);
    lastOrder = null;
    cancelBox();
    if (redraw) refresh();
  }
  const aborted = (event: PointerEvent) => {
    if (gesture?.id === event.pointerId || pinch?.id === event.pointerId) interrupt();
  };
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", aborted);
  canvas.addEventListener("lostpointercapture", aborted);
  window.addEventListener("blur", interrupt);
  document.addEventListener("visibilitychange", () => { if (document.hidden) interrupt(); });
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());

  /** A finger near the screen's edge (the map's lower edge at `bottom`) moves the view; true if it did. */
  const edgePan = (x: number, y: number, bottom: number, seconds = 1 / 60): boolean => {
    const rect = canvas.getBoundingClientRect();
    const push = (position: number, low: number, size: number) => {
      const band = size * EDGE_BAND;
      if (position < low + band) return -(1 - Math.max(0, position - low) / band);
      if (position > low + size - band) return 1 - Math.max(0, low + size - position) / band;
      return 0;
    };
    const dx = push(x, rect.left, rect.width);
    const dy = push(y, rect.top, bottom - rect.top);
    if (dx === 0 && dy === 0) return false;
    const step = EDGE_SPEED * seconds * screen.gamePixelsPerCssPixel();
    screen.panBy(dx * step, dy * step);
    return true;
  };

  /** Every display frame while a finger is on the map: the long-press arc, the box's start, and
   *  edge scrolling during box selection or placement. */
  function frame(now: number): void {
    if (!gesture || gesture.on !== "map") return;
    if (game.loopMode !== 1 || screen.frozen || (box && !canBox())) { interrupt(); return; }
    const seconds = Math.max(0, Math.min(50, now - lastFrame)) / 1000;
    lastFrame = now;
    // A drag or a long press is no tap: nothing selected after all.
    if (preselected && (gesture.drag || box || now - gesture.at >= LONG_MS)) preselect(0, 0);
    if (box) {
      const rect = canvas.getBoundingClientRect();
      if (edgePan(box.x, box.y, rect.bottom)) updateBox();
    } else if (gesture.grip) {
      // A stationary press and the shaman's spell target do not scroll the map.
      if (gesture.drag && map.placing && map.preview && game.cSInt !== 3 && !screen.frozen &&
          edgePan(gesture.cx, gesture.cy, canvas.getBoundingClientRect().top + screen.placementBounds().bottom, seconds)) {
        follow = true;
        dragPreview(gesture);
      }
    } else if (!gesture.drag && canBox()) {
      const progress = (now - gesture.at - LONG_MS) / ARC_MS;
      if (progress >= 1) startBox();
      else if (progress >= 0) {
        const rect = canvas.getBoundingClientRect();
        arc.style.left = `${gesture.sx - rect.left - 40}px`;
        arc.style.top = `${gesture.sy - rect.top - 72}px`;
        arc.style.display = "block";
        arcFill.style.strokeDasharray = `${progress * 100} 100`;
      }
    }
    gestureFrame = requestAnimationFrame(frame);
  }

  const canBox = () => !script && game.loopMode === 1 && game.barMode <= 1 && !mapTapHandler && !screen.frozen;

  function startBox(): void {
    if (!gesture) return;
    arc.style.display = "none";
    const [tx, ty] = tileAt(gesture.x0, gesture.y0);
    map.boxStart = { x: tx, y: ty };
    box = { x: gesture.sx, y: gesture.sy };
    updateBox();
    refresh();
    navigator.vibrate?.(30);
  }

  function updateBox(): void {
    if (!box) return;
    const point = screen.locate(box.x, box.y);
    const [tx, ty] = tileAt(point.x, point.y);
    const x = Math.max(0, Math.min(game.mapWidth - 1, tx));
    const y = Math.max(0, Math.min(rowLimit() - 1, ty));
    map.boxEnd = { x, y };
  }

  function cancelBox(): void {
    box = null;
    map.boxStart = map.boxEnd = null;
  }

  /** Let an outstanding key sequence release its keys first. */
  function afterInput(action: () => void): void {
    const previous = script;
    if (!previous) { action(); return; }
    run((function* () { yield* previous; action(); })());
  }

  /** Restore the panel under a preview or prompt, then dismiss it and any selection. */
  function closeToMap(): boolean {
    if (game.loopMode !== 1 || game.choosingChief) return false;
    leaving = null;
    lastOrder = null;
    map.feedback = null;
    map.preview = null;
    if (game.barMode === 3 || game.barMode === 4) runtime.stepLegacyL(-1);
    if (game.barMode === 2) runtime.stepZAh();
    freshBox = false;
    if (game.barMode === 1) {
      clearGameplaySelection(runtime);
      restoreSquadMarks(runtime);
    }
    return game.barMode === 0;
  }

  function activateCommand(codes: readonly number[]) {
    leaving = null;
    // Populate the same command list the game uses, so unavailable actions stay unavailable.
    runtime.runSelectionFlagsRefresh(true, false, false, false, true);
    game.barMode = 2;
    runtime.stepFrameSelectionTransition();
    const entries = runtime.mainArrays.r.slice(0, game.frameLayoutAR);
    const slot = entries.findIndex((code) => codes.includes(code));
    if (slot < 0) { runtime.stepZAh(); refresh(); return; }
    game.menuCursor = slot;
    const code = entries[slot];
    runtime.stepGameplayZAf();
    if (code === 14 || code === 15) runtime.stepZAh();
    else if (code === 10 || code === 13) {
      runtime.stepFrameSelectionTransition();
      game.pendingP = false;
    }
    startPreview();
    refresh();
  }

  function sendForWeapons(code: number): boolean {
    if (!screen.buildingMenuOpen || script) return false;
    if (!equipGroup(runtime, code)) return false;
    lastOrder = null;
    game.barMode = 1;
    game.selectedId = 0;
    runtime.runSelectionFlagsRefresh(true, true, false, false);
    map.feedback = null;
    refresh();
    return true;
  }

  const controls: TouchControls = {
    bindKey(button: HTMLElement, key: OriginalKeyName) {
      const up = () => { if (button.dataset.down) { delete button.dataset.down; keys.release(key); } };
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        capture(button, event.pointerId);
        button.dataset.down = "1";
        keys.press(key);
      });
      button.addEventListener("pointerup", up);
      button.addEventListener("pointercancel", up);
      button.addEventListener("lostpointercapture", up);
      window.addEventListener("blur", up);
      button.addEventListener("contextmenu", (event) => event.preventDefault());
    },
    get boxing() { return box !== null; },
    get busy() { return script !== null; },
    get canStore() {
      return freshBox && !box && game.barMode === 1 && game.selectionGroup === 4 && !!runtime.mainArrays.aByte[4][0];
    },
    squad(row, action) {
      if (game.loopMode !== 1 || game.choosingChief || game.barMode > 1 || script || box) return;
      if (action === "disband") {
        if (game.selectionGroup === row) closeToMap();
        writeSquad(runtime, row, []);
        refresh();
        return;
      }
      const store = action === "store";
      if (store ? !controls.canStore : !runtime.mainArrays.aByte[row]?.[0]) return;
      if (store) {
        const ids = members(runtime, 4);
        if (!ids.length) return;
        writeSquad(runtime, row, ids);
      }
      freshBox = false;
      leaving = null;
      lastOrder = null;
      map.feedback = null;
      if (preselected) preselect(0, 0);
      const jump = !store && game.selectionGroup === row;
      runtime.stepGroupKey(false, row);
      restoreSquadMarks(runtime);
      game.selectedId = 0;
      if (jump) screen.updateView();
      refresh();
    },
    appointChief(id: number) {
      if (!game.choosingChief || game.loopMode !== 1 || game.barMode !== 2 || !game.entityFocusFlag ||
          id < 1 || id > 50 || runtime.denseState[UNIT_HP + id] <= 0 || runtime.denseState[UNIT_AGE + id] < 12) return false;
      // Target the tapped ID directly. A moving roster must never redirect the confirmation.
      const index = runtime.mainArrays.r.slice(0, game.frameLayoutAR).indexOf(-id);
      if (index < 0) return false;
      game.menuCursor = index;
      game.selectedId = game.kByte = id;
      runtime.stepGameplayZAf();
      const appointed = !game.choosingChief && runtime.mainArrays.aShort[0]?.[17] === id;
      refresh();
      return appointed;
    },
    pickInBar(index: number, presses = 1) {
      if (game.barMode !== 2) return;
      if (screen.buildCardsOpen || screen.buildingMenuOpen) {
        if (index < 0 || index >= game.frameLayoutAR || game.zlYInt === 4) return;
        const code = runtime.mainArrays.r[index];
        // Portraits still use the separate villager selection path. Only the HUD's
        // confirmation button may request demolition, never a single item tap.
        if (code === undefined || code < 0 || presses !== (code === 17 ? 2 : 1)) return;
        if ((code <= 5 || code === 29) && sendForWeapons(code)) return;
        game.menuCursor = index;
        runtime.stepGameplayZAf();
        if (code === 17 && game.zlYInt === 3) runtime.stepLegacyL(-2);
        startPreview();
        refresh();
        return;
      }
      run((function* () {
        yield* navigate(() => game.menuCursor, index, OriginalKey.LEFT, OriginalKey.RIGHT, presses > 0);
        for (let i = 1; i < presses; i += 1) yield* tapKey(OriginalKey.FIRE);
      })());
    },
    adjustInBar(index: number, delta: -1 | 1) {
      if (!screen.buildingMenuOpen || game.barMode !== 2 || index < 0 || index >= game.frameLayoutAR) return;
      const arrays = runtime.mainArrays;
      const code = arrays.r[index];
      const orders = arrays.aByte3[0]?.[game.zScratchAuByte];
      if (code === undefined || code < 0 || code > 5 || !orders || orders[11] !== game.qCounter ||
          runtime.denseState[BLD_KIND + game.qCounter] !== 0) return;
      game.menuCursor = index;
      adjustWeaponCount(arrays.s, index, orders, code, game.frameLayoutAT, delta);
      refresh();
    },
    cancelAim() {
      if (game.loopMode !== 1 || game.barMode !== 3 || !game.selectionFlags[2] || game.cSInt > 2) return;
      runtime.stepLegacyL(-1);
      refresh();
    },
    cancelPlacement() {
      if (!map.placing) return;
      // A flag returns straight to the map. A building restores the card list.
      runtime.stepLegacyL(-1);
      map.preview = null;
      refresh();
    },
    fireAt(tx, ty) { map.giveTo(tx, ty); },
    villagerTile: tileOf,
    selectVillager: selectPortrait,
    setViewedVillager(get: () => number) { viewedVillager = get; },
    setPreselectHandler(handler) { preselectHandler = handler; },
    setMapTapHandler(handler: ((villager: number) => void) | null) { mapTapHandler = handler; },
    closeBars() {
      if (preselected) preselect(0, 0);
      afterInput(() => { if (closeToMap()) refresh(); });
    },
    cancelGesture: interrupt,
    footprint: () => map.footprint(),
    place() { map.place(); refresh(); },
    command(codes: readonly number[]) {
      afterInput(() => { if (closeToMap()) activateCommand(codes); });
    },
    openBuildList() { controls.command([10]); },
    openPause() {
      interrupt();
      afterInput(() => {
        if (!closeToMap()) return;
        openGameplayPause(game);
        refresh();
      });
    },
    pauseMenu(item: PauseItem, onMessage?: (record: number) => void) {
      if (item === "resume") {
        afterInput(() => {
          if (game.loopMode !== 0 || !PAUSE_ROWS[game.screen]) return;
          runtime.stepDefaultAn();
          runtime.stepDefaultAd();
          refresh();
        });
        return;
      }
      afterInput(() => {
        const rows = PAUSE_ROWS[game.screen];
        if (game.loopMode !== 0 || !rows) return;
        const index = rows.indexOf(item);
        if (index < 0) return;
        // The HUD has already asked for confirmation. Run the same menu transitions
        // without navigating from the previous row or advancing the simulation.
        game.Z = index;
        runtime.stepDefaultAo();
        if (game.screen === 16) runtime.stepDefaultAo();
        runtime.stepDefaultAd();
        if (game.screen === 22) {
          runtime.stepDefaultAm();
          runtime.stepDefaultAd();
        }
        if (item === "save" && game.screen === 21) {
          onMessage?.(game.vInt);
          runtime.stepDefaultAo();
        }
        refresh();
      });
    },
    focus(tx: number, ty: number) {
      if (game.loopMode !== 1) return;
      const rows = Math.max(1, Math.floor((panelTop() - mapTop()) / TILE_H));
      panTo(tx - (game.viewColumns >> 1), ty - (rows >> 1));
      screen.centerOn(tx, ty);
    },
    cancel() {
      freshBox = false;
      interrupt();
      leaving = null;
      script = null;
      follow = false;
    },
    afterStep() {
      if (!leaving) return;
      const { id, store } = leaving;
      if (game.loopMode !== 1 || game.barMode !== 0 || script || (runtime.denseState[UNIT_HP + id] ?? 0) <= 0) {
        leaving = null;
      } else if (tileOf(id)) {
        leaving = null;
        finishPortrait(id, store);
      } else if (--leaving.remaining <= 0) leaving = null;
    },
    step() {
      if (game.barMode !== 1) { lastOrder = null; map.feedback = null; }
      if (!map.placing) map.preview = null;
      if (preselected) { preselectIdle = gesture || script ? 0 : preselectIdle + 1; if (preselectIdle > 1) preselect(0, 0); }
      startPreview();
      stepInput();
    },
  };
  return controls;

  function stepInput(): void {
    if (follow && !box) followView();
    if (script && script.next().done) script = null;
  }
}
