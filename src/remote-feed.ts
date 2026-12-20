/**
 * Remote artifact intake for Hello World Tree.
 *
 * Detects GitHub / GitLab repositories, ordinary URLs, and local File objects.
 * For forge URLs the caller chooses: parse the repository tree, or consume the
 * webpage HTML only. Nothing is written back into this repository.
 */

import { buildVessel, isFeedablePath, LANG_BY_EXT, extOf } from "./extract";
import { DEFAULT_JOB_CAP, withJobSlices, type JobCap } from "./hos-schedule";
import type { Vessel } from "./vessel";

export type TargetKind = "github" | "gitlab" | "url" | "file" | "unknown";

export interface DetectedTarget {
  readonly kind: TargetKind;
  readonly raw: string;
  readonly owner?: string;
  readonly repo?: string;
  readonly ref?: string;
  readonly path?: string;
  readonly host?: string;
  readonly projectPath?: string;
  /** True when both a repo tree and a webpage are plausible. */
  readonly forgeChoice: boolean;
}

export type FeedMode = "repository" | "webpage" | "file" | "growth";

export interface FeedProgress {
  readonly phase: string;
  readonly done?: number;
  readonly total?: number;
}

export interface RemoteVessel extends Vessel {
  readonly meta: {
    readonly stage: "live";
    readonly id: string;
    readonly label: string;
    readonly fed: string;
    readonly files: number;
    readonly symbols: number;
    readonly loc: number;
    readonly mode: FeedMode;
  };
}

export const PRESET_REMOTES = [
  {
    id: "helloworldtree",
    label: "Hello World Tree",
    url: "https://github.com/STATUS-Z/helloworldtree",
  },
  {
    id: "omarchy-fit",
    label: "omarchy-fit",
    url: "https://github.com/STATUS-Z/omarchy-fit-delta",
  },
  {
    id: "darkfiniyn",
    label: "darkfiniyn",
    url: "https://github.com/STATUS-Z/darkfiniyn",
  },
  {
    id: "rea",
    label: "REA",
    url: "https://github.com/morluto/rea",
  },
] as const;

const GH_TREE = /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/#?]+)(?:\/(?:tree|blob)\/([^/#?]+))?(?:\/(.*))?/i;
const GH_SSH = /^git@github\.com:([^/]+)\/([^/.]+)(?:\.git)?$/i;
const GL_TREE =
  /^https?:\/\/(?:www\.)?gitlab\.com\/([^/]+(?:\/[^/]+)*)\/-\/(?:tree|blob)\/([^/#?]+)(?:\/(.*))?/i;
const GL_PROJ = /^https?:\/\/(?:www\.)?gitlab\.com\/([^/]+(?:\/[^/]+)*)\/?$/i;

export function detectTarget(input: string): DetectedTarget {
  const raw = input.trim();
  if (!raw) return { kind: "unknown", raw, forgeChoice: false };

  let m = GH_TREE.exec(raw) ?? GH_SSH.exec(raw);
  if (m) {
    const owner = m[1] ?? "";
    const repo = (m[2] ?? "").replace(/\.git$/i, "");
    return {
      kind: "github",
      raw,
      owner,
      repo,
      ref: m[3] || "HEAD",
      path: m[4] || undefined,
      forgeChoice: true,
    };
  }

  m = GL_TREE.exec(raw);
  if (m) {
    return {
      kind: "gitlab",
      raw,
      host: "gitlab.com",
      projectPath: m[1],
      ref: m[2] || "HEAD",
      path: m[3] || undefined,
      forgeChoice: true,
    };
  }

  m = GL_PROJ.exec(raw);
  if (m) {
    return {
      kind: "gitlab",
      raw,
      host: "gitlab.com",
      projectPath: m[1],
      ref: "HEAD",
      forgeChoice: true,
    };
  }

  if (/^https?:\/\//i.test(raw)) {
    return { kind: "url", raw, forgeChoice: false };
  }

  return { kind: "unknown", raw, forgeChoice: false };
}

async function githubJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} · ${url}`);
  return (await res.json()) as T;
}

async function resolveGithubRef(owner: string, repo: string, ref: string): Promise<string> {
  if (ref && ref !== "HEAD") return ref;
  const repoInfo = await githubJson<{ default_branch: string }>(
    `https://api.github.com/repos/${owner}/${repo}`,
  );
  return repoInfo.default_branch || "main";
}

interface GhTreeItem {
  readonly path: string;
  readonly type: string;
  readonly size?: number;
  readonly url?: string;
}

async function listGithubFiles(
  owner: string,
  repo: string,
  branch: string,
  pathPrefix: string | undefined,
  cap: JobCap,
): Promise<GhTreeItem[]> {
  const tree = await githubJson<{ truncated: boolean; tree: GhTreeItem[] }>(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
  );
  const prefix = pathPrefix ? pathPrefix.replace(/^\/+|\/+$/g, "") : "";
  const files = tree.tree.filter((item) => {
    if (item.type !== "blob") return false;
    if (!isFeedablePath(item.path)) return false;
    if (prefix && !item.path.startsWith(prefix)) return false;
    if ((item.size ?? 0) > cap.maxBytes) return false;
    // Skip vendor noise.
    if (/(^|\/)(node_modules|dist|docs\/assets|vendor|\.git)(\/|$)/i.test(item.path)) return false;
    return true;
  });

  // Prefer source-shaped paths, then shorter paths (likely roots).
  files.sort((a, b) => {
    const score = (p: string): number => {
      let s = 0;
      if (/(^|\/)(src|langs|lib|core|app)\//i.test(p)) s -= 10;
      if (/\.(ts|py|rs|go|c|cpp)$/i.test(p)) s -= 3;
      return s + p.split("/").length;
    };
    return score(a.path) - score(b.path);
  });

  return files.slice(0, cap.maxFiles);
}

async function fetchGithubRaw(
  owner: string,
  repo: string,
  branch: string,
  path: string,
  cap: JobCap,
): Promise<string | null> {
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength > cap.maxBytes) return null;
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

async function feedGithubRepo(
  target: DetectedTarget,
  cap: JobCap,
  onProgress?: (p: FeedProgress) => void,
): Promise<RemoteVessel> {
  const owner = target.owner!;
  const repo = target.repo!;
  const ref = target.ref ?? "HEAD";
  onProgress?.({ phase: `listing ${owner}/${repo}` });
  const branch = await resolveGithubRef(owner, repo, ref);
  const listed = await listGithubFiles(owner, repo, branch, target.path, cap);
  onProgress?.({ phase: `fetching ${listed.length} files`, done: 0, total: listed.length });

  const files: { path: string; text: string }[] = [];
  let done = 0;
  await withJobSlices(listed, cap, async (item) => {
    const text = await fetchGithubRaw(owner, repo, branch, item.path, cap);
    done += 1;
    onProgress?.({ phase: `fetching ${owner}/${repo}`, done, total: listed.length });
    if (text != null) files.push({ path: item.path, text });
  });

  const vessel = buildVessel({
    id: repo.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
    label: repo,
    fed: `github.com/${owner}/${repo}`,
    files,
  });
  return { ...vessel, meta: { ...vessel.meta, mode: "repository" } };
}

async function feedGitlabRepo(
  target: DetectedTarget,
  cap: JobCap,
  onProgress?: (p: FeedProgress) => void,
): Promise<RemoteVessel> {
  const project = encodeURIComponent(target.projectPath ?? "");
  const ref = encodeURIComponent(target.ref ?? "HEAD");
  onProgress?.({ phase: `listing gitlab ${target.projectPath}` });
  const treeRes = await fetch(
    `https://gitlab.com/api/v4/projects/${project}/repository/tree?ref=${ref}&recursive=true&per_page=100`,
  );
  if (!treeRes.ok) throw new Error(`GitLab tree ${treeRes.status}`);
  const tree = (await treeRes.json()) as Array<{ path: string; type: string }>;
  const listed = tree
    .filter((t) => t.type === "blob" && isFeedablePath(t.path))
    .filter((t) => !/(^|\/)(node_modules|dist|vendor)(\/|$)/i.test(t.path))
    .slice(0, cap.maxFiles);

  const files: { path: string; text: string }[] = [];
  let done = 0;
  await withJobSlices(listed, cap, async (item) => {
    const filePath = encodeURIComponent(item.path);
    const res = await fetch(
      `https://gitlab.com/api/v4/projects/${project}/repository/files/${filePath}/raw?ref=${ref}`,
    );
    done += 1;
    onProgress?.({ phase: `fetching gitlab`, done, total: listed.length });
    if (!res.ok) return;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > cap.maxBytes) return;
    files.push({
      path: item.path,
      text: new TextDecoder("utf-8", { fatal: false }).decode(buf),
    });
  });

  const id = (target.projectPath ?? "gitlab").split("/").pop() ?? "gitlab";
  const vessel = buildVessel({
    id: id.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
    label: id,
    fed: `gitlab.com/${target.projectPath}`,
    files,
  });
  return { ...vessel, meta: { ...vessel.meta, mode: "repository" } };
}

async function feedWebpage(
  url: string,
  cap: JobCap,
  onProgress?: (p: FeedProgress) => void,
): Promise<RemoteVessel> {
  onProgress?.({ phase: `fetching page` });
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`page ${res.status}`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > cap.maxBytes * 4) throw new Error("page too large");
  const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return "page";
    }
  })();
  const path = `${host}/index.html`;
  const vessel = buildVessel({
    id: host.replace(/[^a-z0-9_-]+/gi, "-").toLowerCase(),
    label: host,
    fed: url,
    files: [{ path, text }],
  });
  return { ...vessel, meta: { ...vessel.meta, mode: "webpage" } };
}

export async function feedFile(
  file: File,
  cap: JobCap = DEFAULT_JOB_CAP,
  onProgress?: (p: FeedProgress) => void,
): Promise<RemoteVessel> {
  onProgress?.({ phase: `reading ${file.name}` });
  if (file.size > cap.maxBytes * 4) throw new Error("file too large");
  const text = await file.text();
  const path = file.name;
  if (!isFeedablePath(path) && !text) throw new Error("unsupported file");
  const vessel = buildVessel({
    id: file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || "file",
    label: file.name,
    fed: `file:${file.name}`,
    files: [{ path, text }],
  });
  return { ...vessel, meta: { ...vessel.meta, mode: "file" } };
}

export async function feedRemote(
  target: DetectedTarget,
  mode: FeedMode,
  cap: JobCap = DEFAULT_JOB_CAP,
  onProgress?: (p: FeedProgress) => void,
): Promise<RemoteVessel> {
  if (mode === "webpage" || (target.kind === "url" && mode !== "repository")) {
    return feedWebpage(target.raw, cap, onProgress);
  }
  if (target.kind === "github") return feedGithubRepo(target, cap, onProgress);
  if (target.kind === "gitlab") return feedGitlabRepo(target, cap, onProgress);
  if (target.kind === "url") {
    // Single-file raw URL.
    onProgress?.({ phase: "fetching url" });
    const res = await fetch(target.raw, { mode: "cors" });
    if (!res.ok) throw new Error(`url ${res.status}`);
    const buf = await res.arrayBuffer();
    if (buf.byteLength > cap.maxBytes) throw new Error("blob too large");
    const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    let path = "artifact.txt";
    try {
      path = decodeURIComponent(new URL(target.raw).pathname.split("/").pop() ?? path);
    } catch {
      /* keep default */
    }
    if (!(extOf(path) in LANG_BY_EXT)) path = `${path}.txt`;
    const vessel = buildVessel({
      id: "url-artifact",
      label: path,
      fed: target.raw,
      files: [{ path, text }],
    });
    return { ...vessel, meta: { ...vessel.meta, mode: "webpage" } };
  }
  throw new Error("cannot feed this target");
}
