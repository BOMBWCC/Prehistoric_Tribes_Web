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

- `web/src/TouchControls.ts` 识别点按、拖动和框选。`web/src/TouchMap.ts` 按村民编号和地图格下令。`web/src/Hud.ts` 负责面板、拖放反馈和确认。
- 选择武器或对人施法时，`barMode` 与放建筑时一样都是 3。只有需要选地块时才创建 `preview`。否则，点屏幕正中的村民可能被当成拖动放置格。调试工具 `S.look` 也要遵守这个条件。
- 仓库发武器以松手位置为准。选中圈只负责提示。手指从面板向上拖时经过地图下沿，视野应保持稳定。向下回拖至少 10 个 CSS 像素后，下沿才允许向下滚动。
- 拖放建筑、集结旗与全员备战旗时，手指在屏幕边缘停住也要继续滚动，预览按新视野重新计算。手指移到资源栏或取消按钮上方时，落点受 `WideScreen.placementBounds` 限制。确认勾需要避开旗子和取消按钮（BUG-089）。
- 建造卡片和号角命令会在点击时选取当前列表中的项目，立即调用原有确认逻辑。用 E02a 检查预览是否仍要等待游戏步。军械库的增减直接写当前建筑对应的生产队列，保留 0 到 9 的限制。建筑面板的物品和命令按下标选取，拆除只在玩家确认后执行。
- 名单和建筑面板按当前查看的村民编号确认。返回后不能从 `menuCursor` 补默认人选（BUG-093）。室外村民当场选中，室内村民收到出门命令后由 `TouchControls.afterStep` 等待最多 40 步，回到地图时选中。期间的新选择优先。

## 本地验证

在仓库根目录运行。场景测试使用本机 Chrome，完整手测清单见 [test-cases.md](../web/tests/test-cases.md)。

```sh
npm --prefix web run scenarios -- "portrait timing" "villager list:" "portraits in" "several villagers:" "BUG-080"
npm --prefix web run scenarios -- "armoury:" "store:" "upgrade:" "demolish:" "sanctuary healing"
npm --prefix web run scenarios -- "help:" "placing:" "rally /" "pinch:"
npm --prefix web run scenarios -- touch-map "store:" "real touch:" jobs
npm --prefix web run scenarios -- "automatic sanctuary care" "sanctuary healing" BUG-069 BUG-033 BUG-084
npm --prefix web test
npm --prefix web run build
npm --prefix web run scenarios
```
