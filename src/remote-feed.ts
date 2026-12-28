/**
 * Remote artifact intake for Hello World Tree.
 *
 * Detects GitHub / GitLab repositories, ordinary URLs, and local File objects.
 * For forge URLs the caller chooses: parse the repository tree, or consume the
 * webpage HTML only. Nothing is written back into this repository.
 */

import { buildVessel, isFeedablePath, LANG_BY_EXT, extOf } from "./extract";
import { DEFAULT_JOB_CAP, withJobSlices, type JobCap } from "./hos-schedule";
import { inflateTarGz } from "./tarball";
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
    url: "https://github.com/STATUS-Z/omarchy-fit",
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
  {
    id: "linux",
    label: "Linux",
    url: "https://github.com/torvalds/linux",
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

/** One repository's baked path list, as `bake_presets.py` writes it. */
interface PresetIndexEntry {
  readonly branch: string;
  readonly files: string[];
  readonly total: number;
}

let presetIndex: Record<string, PresetIndexEntry> | null = null;
let presetIndexPromise: Promise<Record<string, PresetIndexEntry>> | null = null;

/**
 * Load the baked preset index, once per page.
 *
 * The index is a list of paths, not content: every byte still comes from the
 * network at view time, so a stale index costs a failed fetch and falls back to
 * the API rather than showing an old tree as if it were current.
 *
 * A missing index is not an error — a repository outside the preset set has no
 * entry, and the caller falls through to the API.
 */
async function loadPresetIndex(): Promise<Record<string, PresetIndexEntry>> {
  if (presetIndex) return presetIndex;
  if (presetIndexPromise) return presetIndexPromise;
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const url = `${base.replace(/\/$/, "")}/assets/preset-index.json`;
  presetIndexPromise = fetch(url)
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, PresetIndexEntry>>) : {}))
    .catch(() => ({}))
    .then((v) => {
      presetIndex = v;
      return v;
    });
  return presetIndexPromise;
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

  // Three ways to read a tree, tried in the order that actually works from a
  // browser. The reasons matter, because they are not interchangeable:
  //
  // 1. **Baked index** (`preset-index.json`) — a path list generated at build
  //    time from the local checkout. `raw.githubusercontent.com` serves those
  //    paths with `access-control-allow-origin: *` and no rate limit, so this is
  //    the only route that cannot fail for reasons outside the page's control.
  // 2. **REST API** — for repositories with no baked index. 60 requests an hour
  //    per IP, shared with everyone else behind that address.
  // 3. **codeload tarball** — kept as a last resort, though it sends
  //    `access-control-allow-origin: https://render.githubusercontent.com` and
  //    so is expected to fail from a page. It is tried rather than assumed
  //    because the header could change and a successful read is strictly better
  //    than a refusal.
  const key = `${owner}/${repo}`;
  const baked = await loadPresetIndex();
  const entry = baked[key];

  let files: { path: string; text: string }[] = [];

  if (entry) {
    const branch = ref !== "HEAD" ? ref : entry.branch;
    const listed = entry.files
      .filter((p) => !target.path || p.startsWith(target.path.replace(/^\/+|\/+$/g, "")))
      .slice(0, cap.maxFiles);
    onProgress?.({
      phase: `baked index · ${listed.length} files`,
      done: 0,
      total: listed.length,
    });
    let done = 0;
    await withJobSlices(listed, cap, async (p) => {
      const text = await fetchGithubRaw(owner, repo, branch, p, cap);
      done += 1;
      onProgress?.({ phase: `fetching ${owner}/${repo}`, done, total: listed.length });
      if (text != null) files.push({ path: p, text });
    });
    if (files.length > 0) {
      const vessel = buildVessel({
        id: repo.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
        label: repo,
        fed: `github.com/${owner}/${repo}`,
        files,
      });
      return { ...vessel, meta: { ...vessel.meta, mode: "repository" } };
    }
    // A baked index whose files all failed to fetch is worse than no index: it
    // means the branch moved or the paths went stale, so fall through to the API
    // rather than reporting an empty vessel.
    console.warn(`[feed] baked index for ${key} yielded nothing; falling back`);
  }

  try {
    const branch = await resolveGithubRef(owner, repo, ref);
    const listed = await listGithubFiles(owner, repo, branch, target.path, cap);
    onProgress?.({ phase: `fetching ${listed.length} files`, done: 0, total: listed.length });
    let done = 0;
    await withJobSlices(listed, cap, async (item) => {
      const text = await fetchGithubRaw(owner, repo, branch, item.path, cap);
      done += 1;
      onProgress?.({ phase: `fetching ${owner}/${repo}`, done, total: listed.length });
      if (text != null) files.push({ path: item.path, text });
    });
  } catch (err) {
    console.warn(`[feed] ${owner}/${repo} tree listing failed, trying tarball`, err);
    onProgress?.({ phase: `api limited · tarball ${owner}/${repo}` });
    files = await fetchGithubTarball(owner, repo, ref, target.path, cap, onProgress);
  }

  const vessel = buildVessel({
    id: repo.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
    label: repo,
    fed: `github.com/${owner}/${repo}`,
    files,
  });
  return { ...vessel, meta: { ...vessel.meta, mode: "repository" } };
}

/**
 * Read a repository through `codeload.github.com` when the REST API is spent.
 *
 * GitHub serves the same tree as a gzipped tarball on a host that does not share
 * the API's per-IP budget. Two different bounds apply, and conflating them is
 * what made the first version of this refuse every real repository:
 *
 * - `cap.maxBytes` bounds the *fed source text* — 96 kB by default, enough for a
 *   vessel and small on purpose.
 * - The *archive* carrying that text is far larger. `omarchy-fit` is 327 kB
 *   compressed; `rea` is over 30 MB. Refusing an archive because it exceeds the
 *   text budget would reject every repository that has one, which is all of them.
 *
 * So the archive gets its own ceiling, and the text budget is enforced where it
 * belongs: on the inflated files that are actually kept.
 *
 * Returns the feedable files, or an empty list — a refusal here is reported as
 * "no files" rather than thrown, because the caller already shows a refusal and
 * a second throw would only replace one honest message with a worse one.
 */
async function fetchGithubTarball(
  owner: string,
  repo: string,
  ref: string,
  pathPrefix: string | undefined,
  cap: JobCap,
  onProgress?: (p: FeedProgress) => void,
): Promise<{ path: string; text: string }[]> {
  const branch = ref && ref !== "HEAD" ? ref : "main";
  const url = `https://codeload.github.com/${owner}/${repo}/tar.gz/refs/heads/${branch}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`codeload ${res.status} · ${owner}/${repo}`);

  // An archive this large cannot be inflated in a page without stalling it, and
  // no vessel needs it: the text budget is 96 kB, so a 64 MB archive is all
  // noise. Refusing by name is better than a tab that stops responding.
  const ARCHIVE_CEILING = 64 * 1024 * 1024;
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > ARCHIVE_CEILING) {
    throw new Error(`archive ${declared} bytes exceeds ${ARCHIVE_CEILING}`);
  }

  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > ARCHIVE_CEILING) {
    throw new Error(`archive ${buf.byteLength} bytes exceeds ${ARCHIVE_CEILING}`);
  }

  onProgress?.({ phase: `inflating ${owner}/${repo}` });
  // The inflate is bounded by the archive ceiling; the *kept* text is bounded by
  // `cap.maxBytes` in the loop below, which is where that budget belongs.
  const entries = await inflateTarGz(buf, { maxBytes: ARCHIVE_CEILING });
  const prefix = pathPrefix ? pathPrefix.replace(/^\/+|\/+$/g, "") : "";

  const files: { path: string; text: string }[] = [];
  let bytes = 0;
  for (const e of entries) {
    // Strip the leading `repo-branch/` component codeload adds.
    const slash = e.path.indexOf("/");
    const rel = slash === -1 ? "" : e.path.slice(slash + 1);
    if (!rel || !isFeedablePath(rel)) continue;
    if (prefix && !rel.startsWith(prefix)) continue;
    if (/(^|\/)(node_modules|dist|docs\/assets|vendor|\.git)(\/|$)/i.test(rel)) continue;
    if (e.bytes.byteLength > cap.maxBytes) continue;
    if (files.length >= cap.maxFiles) break;
    if (bytes + e.bytes.byteLength > cap.maxBytes) break;
    bytes += e.bytes.byteLength;
    files.push({
      path: rel,
      text: new TextDecoder("utf-8", { fatal: false }).decode(e.bytes),
    });
  }
  onProgress?.({ phase: `tarball · ${files.length} files`, done: files.length, total: files.length });
  return files;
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
