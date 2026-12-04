#!/usr/bin/env node
/**
 * Feed Hello World Tree from one or more repositories.
 *
 * Writes public/vessel.<id>.json plus vessel.manifest.json. Weight comes from
 * LOC, not invented activity. Zero weight stays reserved for the skeleton.
 */

import { readdir, readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { join, relative, extname, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HWT_ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const PUBLIC = join(HWT_ROOT, "public");

const LANG_BY_EXT = {
  ".ts": "typescript",
  ".tsx": "typescript",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".sql": "sql",
  ".c": "c",
  ".cpp": "cpp",
  ".cs": "csharp",
  ".java": "java",
  ".pl": "perl",
  ".rb": "ruby",
  ".rs": "rust",
  ".sh": "bash",
  ".hs": "haskell",
  ".lua": "lua",
  ".qml": "qml",
  ".asm": "assembly",
  ".tex": "tex",
  ".go": "go",
  ".vim": "vimscript",
  ".slaspec": "sleigh",
  ".md": "markdown",
  ".json": "json",
  ".html": "html",
  ".svg": "svg",
  ".css": "css",
};

const DECLARE = [
  /^\s*(?:export\s+)?(?:async\s+)?(?:function|def|func|fn|sub|fun|proc)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:public\s+)?(?:final\s+)?(?:class|struct|interface|trait|module|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/,
  /^\s*(?:pub\s+)?(?:async\s+)?(?:fn|struct|enum|trait|impl|mod)\s+([A-Za-z_][\w]*)/,
  /^\s*(?:public|private|protected)?\s*(?:static\s+)?(?:final\s+)?(?:class|interface|enum)\s+([A-Za-z_][\w]*)/,
  /^\s*(?:function!?\s+|command!\s+)([A-Za-z_][\w]*)/,
  /^\s{0,3}#{1,3}\s+(.+?)\s*$/,
  /^\s*<g[^>]*\bid=["']([^"']+)["']/,
  /^\s*id=["']([^"']+)["']/,
];

const IMPORT = /^\s*(?:import|use|require|require_relative|include|#include|from)\s*[("'<]?\s*([\w./:@<>-]+)/;

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "docs",
  "dist",
  ".vite",
  "public",
  "__pycache__",
  "frames",
  ".cursor",
]);

/** @typedef {{ id: string, kind: string, label: string, source: string, weight?: number }} VesselNode */
/** @typedef {{ from: string, to: string, kind: string }} VesselEdge */

/**
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function walk(dir) {
  /** @type {string[]} */
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (SKIP_DIRS.has(ent.name)) continue;
    if (ent.name.startsWith(".") && ent.name !== ".github") continue;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      out.push(...(await walk(full)));
      continue;
    }
    if (!ent.isFile()) continue;
    const ext = extname(ent.name).toLowerCase();
    if (!(ext in LANG_BY_EXT)) continue;
    // Skip huge binary-adjacent assets by extension already; skip big SVGs later by size.
    out.push(full);
  }
  return out;
}

/**
 * @param {string} rel
 * @param {string} source
 * @param {string} text
 * @param {string} prefix
 */
function extractFile(rel, source, text, prefix) {
  /** @type {VesselNode[]} */
  const nodes = [];
  /** @type {VesselEdge[]} */
  const edges = [];

  const lines = text.split(/\r?\n/);
  const loc = lines.length;
  const fileWeight = Math.min(1, Math.max(0.12, loc / 220));
  const fileId = `${prefix}file:${rel.replace(/\\/g, "/")}`;

  nodes.push({
    id: fileId,
    kind: "file",
    label: basename(rel),
    source,
    weight: Number(fileWeight.toFixed(3)),
  });

  const seen = new Set();
  let symbolCount = 0;
  const symbolCap = source === "svg" ? 40 : 80;

  for (let i = 0; i < lines.length; i++) {
    if (symbolCount >= symbolCap) break;
    const line = lines[i];
    let matched = false;
    for (const re of DECLARE) {
      const m = re.exec(line);
      if (!m?.[1]) continue;
      let name = m[1].trim();
      if (name.length > 48) name = `${name.slice(0, 45)}…`;
      if (!name || name.length < 2) break;
      const id = `${prefix}sym:${rel.replace(/\\/g, "/")}:${name}`;
      if (seen.has(id)) break;
      seen.add(id);
      const kind = /class|struct|interface|trait|enum|type|mod/i.test(line)
        ? "class"
        : /^#/.test(line)
          ? "symbol"
          : /function|def|fn|func|fun|sub|proc|async/i.test(line)
            ? "function"
            : "symbol";
      nodes.push({
        id,
        kind,
        label: name.replace(/^#+\s*/, "").slice(0, 40),
        source,
        weight: Number(Math.min(1, 0.2 + fileWeight * 0.5).toFixed(3)),
      });
      edges.push({ from: fileId, to: id, kind: "contains" });
      symbolCount += 1;
      matched = true;
      break;
    }
    if (matched) continue;

    const imp = IMPORT.exec(line);
    if (imp?.[1]) {
      const name = imp[1].replace(/[;'",]+$/g, "");
      const id = `${prefix}import:${name.replace(/[./\\:@<>]/g, "_")}`;
      if (!seen.has(id)) {
        seen.add(id);
        nodes.push({
          id,
          kind: "import",
          label: name,
          source,
          weight: 0.15,
        });
      }
      edges.push({ from: fileId, to: id, kind: "imports" });
    }
  }

  return { nodes, edges, loc, fileId };
}

/**
 * @param {{ id: string, fed: string, root: string, roots?: string[], label: string }} feed
 */
async function feedOne(feed) {
  const roots = (feed.roots ?? [feed.root]).map((r) => resolve(r));
  /** @type {string[]} */
  const targets = [];
  for (const root of roots) {
    targets.push(...(await walk(root)));
  }

  /** @type {VesselNode[]} */
  const nodes = [];
  /** @type {VesselEdge[]} */
  const edges = [];
  /** @type {Set<string>} */
  const nodeIds = new Set();
  /** @type {Set<string>} */
  const langIds = new Set();
  const prefix = `${feed.id}:`;

  nodes.push({
    id: `${prefix}core`,
    kind: "processor",
    label: "SLEIGH",
    source: "sleigh",
    weight: 1,
  });
  nodeIds.add(`${prefix}core`);

  let files = 0;
  let symbols = 0;
  let totalLoc = 0;

  for (const full of targets) {
    let st;
    try {
      st = await stat(full);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;
    if (st.size > 1_500_000) continue;

    // Prefer the longest matching root for relative paths.
    let root = roots[0];
    for (const r of roots) {
      if (full.startsWith(r) && r.length >= root.length) root = r;
    }
    const rel = relative(root, full).replace(/\\/g, "/");
    const ext = extname(full).toLowerCase();
    const source = LANG_BY_EXT[ext] ?? "text";
    let text;
    try {
      text = await readFile(full, "utf8");
    } catch {
      continue;
    }
    const extracted = extractFile(rel, source, text, prefix);

    for (const n of extracted.nodes) {
      if (nodeIds.has(n.id)) continue;
      nodeIds.add(n.id);
      nodes.push(n);
      if (n.kind === "file") files += 1;
      else if (n.kind !== "import") symbols += 1;
    }
    for (const e of extracted.edges) edges.push(e);
    totalLoc += extracted.loc;

    const langId = `${prefix}lang:${source}`;
    if (
      !langIds.has(langId) &&
      source !== "markdown" &&
      source !== "json" &&
      source !== "html" &&
      source !== "css"
    ) {
      langIds.add(langId);
      nodes.push({
        id: langId,
        kind: "module",
        label: source,
        source,
        weight: 0.55,
      });
      nodeIds.add(langId);
    }
    if (langIds.has(langId)) {
      edges.push({ from: langId, to: extracted.fileId, kind: "contains" });
    }
    edges.push({ from: extracted.fileId, to: `${prefix}core`, kind: "translates" });
  }

  const vessel = {
    meta: {
      stage: "live",
      id: feed.id,
      label: feed.label,
      fed: feed.fed,
      fedAt: new Date().toISOString(),
      files,
      symbols,
      loc: totalLoc,
    },
    nodes,
    edges,
  };

  const outPath = join(PUBLIC, `vessel.${feed.id}.json`);
  await writeFile(outPath, `${JSON.stringify(vessel, null, 2)}\n`, "utf8");
  process.stdout.write(
    `[${feed.id}] ${files} files · ${symbols} symbols · ${nodes.length} nodes · ${edges.length} edges → vessel.${feed.id}.json\n`,
  );
  return vessel.meta;
}

async function main() {
  await mkdir(PUBLIC, { recursive: true });

  const feeds = [
    {
      id: "helloworldtree",
      label: "Hello World Tree",
      fed: "STATUS-Z/helloworldtree",
      root: HWT_ROOT,
      roots: [join(HWT_ROOT, "langs"), join(HWT_ROOT, "src"), HWT_ROOT],
    },
    {
      id: "archetypal",
      label: "ARCHETYPAL",
      fed: "STATUS-Z/archetypal",
      root: resolve(HWT_ROOT, "..", "archetypal"),
    },
    {
      id: "status-z",
      label: "STATUS-Z",
      fed: "STATUS-Z/STATUS-Z",
      root: resolve(HWT_ROOT, "..", "profile"),
    },
  ];

  /** @type {object[]} */
  const manifestFeeds = [];
  for (const feed of feeds) {
    try {
      const meta = await feedOne(feed);
      manifestFeeds.push({
        id: feed.id,
        label: feed.label,
        fed: feed.fed,
        file: `vessel.${feed.id}.json`,
        files: meta.files,
        symbols: meta.symbols,
        loc: meta.loc,
      });
    } catch (err) {
      process.stderr.write(`[${feed.id}] feed failed: ${err}\n`);
    }
  }

  // Back-compat alias used by the first Pages build.
  try {
    const hwt = await readFile(join(PUBLIC, "vessel.helloworldtree.json"), "utf8");
    await writeFile(join(PUBLIC, "vessel.live.json"), hwt, "utf8");
  } catch {
    /* optional */
  }

  const manifest = {
    version: 1,
    cycle: ["helloworldtree", "archetypal", "status-z"],
    holdMs: 5200,
    morphMs: 3200,
    feeds: manifestFeeds,
  };
  await writeFile(join(PUBLIC, "vessel.manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  process.stdout.write(`manifest · ${manifestFeeds.length} feeds → vessel.manifest.json\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
