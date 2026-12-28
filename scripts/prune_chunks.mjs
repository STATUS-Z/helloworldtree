#!/usr/bin/env node
/**
 * Prune build output that no browser will ever request.
 *
 * `emptyOutDir` is false because `docs/` also holds `delta.tex`, `DESIGN.md`,
 * and the demo bundle, and a true empty would delete them. The cost is that
 * every build leaves the previous build's hashed chunks behind, and those get
 * committed and served: this repo reached 498 chunks on disk for 57 reachable
 * ones, so 88% of `docs/assets` was dead weight that grew with every release.
 *
 * This computes reachability the same way the parse gate does — walk the entry's
 * static imports, dynamic imports, and plain `assets/...` string references — and
 * deletes everything else. It runs after `vite build`, so the next build cannot
 * inherit the mess.
 *
 * Files that are not `.js` are left alone: they are assets with stable names
 * (`demo-bundle.json`, `preset-index.json`) that the page fetches by path.
 *
 * Exits 0 always — a prune that cannot run is not a build failure, and a wrong
 * prune would be caught by the parse gate immediately afterwards.
 */

import { readFileSync, existsSync, readdirSync, unlinkSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = join(ROOT, "docs");
const ASSETS = join(DOCS, "assets");

/** Every module specifier a chunk references, in any of the three forms Vite emits. */
function importsOf(src) {
  const out = new Set();
  for (const m of src.matchAll(/(?:from|import)\s*["']([^"']+\.js)["']/g)) out.add(m[1]);
  for (const m of src.matchAll(/import\(\s*[`"']([^`"']+\.js)[`"']\s*\)/g)) out.add(m[1]);
  for (const m of src.matchAll(/["'`](?:\.\/)?assets\/([A-Za-z0-9_.-]+\.js)["'`]/g)) {
    out.add(m[1]);
  }
  return out;
}

const html = readFileSync(join(DOCS, "index.html"), "utf8");
const entry = html.match(/src="[^"]*\/assets\/([^"]+\.js)"/)?.[1];
if (!entry) {
  console.error("prune: could not resolve the entry chunk; nothing removed");
  process.exit(0);
}

const reachable = new Set();
const queue = [entry];
while (queue.length) {
  const name = queue.pop();
  if (reachable.has(name)) continue;
  const path = join(ASSETS, name);
  if (!existsSync(path)) continue;
  reachable.add(name);
  for (const spec of importsOf(readFileSync(path, "utf8"))) queue.push(basename(spec));
}

let removed = 0;
let bytes = 0;
for (const f of readdirSync(ASSETS)) {
  if (!f.endsWith(".js")) continue;
  if (reachable.has(f)) continue;
  const p = join(ASSETS, f);
  try {
    bytes += statSync(p).size;
    unlinkSync(p);
    removed++;
  } catch {
    // A file that cannot be removed is left for the next run; failing the build
    // over it would be worse than a little extra churn.
  }
}

console.log(
  `prune: ${reachable.size} reachable, removed ${removed} orphaned chunk(s) ` +
    `(${(bytes / 1024 / 1024).toFixed(1)} MB)`,
);
