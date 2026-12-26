// The game reads the JSON files. Regenerate the bilingual review copy with
// node web/scripts/export-ui-review.mjs after editing them.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

function read(language) {
  const url = new URL(`../public/i18n/${language}/ui.json`, import.meta.url);
  const ui = JSON.parse(readFileSync(url, "utf8"));
  const entries = Object.fromEntries(Object.entries(ui).flatMap(([group, entries]) =>
    Object.entries(entries).map(([name, text]) => [`${group}.${name}`, text])));
  const help = JSON.parse(readFileSync(new URL("help.json", url), "utf8"));
  help.sections.forEach((section, i) => {
    const key = "help." + (i + 1);
    entries[key + ".title"] = section.title;
    section.pages.forEach((page, j) => {
      entries[key + "." + (j + 1) + ".title"] = page.title;
      entries[key + "." + (j + 1) + ".text"] = page.text;
    });
  });
  // Page breaks differ by language. Review each tutorial by its stable story key.
  const story = JSON.parse(readFileSync(new URL("story.json", url), "utf8"));
  for (const key of ["tut-chiefs-hut", "tut-orders", "tut-find-people", "kitchen-built",
    "tut-call-to-arms", "do-better", "tut-send-back", "armoury-built", "shaman-intro"]) {
    entries["tutorial." + key] = story[key].flatMap(step => step.pages ?? []).join(" ");
  }
  return entries;
}

const zh = read("zh-CN"), en = read("en");
assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), "UI translation keys differ");
const lines = [
  "# 界面翻译对照表。修改 web/public/i18n/{zh-CN,en}/ui.json 或同目录 help.json、story.json 后运行 node web/scripts/export-ui-review.mjs 重新导出。",
  "# 键名与花括号中的占位符保持不变。游戏只读取 JSON。",
];
for (const [key, text] of Object.entries(zh)) {
  lines.push(`${key}:`, `  zh-CN: ${JSON.stringify(text)}`, `  en: ${JSON.stringify(en[key])}`);
}
writeFileSync(new URL("../../docs/ui-translation.yml", import.meta.url), lines.join("\n") + "\n");
