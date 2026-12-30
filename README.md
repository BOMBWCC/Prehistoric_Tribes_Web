# Prehistoric Tribes · Web

**English** · [中文](README.zh-CN.md)

**[Play online](https://bombwcc.github.io/Prehistoric_Tribes_Web/)** · [Friend room](https://bombwcc.github.io/Prehistoric_Tribes_Web/duel.html) · [Report a problem](https://github.com/BOMBWCC/Prehistoric_Tribes_Web/issues)

Lead a prehistoric tribe in your browser. Gather resources, build a village and train warriors in the campaign, on a custom map or in a match against a friend. Play in English or Chinese. On phones, portrait mode works best.

## Getting started

- **Start a game.** Tap the scroll map for the campaign or the gear map for a custom game. The play arrow resumes a save. The plus sign starts a new game.
- **Explore.** Drag to pan and pinch to zoom. To select several villagers, hold until the circle fills, then drag around them.
- **Give orders.** Select villagers and tap a resource or building site. Tap **+** on the right to save a group. For more controls, open **Menu → Help** in a single-player game.

## Play with a friend

Tap the villagers marked **2** on the main menu. Create a room and share the invite link or six-digit code. The match starts when both players tap Ready.

Keep the host tab in the foreground. Reloading or closing it ends the match. If the guest disconnects, they can try reloading their original tab within **60 seconds** to rejoin.

[PeerServer Cloud](https://peerjs.com/server/cloud) helps establish a direct WebRTC connection. Your opponent may see your network address, so invite only friends you trust. There is no TURN relay. If you can't connect, try another network.

## Run locally

With Node.js 20 installed, run the following commands and open [localhost:5173](http://localhost:5173).

```sh
cd web
npm ci
npm run dev
```

In `web/`, run `npm run build` to generate `dist/`. With Chrome installed, run `npm run scenarios` for single-player tests or `npm run test:duel:p2p` for a two-browser match.

[Development and testing](docs/handoff.zh-CN.md) · [Multiplayer](docs/multiplayer.zh-CN.md) · [Milestones](docs/milestones.md) (in Chinese)

---

Made by [BOMBWCC](https://github.com/BOMBWCC) and Claude. This unofficial fan remake of the 2008 J2ME game is for learning and sharing. The original game, art, music and text belong to their respective owners.
