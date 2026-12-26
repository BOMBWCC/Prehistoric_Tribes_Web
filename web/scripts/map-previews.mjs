// Encode only the five menu previews from the full-size design PNGs.
// node web/scripts/map-previews.mjs /path/to/design/menu/processed/maps
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeHdFiles } from "./hd-files.mjs";

export function writeMapPreviews(source, output) {
  mkdirSync(output, { recursive: true });
  for (let n = 1; n <= 5; n++) {
    execFileSync("magick", [path.join(source, `map-${n}.png`), "-resize", "390x",
      "-strip", "-quality", "72", "-define", "webp:method=6", path.join(output, `map-${n}.webp`)]);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error("Pass the source folder design/menu/processed/maps");
  writeMapPreviews(process.argv[2], fileURLToPath(new URL("../public/hd/menu/maps/", import.meta.url)));
  writeHdFiles();
}
