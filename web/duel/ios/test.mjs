// Run only against a disposable, already booted iOS simulator. See docs/multiplayer.zh-CN.md.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir,readFile,writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { serve } from "../server.mjs";

const id=process.env.DUEL_SIMULATOR;
assert.match(id??"",/^[a-f0-9-]{36}$/i,"Set DUEL_SIMULATOR to the UUID of a booted test device");
const run=(...args)=>execFileSync("xcrun",args,{encoding:"utf8"}).trim();
const sim=(cmd,...args)=>run("simctl",cmd,id,...args);
const bundle="dev.local.tribes.DuelProbe";
const drop=process.env.DUEL_DROP==="1";
const dir=resolve("node_modules/.duel-ios/Probe.app");
await mkdir(dir,{recursive:true});
await writeFile(dir+"/Info.plist",`<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${bundle}</string>
<key>CFBundleExecutable</key><string>Probe</string>
<key>CFBundleName</key><string>Probe</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>UILaunchScreen</key><dict/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>NSLocalNetworkUsageDescription</key><string>Connect to the local game test server.</string>
</dict></plist>`);
const sdk=run("--sdk","iphonesimulator","--show-sdk-path");
const arch=process.arch==="arm64" ? "arm64" : "x86_64";
run("--sdk","iphonesimulator","swiftc","-parse-as-library","-sdk",sdk,"-target",arch+"-apple-ios17.0-simulator","duel/ios/Probe.swift","-o",dir+"/Probe");
sim("install",dir);
const server=await serve({port:0,lan:process.env.DUEL_LAN,localOnly:true});
let chrome;
try {
  chrome=await chromium.launch({channel:"chrome"});
  const page=await chrome.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2});
  let frame=-1,ack=0;
  page.on("websocket",ws=>ws.on("framereceived",({payload})=>{
    const p=JSON.parse(payload);
    if (p.frame!==undefined) { frame=p.frame; ack=p.ack; }
  }));
  await page.goto(server.url+"?friends");
  await page.tap("#host");
  await page.waitForSelector("#room-number img");
  const url=await page.inputValue("#invite-url");
  assert.equal(new URL(url).origin,new URL(server.url).origin);
  console.log("PASS Chrome hosted on",process.env.DUEL_LAN ?? "loopback");
  run("simctl","launch","--terminate-running-process",id,bundle,url+"&lang=en",...(drop ? ["--drop"] : []));
  const log=sim("get_app_container",bundle,"data")+"/Documents/probe.txt";
  async function wait(pattern,ms=25000) {
    let status="";
    for (const end=Date.now()+ms;Date.now()<end;) {
      status=await readFile(log,"utf8").catch(()=>"");
      if (status.includes("error ")) throw Error(status);
      if (pattern.test(status)) return status;
      await sleep(200);
    }
    throw Error("iOS timeout "+pattern+" "+status);
  }
  await page.waitForSelector("#ready:enabled",{timeout:30000});
  await page.tap("#ready");
  await page.waitForSelector("#focus");
  await wait(/playing/);
  const initial=await wait(/ack 1 /);
  assert.match(initial,/seat 1/);
  await page.touchscreen.tap(195+3*33,422);
  if (process.env.DUEL_SHOTS) sim("io","screenshot",process.env.DUEL_SHOTS+"/ios-match.png");
  console.log("PASS iOS joined via invite, both ready and playing");
  sim("launch","com.apple.Preferences");
  await wait(/hidden/);
  const before=frame;
  await sleep(8500);
  assert.ok(frame>before+30 && ack===1);
  sim("launch",bundle);
  const logAfter=await wait(/ack 2 /);
  assert.match(logAfter,/hidden[\s\S]*visible/);
  if (drop) assert.match(logAfter,/resume /);
  await sleep(900);
  assert.ok(await page.isHidden("#friends-entry"));
  console.log("PASS background, foreground and second order",frame-before,"host frames",logAfter.trim().replaceAll("\n",", "));
  if (process.env.DUEL_SHOTS) sim("io","screenshot",process.env.DUEL_SHOTS+"/ios-awake.png");
  await page.tap("#room-exit");
  await page.tap("#leave-match");
  await page.waitForSelector("#host");
} finally {
  await chrome?.close();
  await server.close();
}
