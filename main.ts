// astral-age-sprint-20261209 — make.fun entry:
// "Astral Age Sprint: One Minute of Star Magic"
// Copies the sheet of 8 stills (keyframes.jpg, made from video.mp4 with the
// exact ffmpeg commands in RULES.txt) to /output/entry.png and prints its path.
// Node 22+ stdlib only. No network, no randomness, no secrets.
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SHEET_FILENAME = "keyframes.jpg";
const ENTRY_FILENAME = "entry.png";
const MAX_SHEET_BYTES = 1048576;

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
const sheet = join(dirname(fileURLToPath(import.meta.url)), SHEET_FILENAME);
// The gate refuses /output/entry.png over 1,048,576 bytes; the sheet of an
// ordinary video is far under it, but fail loudly instead of handing in
// a sheet the gate would reject.
if (statSync(sheet).size > MAX_SHEET_BYTES) {
  throw new Error(`${SHEET_FILENAME} is ${statSync(sheet).size} bytes, over the 1 MiB gate cap`);
}
if (statSync(sheet).size === 0) {
  throw new Error(`${SHEET_FILENAME} is empty (0 bytes)`);
}
const out = join(outDir, ENTRY_FILENAME);
if (!out.endsWith(".png")) {
  throw new Error(`output file must end with .png, got ${out}`);
}
copyFileSync(sheet, out);
console.log(out);
