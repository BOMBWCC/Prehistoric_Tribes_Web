# Web 版开发交接

日常开发在 `BOMBWCC/Prehistoric_Tribes_Web` 完成。推送 `main` 会自动构建并发布 GitHub Pages。旧移植仓库里的 `publish.sh` 会覆盖此工作目录，不能用它同步这里的改动。

## 接手时先看

| 想知道什么 | 记录位置 |
|---|---|
| 当前阶段、线上版本、本地待发布内容和下一项 | [里程碑](milestones.md) |
| 哪天改了什么、如何验证、哪些尚未提交 | [开发日志](dev-log.md) |
| 现象、复现步骤、原因、修复和未决问题 | [BUG 记录](bugs.md) |

## 如何续写

- 发现问题先在 BUG 记录中查重。已有问题在原编号下追加日期和进展，新问题接着最大编号往下排。保留玩家描述，区分实测、推测和已确认的原因。
- 修复时写明改动、验证方法、结果和发布情况。未复现的问题保留 OPEN。只调整测试时说明游戏行为是否改变。
- 每批工作结束后更新开发日志。达到阶段目标或发布时更新里程碑，列出实际发布的提交和未发布的改动。日常记录不需要单独提交或推送。

## 触屏操作

- 开始菜单由 `web/src/StartMenu.ts` 处理。从主菜单到开局，`beginGame` 直接执行所选菜单项，停在画面 22，后续由游戏循环加载。新战役遇到旧版已解锁章节列表时选择首章，默认开教程（BUG-098）。战役的“继续”要区分章节进度和局内存档，首次开局也要保存正确的难度和教程设置（BUG-099）。
- 回到主菜单要清理旧局消息（BUG-100）。启动图和开始菜单覆盖期间，浏览器按键不能操纵底下的旧菜单（BUG-101）。
- 正常启动在 `initializeOriginalLoop` 后、首个游戏步前调用 `applyStartupPreferences`。调试启动保留原始入口。语言读 `pt.language`，音乐读 `pt.music`，默认英文静音。主菜单和局内设置统一通过 `toggleOption` 保存音乐。测试刷新偏好时使用真实启动，每条场景自带独立存储（BUG-102 至 104）。
- [StoryHud](../web/src/StoryHud.ts)负责剧情、回话和结算。剧情暂停世界，在最后一页后的游戏步恢复镜头。村民回话先取文字，再确认并恢复地图（BUG-105）。结算根据画面 15 的 `mByte === -1` 和 `vInt === 71` 识别分数页，不能等旧画面的文字刷新（BUG-106）。翻页和重开选项共用 300 毫秒防连点间隔。切换界面用 `refreshHud(false)`，重开地图仍由游戏循环加载。
- `web/src/TouchControls.ts` 识别点按、拖动和框选。`web/src/TouchMap.ts` 按村民编号和地图格下令。`web/src/Hud.ts` 负责面板、拖放反馈和确认。
- 选择武器或对人施法时，`barMode` 与放建筑时一样都是 3。只有需要选地块时才创建 `preview`。否则，点屏幕正中的村民可能被当成拖动放置格。调试工具 `S.look` 也要遵守这个条件。
- 仓库发武器以松手位置为准。选中圈只负责提示。手指从面板向上拖时经过地图下沿，视野应保持稳定。向下回拖至少 10 个 CSS 像素后，下沿才允许向下滚动。
- 拖放建筑、集结旗与全员备战旗时，手指在屏幕边缘停住也要继续滚动，预览按新视野重新计算。手指移到资源栏或取消按钮上方时，落点受 `WideScreen.placementBounds` 限制。确认勾需要避开旗子和取消按钮（BUG-089）。
- 建造卡片和号角命令会在点击时选取当前列表中的项目，立即调用原有确认逻辑。用 E02a 检查预览是否仍要等待游戏步。军械库的增减直接写当前建筑对应的生产队列，保留 0 到 9 的限制。建筑面板的物品和命令按下标选取，拆除只在玩家确认后执行。
- 名单和建筑面板按当前查看的村民编号确认。返回后不能从 `menuCursor` 补默认人选（BUG-093）。室外村民当场选中，室内村民收到出门命令后由 `TouchControls.afterStep` 等待最多 40 步，回到地图时选中。期间的新选择优先。
- 取消放置时，建筑回建造列表，旗子直接回地图。关闭整个面板用 `closeToMap`，同时清除临时选择。暂停和恢复直接切换游戏状态，不能只切换菜单可见性（BUG-066）。
- 编队按钮将队伍行号 2 或 3 直接交给 `stepGroupKey`。模拟按键回放才从数字键推算队伍。切队后紧接着点地，只有新队伍应收到命令（BUG-097）。
- 暂停菜单用 `actionWFlag` 判断自定义存档，战役看 `tByte`。`wFlag` 只表示按键状态（BUG-096）。覆盖、读档和退出由 HUD 先确认，`pauseMenu` 再直接执行。覆盖失败时要恢复两种存档的原标记，保留读档入口（BUG-077）。
- 界面关闭时还要检查 Pixi 人物上的选中标记。调用 `refreshSelection` 刷新当前画面，保留移动插值的起点与计时（BUG-095）。

## 本地验证

在仓库根目录运行。场景测试使用本机 Chrome，完整手测清单见 [test-cases.md](../web/tests/test-cases.md)。

```sh
npm --prefix web run scenarios -- "story:" "win:" "lose:" "campaign: the opening"
npm --prefix web run scenarios -- boot.mjs storage
npm --prefix web run scenarios -- start.mjs "start menu:" "campaign: the opening" "custom:"
npm --prefix web run scenarios -- touch-flow storage "squads:"
npm --prefix web run scenarios -- "close timing" "pause timing" "game menu:" "several villagers:" "storage:"
npm --prefix web run scenarios -- "portrait timing" "villager list:" "portraits in" "several villagers:" "BUG-080"
npm --prefix web run scenarios -- "armoury:" "store:" "upgrade:" "demolish:" "sanctuary healing"
npm --prefix web run scenarios -- "help:" "placing:" "rally /" "pinch:"
npm --prefix web run scenarios -- touch-map "store:" "real touch:" jobs
npm --prefix web run scenarios -- "automatic sanctuary care" "sanctuary healing" BUG-069 BUG-033 BUG-084
npm --prefix web test
npm --prefix web run build
npm --prefix web run scenarios
```
