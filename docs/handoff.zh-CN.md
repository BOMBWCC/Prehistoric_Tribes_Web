# Web 版开发交接

日常开发在 `BOMBWCC/Prehistoric_Tribes_Web` 完成。推送 `main` 会自动构建并发布 GitHub Pages。旧移植仓库里的 `publish.sh` 会覆盖此工作目录，不能用它同步这里的改动。

## 当前范围（2026-12-30）

原计划自动验证已收尾。保留现有单机规则与 WebRTC 休闲对战，未安排额外功能。本批修复和复测结果见[里程碑](milestones.md)。以下早期流程供回归和排错参考。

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

### 本地文档

临时笔记放在 `docs/local/` 或使用 `docs/*.local.md`。界面素材盘点和生成的 `docs/ui-translation.yml` 只保留在本地，旧记录中的链接指向发布时的快照。新检出的仓库可用 `node web/scripts/export-ui-review.mjs` 生成最新对照表。提交时保留游戏读取的 JSON 和项目交接、里程碑、BUG、开发日志、联机方案及测试清单。

## 双人好友房与本地练习

**Pages 默认使用 WebRTC。** 见[当前联机方案](multiplayer.zh-CN.md)。`npm --prefix web run build` 生成 Pages 双入口，主菜单带 2 的石牌进入好友房。`npm --prefix web run test:duel:p2p` 验证直连，可加 `DUEL_CLOUD=1` 测公共信令。房主浏览器推进模拟，客人可恢复，房主关页结束。Render 搁置。下文 5180 和 5181 是保留的 WebSocket 练习服，仅用于本地对照和回归。

入口和命令见[双人联机方案](multiplayer.zh-CN.md)。独立构建在 `web/node_modules/.duel-<端口>`（专项用 0），Pages 发布只用 `web/dist`。开局服务器村民编号分别为 1–11、51–61，建筑 1–2、31–32。各客户端把本方村民映射到 1–11，编队使用本机编号，发命令时再换回服务器编号，保持原地图的选择圈和配色。请勿把客户端编号、迷雾和整个实体数组直接当作服务器状态。增加交互时同时验证双方视角及网络包。双人服务和客户端使用 `new LegacyRuntimeState("duel")`，单机默认构造不变。两边都用原建筑经济循环分批领料，工人进入建筑时保留编队。小屋和军械库已通过 210 组镜像建造回归（BUG-152）。[军械库](../web/duel/armoury.ts)和仓库已接入木棒、长矛与投石领取，39 对位置的长矛生产回归通过。订单按本方建筑编号查找，数量含正在做的一件，仓库到货后才扣订单。[训练](../web/duel/training.ts)接入一级健身房、靶场和 PIA 中心。下令时统计当步已派、在途和在场人数，入口再次检查空位（BUG-156）。仅本方收到学员名单。[双方攻防](../web/duel/combat-test.mjs)已接入。攻击命令带服务端有符号目标编号，村民为正、建筑为负，房间核对点按格、当前视野和阵营。练习服在模拟前推进扬尘与命中计时，战斗步轮换先行动的一方。长期采集产量仍有差异。

**第四步已完成下行优化和长局自动验证。** 默认 `npm --prefix web run duel` 只监听本机 5180，`npm --prefix web run duel:lan -- en0` 在指定私有 IPv4 的 5181 端口提供局域网练习。浏览器页面与 WebSocket 必须同源。联机页面继续独立构建。已验证桌面 Chrome 与 iOS 18.6 模拟器 WebKit 同局、后台恢复和中途断线，均在同一台 Mac 上。测试命令、指标和限制见[第四步记录](multiplayer.zh-CN.md)。[联机传输](../web/duel/wire.ts)按席位过滤后同步视野和角色增量。首包与重连使用完整快照，好友房遇到依赖帧不符时重新连接。8 房采集短测每人下行减少 83.1%。约 61 分钟游戏时间的加速长局、16 局密集战斗和 30 次交替重连已通过。持续限速与低速重连已通过。用户将双人对战定位为休闲娱乐。已验证双方开局条件相同、派工和入库正常。保留自然的运输与产量差异，出现明显的单方障碍或额外加成时再处理。实体设备跨 Wi-Fi 和公网尚未验证。

**慢连接。** [好友房](../web/duel/rooms.mjs)在准备和重连时启用 `flow`，浏览器应用视角后发送 `seen`，与派工序号独立。每个连接最多等待 3 份普通更新的回执，满额时继续模拟，收到回执后再从上次发出的视角合并更新。结算直接发。重连时先用 `snapshotBytes` 告知快照大小，仅这次快照按大小延长静默等待，总截止时间不变。运行 `npm --prefix web run test:duel:bandwidth` 验证。

**好友房与断线重连。** [房间管理](../web/duel/rooms.mjs)里空键对应原有的 `/play` 双窗口自动练习。好友房入口为 `duel.html?friends`，通过 `/friends/create` 创建，`/friends/六位数字` 加入。每房独立维护席位、准备状态、模拟和定时器。等待时换人递增 `revision`，清空准备并拒绝旧确认。仅双方准备后创建对局。邀请 URL 进房后替换为好友房入口，避免刷新或重玩误用旧码。运行 `npm --prefix web run test:rooms` 验证，详见[专项](../web/duel/room-test.mjs)。开局首包单独发给每席一个随机凭据，保存在本标签页的历史记录中。重连走 `/friends/resume`，凭据只随首条消息发送。意外断开后原席位保留 60 秒，超时结束整场，主动退出立即结束。自动练习和开局前等待仍沿用旧行为。

[重连](../web/duel/reconnect.ts)处理静默断流、重试和倒计时。重连快照必须用 `view(seat,true)`，包含最后看到的地形及己方室内成员资料。服务器保留已收指令号 `accepted` 和已处理指令号 `ack`，刷新后从两者较大值继续编号，不能自动重发未确认订单。编队与镜头仅保存在本页，见 [BUG-162](bugs.md)。

**本地对战结算。** [房间](../web/duel/world.ts)在单个模拟步结束后同时检查 2、32 号开局营地。任一耐久 ≤ 0 则定格，同时被毁为平局。两座营地仍在且双方均无存活村民时也判平局，室内村民计入存活人数，单方无人仍继续。仓库为 1、31 号，被毁仍会继续模拟并在 20 步后清除占地。末包的 `result.winner` 是 0、1 或 `"draw"`，不能按真假值判断。结算汇总按服务器席位排列，只有[界面](../web/duel/result.ts)把己方放在左边。[本机服务](../web/duel/server.mjs)发完末包即释放席位，正常完赛关闭码 4003，提前断开仍为 4001，不能把正常结算覆盖成断线提示。自动练习重玩按加入顺序分配席位，好友房重玩回到建房与入房界面。完赛后按凭据短暂保留各席位的结算摘要，离线方沿用原掉线截止时间。[回归](../web/duel/result-test.mjs)包括从正常开局打到结算、双方同一步投矛摧毁营地、画面与数据冻结、双窗口重开。

## 触屏操作

- 开始菜单由 `web/src/StartMenu.ts` 处理。从主菜单到开局，`beginGame` 直接执行所选菜单项，停在画面 22，后续由游戏循环加载。新战役遇到旧版已解锁章节列表时选择首章，默认开教程（BUG-098）。战役的“继续”要区分章节进度和局内存档，首次开局也要保存正确的难度和教程设置（BUG-099）。
- 回到主菜单要清理旧局消息（BUG-100）。启动图和开始菜单覆盖期间，浏览器按键不能操纵底下的旧菜单（BUG-101）。
- 正常启动在 `initializeOriginalLoop` 后、首个游戏步前调用 `applyStartupPreferences`。调试启动保留原始入口。语言读 `pt.language`，音乐读 `pt.music`，默认英文静音。主菜单和局内设置统一通过 `toggleOption` 保存音乐。测试刷新偏好时使用真实启动，每条场景自带独立存储（BUG-102 至 104）。
- [StoryHud](../web/src/StoryHud.ts)负责剧情、回话和结算。剧情暂停世界，在最后一页后的游戏步恢复镜头。村民回话先取文字，再确认并恢复地图（BUG-105）。结算根据画面 15 的 `mByte === -1` 和 `vInt === 71` 识别分数页，不能等旧画面的文字刷新（BUG-106）。翻页和重开选项共用 300 毫秒防连点间隔。切换界面用 `refreshHud(false)`，重开地图仍由游戏循环加载。
- `web/src/TouchControls.ts` 识别点按、拖动和框选。`web/src/TouchMap.ts` 按村民编号和地图格下令。`web/src/Hud.ts` 负责面板、放置反馈和确认。
- 选择武器或对人施法时，`barMode` 与放建筑时一样都是 3。只有需要选地块时才创建 `preview`。否则，点屏幕正中的村民可能被当成拖动放置格。调试工具 `S.look` 也要遵守这个条件。
- 仓库武器只用点选。未选人时点武器，底栏提示选人，点成年村民，再点勾发令或叉返回。滑动面板不能发令。单选村民后点仓库和武器直接发令。法术保留选人确认。
- 放置建筑、集结旗和备战旗时，底栏显示一张图和一句提示。勾叉固定在底栏右上角。拖到可见地图的边缘后继续滚屏，不能让下沿藏在底栏后面。[WideScreen](../web/src/WideScreen.ts) 的 `placementBounds` 扣除安全区、112 像素底栏和 26 像素控件高度，供拖动及确认共同使用。预览中心移出可视区域时禁用确认，点勾后 [TouchMap](../web/src/TouchMap.ts) 再校验实际占地。见 BUG-089、090。
- 旗帜预览用 `cSInt === 100` 和 `xOFlag` 区分备战、集结。地图旗与号角角标使用已生效的 `callToArmsActive` / `formUpActive`，点带叉图标取消。号角菜单可用高度小于 202 像素时排成两列，见 BUG-134。[放置专项](../web/tests/scenarios/placement.mjs)可用 `PLACEMENT_SHOTS` 指定截图目录。
- 建造卡片和号角命令会在点击时选取当前列表中的项目，立即调用原有确认逻辑。用 E02a 检查预览是否仍要等待游戏步。军械库的增减直接写当前建筑对应的生产队列，保留 0 到 9 的限制。建筑面板的物品和命令按下标选取，拆除只在玩家确认后执行。
- 名单和建筑面板按当前查看的村民编号确认。返回后不能从 `menuCursor` 补默认人选（BUG-093）。室外村民当场选中，室内村民收到出门命令后由 `TouchControls.afterStep` 等待最多 40 步，回到地图时选中。期间的新选择优先。
- 取消放置时，建筑回建造列表，旗子直接回地图。关闭整个面板用 `closeToMap`，同时清除临时选择。暂停和恢复直接切换游戏状态，不能只切换菜单可见性（BUG-066）。
- [TouchSquads](../web/src/ui/TouchSquads.ts) 用行 4 保留刚框选的成员，包括只框到一人。行 2、3 是两支保存的队伍，标记 909 + id 在框选期间可为 4，不能据此推断原队。建队或确认替换才写入并从另一行去重。召回、定位仍调用 `stepGroupKey(false, row)`，接着点地只给当前队下令（BUG-097）。
- 暂停菜单用 `actionWFlag` 判断自定义存档，战役看 `tByte`。`wFlag` 只表示按键状态（BUG-096）。覆盖、读档和退出由 HUD 先确认，`pauseMenu` 再直接执行。覆盖失败时要恢复两种存档的原标记，保留读档入口（BUG-077）。
- 界面关闭时还要检查 Pixi 人物上的选中标记。调用 `refreshSelection` 刷新当前画面，保留移动插值的起点与计时（BUG-095）。

## 触屏误触与取消

- 触屏框选用 `TouchMap.boxStart` 和 `boxEnd` 预览。调用 `stepAe` 会清空临时行 4，所以只在手指正常松开后调用，接着写范围并执行 `selectWindowUnits`。第二指点 × 或系统打断时丢弃预览，第二指落在地图上则转为双指缩放。不要把取消预览和清除已选队伍混在一起。
- 地图按下和松开都检查位移，轻点容差为 8 个 CSS 像素。捕获丢失、系统取消、窗口失焦和页面隐藏都要结束当前手势，防止临时圈残留、滚动不停或松手补发命令。正常抬起后的捕获释放不能打断剩余的缩放手指。
- [HUD](../web/src/Hud.ts) 按钮滑动达到 10 个 CSS 像素后取消长按和随后可能合成的点击。点地图关闭编队浮层时，要在事件到达地图前拦截。回归见 [cancel.mjs](../web/tests/scenarios/cancel.mjs)。

## 寻路与工作效率

- `TribeRuntime.stepSubsystemP` 先生成原路线，再由 [VillagerRoute](../web/src/sim/tribe/VillagerRoute.ts)按行走动画步数比较局部路线。只处理我方成年村民的普通移动、去工地、取料、返回和木石采集工负重交货。局部改路保留已选仓库、施工位、长途分段和实际走格碰撞检查。局部搜索只用已探索格，长度上限 24 格，最多展开 96 个节点。没有更快的可用路线就沿用原路线。
- 采集工离仓去程保留原走法。缩短单趟有时会让第 1700 步增产、第 3400 步减产，改动后两处都要对照。自动交货在 `stepSubsystemN` 的 `onOther → onA(6)` 分支先选仓。最近仓库一圈都没有空位时才用 `chooseDeliveryStore` 搜索其他已建成的仓库，随后由 `subsystemG` 绑定目标。保留施工场地回退和手动改令。见 BUG-113、114。
- [建筑工路线](../web/src/sim/tribe/VillagerRoute.ts)在局部搜索前先检查去工地和载货回工地的路线，去掉重复回到同一格的闭环。这一步也适用于超过 24 格的路线，保留原来的相邻格连接和目标。跨区双工地场景见 BUG-112。
- [采集周期](../web/src/sim/units/LegacyEntityFollowup.ts)中，探测前模式 21、探测后模式 9 且动作帧为 0 才可能省略重复规划。工作姿势尚未复位时，寻路还负责复位动作。保留 808 的下一步判断。改动后用两张固定种子地图和八组采集工交货数据核对，特别留意 BUG-111 和沙漠关卡的 8 号村民。
- [VillagerTraffic](../web/src/sim/tribe/VillagerTraffic.ts)只处理我方成年村民的普通移动命令。走格前沿直线最多看 7 格，若有迎面通行的村民且能安全让路，就在原路线中插入侧移和回到入口两个路点。沿用实际走格的占位检查，不增设存档字段。改这里时同时跑 BUG-108 和 BUG-109。
- [多人场景](../web/tests/scenarios/traffic.mjs)检查改令、双工地取料和采集工交货。小屋工地有 1 个工位，仓库工地有 2 个。测两个建筑工同时取料用两座小屋，测同一工地协作用仓库。采集时要同时比较首批交货和固定时间内的库存净增量。
- 用 [routes.mjs](../web/tests/scenarios/routes.mjs)分开比较每趟取料、卸料和最终完工时间。地图 11 的 12 个小屋布局都从同一状态独立启动。技能随机升级的时机影响施工时间，比较寻路优先看最后一次卸料。基准和对照见[开发日志](dev-log.md)。

## 战斗 AI

- 触屏命令在 [UiRuntime.stepLegacyA2](../web/src/ui/UiRuntime.ts) 写入。无固定职业的战士撤退时要更新返回点。走完当前格前，`UNIT_WORK_TARGET` 仍存着点选的敌人编号。[TribeRuntime](../web/src/sim/tribe/TribeRuntime.ts) 在 `onPositionProbe` 重新分类前复核其当前可见位置。不要跟随进入迷雾的目标，也不要覆盖后发的命令。
- [附近扫描](../web/src/sim/tribe/LegacySubsystemNearbyMarkerLookup.ts)同优先级且同档的敌人再比距离平方。保留真正等距时的原顺序。自动选敌和手动点选分别测试。
- [VillagerRoute](../web/src/sim/tribe/VillagerRoute.ts) 的 `approachEnemy` 处理我方成年人的近战 0、1 和投掷 5、6。以表 53 和各自的攻击范围判断第一处进攻格。同伴的预期落点只参与本次搜索，不占用 `gridC`。原路线没有冲突时要求更快，有冲突时允许多走不到两次直走的时间。比较时同时看伤亡、首次掉血、实际贴近人数和寻路次数。原始对照见[开发日志](dev-log.md)。
- [战斗场景](../web/tests/scenarios/battle.mjs)默认 7 项。设 `BATTLE_MATRIX=1` 跑 20 组交战和 7 组指令及目标变化测试。可用 `BATTLE_SHOTS` 指定竖屏截图目录。

## 批量派工

- 号角里的名单、临时选择和已保存队伍共用 `.hud-group`。只有号角名单带四枚筛选键，空闲看工作、手持物、搬运和待执行命令，不按队伍排除。原版名单仍按当前 `r` 内负编号选人。详见[名单测试](../web/tests/scenarios/roster.mjs)。模拟横滑请在创建浏览器上下文时指定 `viewport`，中途改高度会影响 Chrome 模拟触摸滚动。
- [WorkOrders](../web/src/ui/WorkOrders.ts)只处理多人触屏派工。资源目标保留玩家点的格子。工地人数上限查表 138 的 `(等级 - 1) × 26 + 工地种类`，含已下令、在途、场内和取料中的建筑工。多人先选空闲者，再比施工技能和距离。派工回执供逻辑验证，名单上不再叠加文字和勾。
- 建筑工进场后可能从临时队伍移除。再次点同一工地时，名单里可能已没有施工者，要查实际占用。见 [BUG-120](bugs.md) 和[触屏派工场景](../web/tests/scenarios/dispatch.mjs)。用 `DISPATCH_SHOTS` 指定已有的截图目录。

## 武器、编队与集结快捷操作

- [GroupEquipment](../web/src/ui/GroupEquipment.ts) 对框选和编队（含一人队）采用相同规则。领取只派空手、未携货、能接令的成年人，卸货只派携货者。换掉已有武器用单选。投石每份用 5 石。
- [orderStorePickup](../web/src/ui/LegacyZAg.ts) 只写目标与命令，空闲村民记下出发格，工人保留工作地点。多人同时领取不预留库存。由 [LegacyEntityResourceCost](../web/src/sim/units/LegacyEntityResourceCost.ts) 到仓时按实扣料，玩家的 44–49 号取货动作遇空仓也结束，避免反复等待。见 BUG-121。
- 只有刚框选后能建队或替换。平时点队伍召回，再点定位，长按 450 毫秒请求解散。空框、双指缩放和取消保留原选。长按号角不再预览集结，普通按钮的长按说明已移除。用 `ROSTER_SHOTS` 输出界面截图。
- [仓库场景](../web/tests/scenarios/equipment.mjs)覆盖双队争抢、单人队复工、携货和空手混编。设置 `BUILDING_SHOTS` 可输出仓库和建造相关截图。

## 游戏状态提示

- [通知](../web/src/Alerts.ts)观察原消息队列。3、4 号死亡事件按我方族长编号识别，5 号完工事件按落点查建筑图。箭头表示可定位。相同消息更新位置和图标，淡出时立即停止接收点按。
- [触屏接任](../web/src/sim/units/UnitRuntime.ts)在 18 号提示直接复用 `enterChiefSelection`，绕过 Q=20 回话。保留原版按键分支。触屏地图屏蔽候选名单的 41 号十字特效。HUD 只追踪候选人编号，确认时由 `appointChief` 复核年龄、生命和名单，调用原任命逻辑。可用 `CHIEF_SHOTS` 指向已有目录，运行[通知专项](../web/tests/scenarios/notices.mjs)输出中英文截图。
- [自定义地图](../web/src/StartMenu.ts)按 7–11 关顺序，读屏用原版 87–91 号标题。缩略图与 [HdArt](../web/src/render/HdArt.ts) 的整包预加载复用图片节点。重制缩略图用 `node web/scripts/map-previews.mjs /path/to/design/menu/processed/maps`，输入原 PNG，自动更新文件大小清单。无需运行会清空整个素材目录的全量导入。藤绳木框由 `node web/scripts/stone-ui.mjs` 生成。
- [小地图](../web/src/MiniMap.ts)的画布和视野框共用居中容器，按框内可滚动区域的高度计算格子。地图 10 在短屏最容易露出两侧底板。设置 `MAP_SHOTS` 为已有目录，运行 `npm --prefix web run scenarios -- maps.mjs` 可输出选图、小地图和帮助截图。
- [设置](../web/src/Settings.ts)和[帮助](../web/src/HelpCard.ts)复用三组头顶信息图标。中英文 4 章各 25 页。修改 `ui.json`、`help.json` 或 `story.json` 后运行 `node web/scripts/export-ui-review.mjs`。九段触屏教程按段名合并导出，允许中英文分页数不同。
- [剧情与回话](../web/src/StoryHud.ts)共用兽皮和木框。剧情点击任意位置翻页，普通回话只有点气泡才关闭，50 步自动消失。底栏打开时回话上移，接任时清除。设置 `SPEECH_SHOTS` 为已有目录，运行 `npm --prefix web run scenarios -- speech.mjs` 输出截图。
- [结算层](../web/src/StoryHud.ts)由 `buildEnd` 构建。胜负及得分页均只有点勾才翻页。`scoreBoard` 读双方短整数数组 19–24 项，点图标只改项目名与按下状态，不重新生成随机尾数。设置 `END_SHOTS` 为已有目录后运行 `npm --prefix web run scenarios -- results.mjs` 输出截图。
- [开始菜单](../web/src/StartMenu.ts)的七个图标由 `options` 定义，关于页复用前四个图标对应的译文，作品说明与 [HelpCard](../web/src/HelpCard.ts) 共用两种语言 `help.json` 中唯一的 `id=about` 页。原字图仍在 `hd/menu/words`，生成预加载清单时跳过该目录。设置 `ENTRY_SHOTS` 为已有目录并运行 `npm --prefix web run scenarios -- entry.mjs` 输出截图。
- [资源栏与旧菜单][ui-audit]已完成第十批。`.hud-bar::before` 与两角树叶共享 `--safe-top`，避免在地图下方再填色。旧横排列表只在没有对应触屏面板时使用左右键。设置 `EDGE_SHOTS` 为已有目录并运行 `npm --prefix web run scenarios -- edges.mjs` 可导出截图，旧入口由测试单独构造。
- [随机操作](../web/tests/scenarios/monkey.mjs)按画面上可见的控件抽取。设置 `MONKEY_TRACE` 为已有目录后运行 `npm --prefix web run scenarios -- monkey.mjs` 可保留每步操作，未设置时遇到基准偏差会输出临时文件位置。复核时先比较首个不同点击，再看库存、建筑和最终数据，见 BUG-094、144。

- 号角已去除人数、空闲快捷选人和未编队战士入口。建筑面板不提示缺人，放置不显示材料缺口。
- [BuildingStatus](../web/src/ui/BuildingStatus.ts) 提供预览种类、总价和建筑图标索引。放置预览用 `mainArrays.r[game.menuCursor]` 取种类，`cSInt` 只校验地基。同一地基可能有多张卡。建造和升级分别查表 138 第 10–12 和 13–15 行，见 BUG-122、123。
- [实际缺料](../web/src/sim/units/LegacyEntityResourceCost.ts) 在 shortOf 写入村民手举的材料种类，并给触屏版 9 号消息传入本趟所缺的库存编号。左上角通知区分木、石、骨，保留原来重复通知的间隔。见[状态场景](../web/tests/scenarios/status.mjs)。
- [建筑入口](../web/src/sim/tribe/BuildingAdmission.ts) 在模拟层确认到门、核对容量后处理。健身房、靶场、PIA 中心满员即离开。圣所按到门顺序等候，改派离队，再次求医重新排队。等候顺序仅保存在当前对局内存中，读档后按再次到门的顺序建立。见[专项测试](../web/tests/scenarios/admission.mjs)和 BUG-132。

## 游戏节奏与平衡

- [L03a 开局对照](../web/tests/scenarios/balance.mjs)使用地图 11 初始库存。默认跑 8 游戏分钟，检查采集、扣料、建成军械库和领到武器。扩展模式共 36 局，每局输出一行 JSON。按 `name` 配对，末尾数字是进图后的随机数偏移。游戏时间从派工开始，500 步为 1 分钟。
- `samples` 中的 `stock` 与累计增减 `income`、`spent` 依次为熟食、生食、木、石、骨。按步统计净变化，同一步的收支会互相抵消。`sites` 记录每座工地的放置与完工步，`waves` 只收集调度时带集结标记的存活敌人，`firstHit` 只计敌方部落实际命中我方村民或建筑。各项时间未达到时为 `null` 或无对应字段。
- `easy`、`hard` 保留来袭，`quiet` 在简单难度下推迟来袭。三组各比较 `fixed` 保留两名建筑工和 `flex` 八座建筑全部完工后允许两人领武器。军械师和厨师要等到配对结束、人在室外再派工，见 BUG-119。原有 `npm --prefix web run pacing` 为补足木石的训练对照，L03 为真实触屏全流程，三者分开记录。

## 性能基准

- [性能场景](../web/tests/scenarios/performance.mjs)默认检查重复工作量、贴图上限和地块更新。测耗时和 JS 堆时用下方单路命令，避免和其他构建或测试争用 CPU。记录单步 P95、动画缓存写入、游戏结果与帧间隔。可用 `PERF_SHOTS` 指定截图目录。真机复测仍单列。
- 地图静态缓存依赖地形、标记、建筑种类和等级、资源种类和外观。若给 [标记解析](../web/src/render/LegacyMapMarkerDispatch.ts)增加新的外观输入，也要更新 [PixiMap](../web/src/render/PixiMap.ts) 的变化检测。

## 本地验证

在仓库根目录运行。函数测试 `npm --prefix web test` 需要支持 `--experimental-strip-types` 的 Node.js 版本。场景测试使用本机 Chrome，完整手测清单见 [test-cases.md](../web/tests/test-cases.md)。

```sh
npm --prefix web run scenarios -- roster.mjs cancel.mjs "pinch:" "real touch:" "holding horn" "box select" "squads:" --jobs 3
npm --prefix web run scenarios -- placement.mjs "placing:" "rally /" --jobs 3
npm --prefix web run scenarios -- admission.mjs status.mjs "help: all" "building panel: the upgrade" --jobs 3
npm --prefix web run scenarios -- equipment.mjs "store:" "rally /" "squads:" --jobs 3
npm --prefix web run scenarios -- dispatch.mjs "squads:" "several villagers:" --jobs 3
BALANCE_REPORT=1 npm --prefix web run scenarios -- balance.mjs --jobs 3
DEFENSE_REPORT=1 npm --prefix web run scenarios -- balance.mjs --jobs 2
BATTLE_TIMING=1 npm --prefix web run scenarios -- battle.mjs --jobs 2
BATTLE_MATRIX=1 npm --prefix web run scenarios -- battle.mjs --jobs 2
PERF_SOAK=1 npm --prefix web run scenarios -- "one hour unattended" --jobs 1
PERF_REPORT=1 npm --prefix web run scenarios -- performance.mjs --jobs 1
ROUTE_REPORT=1 npm --prefix web run scenarios -- routes.mjs traffic.mjs delivery.mjs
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

[ui-audit]: https://github.com/BOMBWCC/Prehistoric_Tribes_Web/blob/312eb02a3a073162a6a73752343bae0951694153/docs/ui-art-audit.zh-CN.md
