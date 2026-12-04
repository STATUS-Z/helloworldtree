#!/usr/bin/env node
/**
 * Feed Hello World Tree its own repository.
 *
 * Walks langs/, src/, and a few root files; extracts declaration/import-shaped
 * lines with the same naive scanners the language adapters use; writes
 * public/vessel.live.json for the static Pages build.
 *
 * Weight is derived from size (LOC), not invented activity. Zero stays reserved
 * for the skeleton stage.
 */

import { readdir, readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { join, relative, extname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const OUT = join(ROOT, "public", "vessel.live.json");

const LANG_BY_EXT = {
  ".ts": "typescript",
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
};

const DECLARE = [
  /^\s*(?:export\s+)?(?:async\s+)?(?:function|def|func|fn|sub|fun|proc)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:public\s+)?(?:final\s+)?(?:class|struct|interface|trait|module|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/,
  /^\s*(?:pub\s+)?(?:async\s+)?(?:fn|struct|enum|trait|impl|mod)\s+([A-Za-z_][\w]*)/,
  /^\s*(?:public|private|protected)?\s*(?:static\s+)?(?:final\s+)?(?:class|interface|enum)\s+([A-Za-z_][\w]*)/,
  /^\s*(?:function!?\s+|command!\s+)([A-Za-z_][\w]*)/,
];

const IMPORT = /^\s*(?:import|use|require|require_relative|include|#include|from)\s*[("'<]?\s*([\w./:@<>-]+)/;

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "docs",
  "dist",
  ".vite",
  "public",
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
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      out.push(...(await walk(full)));
      continue;
    }
    if (!ent.isFile()) continue;
    const ext = extname(ent.name).toLowerCase();
    if (!(ext in LANG_BY_EXT) && ent.name !== "Vessel.qml" && ent.name !== "Vessel.hs" && ent.name !== "Vessel.cs") {
      continue;
    }
    out.push(full);
  }
  return out;
}

/**
 * @param {string} rel
 * @param {string} source
 * @param {string} text
 */
function extractFile(rel, source, text) {
  /** @type {VesselNode[]} */
  const nodes = [];
  /** @type {VesselEdge[]} */
  const edges = [];

  const lines = text.split(/\r?\n/);
  const loc = lines.length;
  const fileWeight = Math.min(1, Math.max(0.12, loc / 220));
  const fileId = `file:${rel.replace(/\\/g, "/")}`;

  nodes.push({
    id: fileId,
    kind: "file",
    label: basename(rel),
    source,
    weight: Number(fileWeight.toFixed(3)),
  });

  const seen = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let matched = false;
    for (const re of DECLARE) {
      const m = re.exec(line);
      if (!m?.[1]) continue;
      const name = m[1];
      const id = `sym:${rel.replace(/\\/g, "/")}:${name}`;
      if (seen.has(id)) break;
      seen.add(id);
      const kind = /class|struct|interface|trait|enum|type|mod/i.test(line)
        ? "class"
        : /function|def|fn|func|fun|sub|proc|async/i.test(line)
          ? "function"
          : "symbol";
      nodes.push({
        id,
        kind,
        label: name,
        source,
        weight: Number(Math.min(1, 0.2 + fileWeight * 0.5).toFixed(3)),
      });
      edges.push({ from: fileId, to: id, kind: "contains" });
      matched = true;
      break;
    }
    if (matched) continue;

    const imp = IMPORT.exec(line);
    if (imp?.[1]) {
      const name = imp[1].replace(/[;'",]+$/g, "");
      const id = `import:${name.replace(/[./\\:@<>]/g, "_")}`;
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

async function main() {
  const targets = [
    ...(await walk(join(ROOT, "langs"))),
    ...(await walk(join(ROOT, "src"))),
    join(ROOT, "index.html"),
    join(ROOT, "package.json"),
    join(ROOT, "vite.config.ts"),
    join(ROOT, "README.md"),
  ];

  /** @type {VesselNode[]} */
  const nodes = [];
  /** @type {VesselEdge[]} */
  const edges = [];
  /** @type {Set<string>} */
  const nodeIds = new Set();
  /** @type {Set<string>} */
  const langIds = new Set();

  nodes.push({
    id: "core",
    kind: "processor",
    label: "SLEIGH",
    source: "sleigh",
    weight: 1,
  });
  nodeIds.add("core");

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

    const rel = relative(ROOT, full).replace(/\\/g, "/");
    const ext = extname(full).toLowerCase();
    const source = LANG_BY_EXT[ext] ?? "text";
    const text = await readFile(full, "utf8");
    const extracted = extractFile(rel, source, text);

    for (const n of extracted.nodes) {
      if (nodeIds.has(n.id)) continue;
      nodeIds.add(n.id);
      nodes.push(n);
      if (n.kind === "file") files += 1;
      else if (n.kind !== "import") symbols += 1;
    }
    for (const e of extracted.edges) edges.push(e);

    totalLoc += extracted.loc;

    const langId = `lang:${source}`;
    if (!langIds.has(langId) && source !== "markdown" && source !== "json" && source !== "html") {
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

    // Every artifact reduces through SLEIGH — the architectural claim, now on live data.
    edges.push({ from: extracted.fileId, to: "core", kind: "translates" });
  }

  const vessel = {
    meta: {
      stage: "live",
      fed: "STATUS-Z/helloworldtree",
      fedAt: new Date().toISOString(),
      files,
      symbols,
      loc: totalLoc,
    },
    nodes,
    edges,
  };

  await mkdir(join(ROOT, "public"), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(vessel, null, 2)}\n`, "utf8");

  process.stdout.write(
    `fed ${files} files · ${symbols} symbols · ${nodes.length} nodes · ${edges.length} edges → public/vessel.live.json\n`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
