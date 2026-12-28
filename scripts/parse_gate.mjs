#!/usr/bin/env node
/**
 * Prove the shipped bundle parses on the browsers this project claims.
 *
 * "Renders on any browser" is a parse-level claim before it is a rendering
 * claim: an engine that cannot parse the file never runs a single line, and the
 * page fails as a blank canvas with no error a visitor would recognise.
 *
 * Two gates, because they fail for different reasons:
 *
 * 1. **Grammar floor.** Every reachable chunk must parse as ES2020. That is the
 *    honest floor: Vite emits `import.meta` and dynamic `import()` for Babylon's
 *    lazy chunks, and both are ES2020 grammar supported since 2018.
 *
 * 2. **Banned constructs.** The things that genuinely break old engines are
 *    *newer* than the floor and optional, so they would not be caught by (1)
 *    until someone retargets the build. They are banned by name: `??=`, `||=`,
 *    `&&=`, class fields, static blocks, and `Object.hasOwn`. A build that
 *    introduces one fails here with the file and line, rather than shipping a
 *    blank page to a 2020 browser.
 *
 * Only *reachable* chunks are checked. `emptyOutDir` is false so old builds
 * accumulate in docs/assets, and a stale chunk from a previous build says
 * nothing about what a visitor downloads — checking them would report failures
 * for files no browser ever requests.
 *
 * acorn is the honest tool here because it is a real parser with a real
 * `ecmaVersion`, not a regex looking for syntax it was told to look for.
 *
 * Exits 0 when every reachable chunk parses and no banned construct appears.
 */

import { readFileSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "acorn";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = join(ROOT, "docs");
const ASSETS = join(DOCS, "assets");

/** The grammar floor. Mirrors `target` in vite.config.ts. */
const ECMA = 2020;

/** Constructs that break the browsers this project claims to support. */
const BANNED = new Map([
  ["??=", "logical assignment (ES2021)"],
  ["||=", "logical assignment (ES2021)"],
  ["&&=", "logical assignment (ES2021)"],
  ["PropertyDefinition", "class field (ES2022)"],
  ["StaticBlock", "static initialization block (ES2022)"],
  ["hasOwn", "Object.hasOwn (ES2022)"],
]);

/** Resolve the entry chunk from index.html rather than guessing its hash. */
function entryFromHtml() {
  const html = readFileSync(join(DOCS, "index.html"), "utf8");
  const m = html.match(/src="[^"]*\/assets\/([^"]+\.js)"/);
  return m ? m[1] : null;
}

/** Every module specifier a chunk imports, static or dynamic. */
function importsOf(src) {
  const out = new Set();
  // Static: `import"./x.js"` / `from"./x.js"`
  for (const m of src.matchAll(/(?:from|import)\s*["']([^"']+\.js)["']/g)) out.add(m[1]);
  // Dynamic: `import("./x.js")` and `import(`./x.js`)`
  for (const m of src.matchAll(/import\(\s*[`"']([^`"']+\.js)[`"']\s*\)/g)) out.add(m[1]);
  // Babylon emits chunk URLs as plain strings rather than import calls, e.g.
  // `"assets/color.vertex-XXXX.js"`. Those are still downloaded by the page, so
  // a gate that ignored them would pass while a real visitor hit a parse error.
  for (const m of src.matchAll(/["'`](?:\.\/)?assets\/([A-Za-z0-9_.-]+\.js)["'`]/g)) {
    out.add(m[1]);
  }
  return out;
}

/** Walk an AST, calling `visit` on every node that has a `type`. */
function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) walk(n, visit);
    return;
  }
  if (typeof node.type === "string") visit(node);
  for (const k in node) {
    if (k !== "type" && k !== "start" && k !== "end") walk(node[k], visit);
  }
}

const entry = entryFromHtml();
if (!entry) {
  console.error("could not resolve the entry chunk from docs/index.html");
  process.exit(1);
}

/** Walk the import graph from the entry. */
const reachable = new Set();
const queue = [entry];
while (queue.length) {
  const name = queue.pop();
  if (reachable.has(name)) continue;
  const path = join(ASSETS, name);
  if (!existsSync(path)) continue;
  reachable.add(name);
  for (const spec of importsOf(readFileSync(path, "utf8"))) {
    queue.push(basename(spec));
  }
}

let failed = 0;
const rows = [];
const bannedHits = [];

for (const f of [...reachable].sort()) {
  const src = readFileSync(join(ASSETS, f), "utf8");
  let ast;
  try {
    ast = parse(src, { ecmaVersion: ECMA, sourceType: "module" });
  } catch (e) {
    failed++;
    rows.push([f, "FAIL", e.message]);
    continue;
  }

  // Scan the parsed tree for constructs that would break older engines even
  // though they are legal at the current floor.
  walk(ast, (n) => {
    let label = null;
    if (n.type === "AssignmentExpression") label = BANNED.get(n.operator) ? n.operator : null;
    else if (BANNED.has(n.type)) label = n.type;
    else if (
      n.type === "MemberExpression" &&
      n.property &&
      n.property.name === "hasOwn" &&
      n.object &&
      n.object.name === "Object"
    ) {
      label = "hasOwn";
    }
    if (label) {
      bannedHits.push(`${f}:${n.start} ${label} — ${BANNED.get(label)}`);
    }
  });

  rows.push([f, "PASS", `${(src.length / 1024).toFixed(0)} kB`]);
}

console.log(`BROWSER PARSE GATE (ES${ECMA} floor, banned constructs)`);
console.log("-".repeat(72));
for (const [f, mark, detail] of rows) {
  console.log(`  ${f.padEnd(36)} ${mark.padEnd(5)} ${detail}`);
}
console.log("-".repeat(72));
console.log(`entry: ${entry}`);
console.log(`${rows.length - failed}/${rows.length} reachable chunks parse as ES${ECMA}`);

if (bannedHits.length) {
  console.log(`\nbanned constructs found (${bannedHits.length}):`);
  for (const h of bannedHits.slice(0, 20)) console.log(`  ${h}`);
  failed += bannedHits.length;
} else {
  console.log("banned constructs: none");
}

process.exit(failed ? 1 : 0);
