// Copies the screenshot reader's engine into public/ocr/, so the browser loads it from this site and
// not from a CDN (Tesseract.js's default is cdn.jsdelivr.net, which would get every visitor's IP and
// run unpinned code next to their screenshot). Runs after `npm install` (postinstall), so dev, CI and
// Vercel builds all have it. ScreenshotFill.tsx points createWorker at these files.
//
// Only what an LSTM worker loads: the worker script, the two core builds (with and without SIMD,
// each with its WASM inlined) and the English model.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const out = fileURLToPath(new URL("../public/ocr/", import.meta.url));
mkdirSync(out, { recursive: true });

const pkg = (name) => dirname(require.resolve(`${name}/package.json`));
const files = [
  [join(pkg("tesseract.js"), "dist/worker.min.js"), "worker.min.js"],
  [join(pkg("tesseract.js-core"), "tesseract-core-simd-lstm.wasm.js"), "tesseract-core-simd-lstm.wasm.js"],
  [join(pkg("tesseract.js-core"), "tesseract-core-lstm.wasm.js"), "tesseract-core-lstm.wasm.js"],
  [join(pkg("@tesseract.js-data/eng"), "4.0.0_best_int/eng.traineddata.gz"), "eng.traineddata.gz"],
];
for (const [from, to] of files) copyFileSync(from, join(out, to));
console.log(`ocr assets: ${files.length} files in public/ocr/`);
