import assert from "node:assert/strict";
import fs from "node:fs";

// The HD splash covers resource loading. Apply preferences before starting the normal
// loop, and leave the original debug boot available to keyboard replays.
const source = fs.readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
assert.doesNotMatch(source, /assets\/l[012]\.png/);
assert.match(source, /attachStartMenu\(/);
const boot = source.slice(source.indexOf("async function boot()"), source.indexOf("function debugEnterMap("));
assert.match(boot, /initializeOriginalLoop\(\)[\s\S]*applyStartupPreferences\(runtime\)[\s\S]*loop\.start\(\)/);
assert.doesNotMatch(source, /answerStartQuestions/);
console.log("start-up: HD splash and preferences before the first tick OK");
