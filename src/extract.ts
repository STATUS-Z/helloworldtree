/**
 * Line-scan extraction shared by local feed tooling and the remote browser feeder.
 * Not a parser — declaration/import-shaped lines only.
 */

import type { EdgeKind, NodeKind, Vessel, VesselEdge, VesselNode } from "./vessel";

export const LANG_BY_EXT: Record<string, string> = {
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
  ".htm": "html",
  ".svg": "svg",
  ".css": "css",
};

const DECLARE: RegExp[] = [
  /^\s*(?:export\s+)?(?:async\s+)?(?:function|def|func|fn|sub|fun|proc)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:public\s+)?(?:final\s+)?(?:class|struct|interface|trait|module|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/,
  /^\s*(?:pub\s+)?(?:async\s+)?(?:fn|struct|enum|trait|impl|mod)\s+([A-Za-z_][\w]*)/,
  /^\s*(?:public|private|protected)?\s*(?:static\s+)?(?:final\s+)?(?:class|interface|enum)\s+([A-Za-z_][\w]*)/,
  /^\s*(?:function!?\s+|command!\s+)([A-Za-z_][\w]*)/,
  /^\s{0,3}#{1,3}\s+(.+?)\s*$/,
  /^\s*<g[^>]*\bid=["']([^"']+)["']/,
  /^\s*id=["']([^"']+)["']/,
  /^\s*<(?:h[1-3]|title|script|link)[^>]*>/i,
];

const IMPORT =
  /^\s*(?:import|use|require|require_relative|include|#include|from)\s*[("'<]?\s*([\w./:@<>-]+)/;

export function extOf(path: string): string {
  const base = path.split(/[?#]/)[0] ?? path;
  const i = base.lastIndexOf(".");
  return i >= 0 ? base.slice(i).toLowerCase() : "";
}

export function isFeedablePath(path: string): boolean {
  return extOf(path) in LANG_BY_EXT;
}

export interface ExtractOptions {
  readonly prefix?: string;
  readonly symbolCap?: number;
}

export function extractFile(
  rel: string,
  text: string,
  opts: ExtractOptions = {},
): { nodes: VesselNode[]; edges: VesselEdge[]; loc: number; fileId: string; source: string } {
  const prefix = opts.prefix ?? "";
  const source = LANG_BY_EXT[extOf(rel)] ?? "text";
  const symbolCap = opts.symbolCap ?? (source === "svg" || source === "html" ? 36 : 64);
  const lines = text.split(/\r?\n/);
  const loc = lines.length;
  const fileWeight = Math.min(1, Math.max(0.12, loc / 220));
  const label = rel.split("/").pop() ?? rel;
  const fileId = `${prefix}file:${rel.replace(/\\/g, "/")}`;

  const nodes: VesselNode[] = [
    {
      id: fileId,
      kind: "file",
      label,
      source,
      weight: Number(fileWeight.toFixed(3)),
    },
  ];
  const edges: VesselEdge[] = [];
  const seen = new Set<string>();
  let symbols = 0;

  for (let i = 0; i < lines.length; i++) {
    if (symbols >= symbolCap) break;
    const line = lines[i] ?? "";

    let matched = false;
    for (const re of DECLARE) {
      const m = re.exec(line);
      if (!m?.[1] && !/^</.test(line)) continue;
      let name = (m?.[1] ?? `tag-${i + 1}`).trim();
      if (name.length > 48) name = `${name.slice(0, 45)}…`;
      if (name.length < 2) break;
      const id = `${prefix}sym:${rel.replace(/\\/g, "/")}:${name}`;
      if (seen.has(id)) break;
      seen.add(id);
      const kind: NodeKind = /class|struct|interface|trait|enum|type|mod/i.test(line)
        ? "class"
        : /^#/.test(line) || /^</.test(line)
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
      symbols += 1;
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
        nodes.push({ id, kind: "import", label: name, source, weight: 0.15 });
      }
      edges.push({ from: fileId, to: id, kind: "imports" });
    }
  }

  return { nodes, edges, loc, fileId, source };
}

export interface BuildVesselInput {
  readonly id: string;
  readonly label: string;
  readonly fed: string;
  readonly files: readonly { path: string; text: string }[];
}

export function buildVessel(input: BuildVesselInput): Vessel & {
  meta: {
    stage: "live";
    id: string;
    label: string;
    fed: string;
    files: number;
    symbols: number;
    loc: number;
  };
} {
  const prefix = `${input.id}:`;
  const nodes: VesselNode[] = [
    {
      id: `${prefix}core`,
      kind: "processor",
      label: "SLEIGH",
      source: "sleigh",
      weight: 1,
    },
  ];
  const edges: VesselEdge[] = [];
  const nodeIds = new Set(nodes.map((n) => n.id));
  const langIds = new Set<string>();
  let files = 0;
  let symbols = 0;
  let loc = 0;

  for (const file of input.files) {
    const extracted = extractFile(file.path, file.text, { prefix });
    for (const n of extracted.nodes) {
      if (nodeIds.has(n.id)) continue;
      nodeIds.add(n.id);
      nodes.push(n);
      if (n.kind === "file") files += 1;
      else if (n.kind !== "import") symbols += 1;
    }
    for (const e of extracted.edges) edges.push(e);
    loc += extracted.loc;

    const langId = `${prefix}lang:${extracted.source}`;
    if (
      !langIds.has(langId) &&
      !["markdown", "json", "html", "css", "text"].includes(extracted.source)
    ) {
      langIds.add(langId);
      nodes.push({
        id: langId,
        kind: "module",
        label: extracted.source,
        source: extracted.source,
        weight: 0.55,
      });
      nodeIds.add(langId);
    }
    if (langIds.has(langId)) {
      edges.push({ from: langId, to: extracted.fileId, kind: "contains" as EdgeKind });
    }
    edges.push({
      from: extracted.fileId,
      to: `${prefix}core`,
      kind: "translates",
    });
  }

  return {
    meta: {
      stage: "live",
      id: input.id,
      label: input.label,
      fed: input.fed,
      files,
      symbols,
      loc,
    },
    nodes,
    edges,
  };
}
