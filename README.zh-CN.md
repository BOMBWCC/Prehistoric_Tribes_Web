# 史前部落 · Web 版

[English](README.md) · **中文**

**[在线试玩](https://bombwcc.github.io/Prehistoric_Tribes_Web/)** · [双人好友房](https://bombwcc.github.io/Prehistoric_Tribes_Web/duel.html) · [反馈问题](https://github.com/BOMBWCC/Prehistoric_Tribes_Web/issues)

在手机浏览器里带领一个史前部落，采集资源、建造村落、训练战士。可以玩单人战役、自定义地图，也可以邀请一位朋友对战。支持中文和英文，建议竖屏游玩。

## 第一次玩

- **开局**　主菜单点卷轴地图进入战役，点齿轮地图自定义。播放箭头继续存档，加号新开一局。
- **看地图**　单指拖动，双指缩放。长按地图，等圆圈填满后拖动即可框选村民。
- **派工**　先选村民，再点资源或工地。框选后点右侧的 **＋** 保存编队。更多操作见单机局内的「菜单 → 帮助」。

## 和朋友对战

点主菜单带数字 **2** 的村民石牌，创建房间，分享邀请链接或六位房间码。双方点准备后开局。

房主请保持页面在前台，刷新或关闭会结束对局。客人掉线后可在 **60 秒内**刷新原标签页尝试重连。

[PeerServer Cloud](https://peerjs.com/server/cloud) 协助双方建立 WebRTC 直连。对方可能看到你的网络地址，请只邀请信任的朋友。未配置 TURN 中继，连不上时可以换个网络再试。

## 本地运行

安装 Node.js 20 后，在项目根目录运行以下命令，再打开 [localhost:5173](http://localhost:5173)。

```sh
cd web
npm ci
npm run dev
```

在 `web/` 运行 `npm run build` 生成 `dist/`。安装 Chrome 后可运行 `npm run scenarios` 测试单机，或运行 `npm run test:duel:p2p` 测试双人直连。

[开发与测试](docs/handoff.zh-CN.md) · [联机方案](docs/multiplayer.zh-CN.md) · [里程碑](docs/milestones.md)

---

由 [BOMBWCC](https://github.com/BOMBWCC) 与 Claude 共同制作。2008 年 J2ME 游戏《Prehistoric Tribes》的非官方爱好者重制，仅供学习交流。原作及其美术、音乐和文字版权归原权利人所有。
