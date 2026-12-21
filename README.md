# Prehistoric Tribes · Web

**English** · [中文](README.zh-CN.md)

**Prehistoric Tribes** is a 2008 J2ME real-time strategy game for mobile phones. This is a remake for the web: open it in a browser and play.
The game rules are ported from the original program method by method; the graphics, controls and interface are redone for touch phones: redrawn HD art, a WebGL map, English and Chinese.

This project is made by [BOMBWCC](https://github.com/BOMBWCC) together with Claude (an AI by Anthropic).

> An unofficial fan remake, for learning and sharing only. The original game and its art, music and text belong to their respective owners.

**[Play online](https://bombwcc.github.io/Prehistoric_Tribes_Web/)** · [Report a problem](https://github.com/BOMBWCC/Prehistoric_Tribes_Web/issues)

On a phone, play in portrait mode. Use **Add to Home Screen** to launch the game in full screen.

## Touch controls

| To | Gesture |
|---|---|
| Explore | Drag the map with one finger. Pinch to zoom. Tap the horn and choose **Mini map** to see the whole area. |
| Select a group | Hold the map until the ring fills, then drag a box around the villagers. Tap × to clear the selection. |
| Save a squad | Select villagers and tap **+**. Tap a squad to select it, then tap it again to find it on the map. Hold its portrait to replace or disband it. |
| Give an order | Tap a villager, then tap open ground to walk or a resource to gather it. Double-tap to run. Villagers carrying supplies or throwing stones can only walk. |
| Call someone out of a building | Open the building or the horn’s **Villagers** list. Tap a portrait to inspect it, then ✓ to call the villager outside. Going back leaves them at work. |
| Place a building or flag | Drag the preview to the screen edge to scroll the map. Tap ✓ to confirm. For a new building, select a villager and tap the site to start construction. |
| Hand out a weapon | Drag a weapon from the store onto an adult villager. Release when a ring appears at their feet. |

Open **Menu → Help** during a game for 22 pages in four chapters, in English and Simplified Chinese. Choose a topic at the top or page through the guide.

## Run it locally

GitHub Pages builds with Node.js 20. The function tests need a version that supports `--experimental-strip-types`. We tested with Node.js 26.5.0.

```bash
cd web
npm ci
npm run dev          # dev server at http://localhost:5173 (on a phone on the same Wi-Fi, use the computer's LAN address)
npm run build        # type check + bundle into web/dist/
```

## Development notes (Chinese)

[Project handoff](docs/handoff.zh-CN.md) · [Milestones and releases](docs/milestones.md) · [Development log](docs/dev-log.md) · [Bug tracker](docs/bugs.md)

## Tests

```bash
cd web
npm test             # function tests: scripts/verify-*.mjs, one per ported original method
npm run scenarios    # scenario tests: tests/scenarios/*.mjs, play a game in headless Chrome and check the rules and the UI
npm run scenarios -- touch-map BUG-085  # Check direct orders, panel response and low-health bars
npm run scenarios -- "help:" "placing:" "armoury:" "portrait timing" BUG-093
```

Scenario tests use a local installation of Google Chrome. Each filter matches part of a scenario name. See the [manual test checklist](web/tests/test-cases.md) for device checks.

## Layout

```
web/                    the game (TypeScript; the map is drawn with PixiJS, the interface is HTML)
  index.html            entry page
  src/                  the code, see the next section
  public/
    hd/                 HD art: map pieces, buildings, animals, effects, interface, menus, story pictures, portraits
      catalog.json      art catalog: where each picture sits on its tile (made by scripts/make-catalog.mjs)
    i18n/               game text (zh-CN, en): story.json story and tutorial, ui.json interface, help.json help,
                        speakers.json story characters' names, names.json villager names
    assets/             the original's rule data, maps, music and text tables
  scripts/              function tests verify-*.mjs; tools: import-hd.mjs imports the HD art, make-catalog.mjs builds the catalog
  tests/                scenario tests: run.mjs runner, scenarios/ the test groups, baseline/ random-play baselines
tools/debug/stage.js    debugging: set up a game situation in the browser (the scenario tests use it too)
docs/translation-zh-CN.json   Chinese for the few original screens still in use
```

## The code: which file does what

Paths are relative to `web/src/`. A `Legacy*.ts` file is a line-by-line translation of one method of the original, named in the file's header; the `*Runtime.ts` files wire those methods together.

### Start-up and the whole

| File | What it does |
|---|---|
| `main.ts` | start-up, the game loop (8 steps a second), connecting the parts |
| `core/LegacyRuntimeState.ts` | the runtime state that holds all game data |
| `core/LegacyGameState.ts`, `DenseLayout.ts` | the game state's fields and how unit and building data are laid out (`UNIT_*`, `BLD_*`) |
| `core/DataTables.ts` | the original's data tables by number and meaning, e.g. the raid interval table |
| `core/LegacyGameplayTick.ts` | one step of a game: update units, tribes and the world in turn |
| `platform/` | the browser layer: canvas, images, keys (`Input.ts`), sound (`Audio.ts`), storage (`RecordStore.ts`), the original's random numbers (`LegacyRandom.ts`) |

### Villagers and units (`sim/units/`)

| File | What it does |
|---|---|
| `UnitRuntime.ts` | each step's update of the units |
| `LegacyEntityTargetStep.ts`, `LegacyEntityMoveTrigger.ts` | a step towards the target; taking a "go there" order |
| `LegacyEntityWorkDeposit.ts` | gathering and carrying things back to the store |
| `LegacyEntityHappiness.ts`, `LegacyEntityCourtship.ts`, `LegacyEntityHousing.ts` | mood; courtship and children; giving the homeless a hut |
| `LegacyEntitySkillGain.ts` | skills growing with work |
| `LegacyEntityStrikeGate.ts`, `LegacyEntityHealthDelta.ts` | one attack (hit and damage); health changes |
| `LegacyEntityEquipIssue.ts`, `LegacyEntityProduceItem.ts` | handing out weapons from the store; making weapons in the armoury |
| `LegacyEntityPlacement.ts`, `LegacyEntityResourceCost.ts` | placing buildings; building, upgrade and repair costs |
| `LegacyAnimalRoam.ts`, `LegacyAnimalHitReaction.ts` | animals wandering; animals fleeing or fighting back when hit |
| `LegacyEntityAbduction.ts` | enemies carrying children off with balloons |

### Tribes, enemies and story (`sim/tribe/`)

| File | What it does |
|---|---|
| `TribeRuntime.ts` | each step's update of the tribes; how far buildings may be upgraded |
| `LegacySubsystemBuildingEconomy.ts` | construction progress, completion, calling builders |
| `LegacySubsystemAs.ts`, `Av.ts`, `Aw.ts`, `At.ts` | when the next raid comes, who goes, marching to the gathering point, picking people and buildings to attack |
| `LegacySubsystemUnitTraining.ts` | enemy reinforcements and training |
| `LegacySubsystemBM.ts` | walking to the spot for form up and call to arms |
| `LegacySubsystemEntityRRoll.ts`, `LegacySubsystemEntityRegen.ts` | hunger and tiredness over time; healing |
| `LegacySubsystemAk.ts` | winning and losing |
| `LegacySubsystemAl.ts` | the tutorial's steps: waiting for the player to do each one |
| `LegacySubsystemV.ts`, `LegacySubsystemU.ts` | each mission's story script (U for mission 4) |

### Map and pathfinding (`sim/world/`)

| File | What it does |
|---|---|
| `WorldRuntime.ts` | loading the map, each step's update of the world; berries added to the custom maps |
| `LegacyMapRleDecoder.ts`, `LegacyTerrainAdjustment.ts` | unpacking the map data, adjusting the terrain |
| `LegacyPathE.ts`, `LegacyPathPreparation.ts`, `LegacyPathDirection.ts`, `LegacyPathCellPredicate.ts` | **pathfinding**: the search, its preparation, choosing a direction, which tiles can be walked |
| `LegacyNearestCandidateSearch.ts` | finding the nearest target (tree, stones, building…) |
| `LegacyFootprintCheck.ts`, `LegacyOccupancyClass.ts` | whether a building fits; a tile's fog and occupancy |
| `MapUpkeep.ts` | demolition timers, remembering buildings once seen |

### Drawing (`render/`)

| File | What it does |
|---|---|
| `PixiMap.ts` | the WebGL map: ground chunks, trees, stones and buildings, people and animals (sliding between steps), effects, fog, placement tiles, the selection frame |
| `MapScene.ts` | working out from the game state which people, marks and effects to draw now |
| `HdArt.ts` | finding HD pictures in the catalog, putting villagers together from their parts |
| `MapMargin.ts` | the border around the map |
| `LegacyCameraScroll.ts`, `LegacyCameraFollow.ts` | moving and following with the camera |
| `LegacyMapOverview.ts` | the mini map's colour for each tile |
| `RenderRuntime.ts`, `WideView.ts` | the parts of the original's drawing code still in use (the villager panel's numbers, the export tools) |

### Interface and controls (top of `web/src/`)

| File | What it does |
|---|---|
| `WideScreen.ts` | the screen and the view: where it looks, dragging, zooming, screen points to tiles |
| `TouchControls.ts`, `TouchMap.ts` | Map orders use villager IDs and tile coordinates. Dragging a building or flag to the edge scrolls the map and updates the preview. Desktop players use the mouse. |
| `Hud.ts` | the in-game interface: top bar, build button and list, command button (call to arms, form up, villagers, mini map), building panel, villager panel, squads, placing buildings and flags, choosing a chief, game menu |
| `StartMenu.ts` | the start menu: campaign / custom, difficulty, maps, language, sound |
| `StoryHud.ts` | playing story and dialogue, the bottom dialogue box, villagers' replies, the win / lose and score pages |
| `story/StoryData.ts`, `story/StoryScenes.ts` | the original's dialogue numbers to story segment names; the scenes (cave animation, story pictures) |
| `Alerts.ts` | message bars (born, finished, under attack…), tap to jump to the place |
| `MiniMap.ts` | the mini map page |
| `Settings.ts`, `HelpCard.ts`, `MenuHud.ts` | the settings card, the help card, the buttons on the original's menu screens |
| `text/UiText.ts` | interface text in the current language (`ui("group.name")`) |
| `ui/` | the original's menu flow and commands (`LegacyStateMachine.ts` switches screens, `LegacyZAf.ts` and friends are the command bar's commands) |
| `save/` | saving and loading (`RmsGameplayRecord.ts` is the save format) |

## Reporting problems

Issues are welcome. Please include: phone or computer and browser, language, which mission, what you did, what you saw and what you expected; a screenshot helps.
