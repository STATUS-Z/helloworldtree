/**
 * Repository growth snapshots — first commit → last.
 *
 * Samples commit history on GitHub/GitLab, builds a path-shaped vessel at each
 * sample (tree structure only — no blob fetch), so the morph can show the repo
 * filling in over time without burning rate limit on full extracts.
 */

import { DEFAULT_JOB_CAP, withJobSlices, type JobCap } from "./hos-schedule";
import type { EdgeKind, VesselEdge, VesselNode } from "./vessel";
import type { DetectedTarget, FeedProgress, RemoteVessel } from "./remote-feed";

export interface CommitSample {
  readonly sha: string;
  readonly date: string;
  readonly message: string;
  readonly index: number;
  readonly total: number;
}

export interface GrowthSequence {
  readonly id: string;
  readonly label: string;
  readonly fed: string;
  readonly commits: readonly CommitSample[];
  readonly vessels: readonly RemoteVessel[];
}

const GROWTH_SAMPLES = 8;
const GROWTH_MAX_FILES = 64;

async function githubJson<T>(url: string, init?: RequestInit): Promise<{ data: T; link: string | null }> {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: "application/vnd.github+json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} · ${url}`);
  return { data: (await res.json()) as T, link: res.headers.get("Link") };
}

function parseLastPage(link: string | null): number {
  if (!link) return 1;
  const m = /<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/i.exec(link);
  return m?.[1] ? Math.max(1, Number(m[1])) : 1;
}

interface GhCommit {
  readonly sha: string;
  readonly commit: { readonly message: string; readonly committer?: { readonly date?: string }; readonly author?: { readonly date?: string } };
}

async function resolveGithubRef(owner: string, repo: string, ref: string): Promise<string> {
  if (ref && ref !== "HEAD") return ref;
  const { data } = await githubJson<{ default_branch: string }>(
    `https://api.github.com/repos/${owner}/${repo}`,
  );
  return data.default_branch || "main";
}

/** Collect evenly spaced commits from oldest → newest (inclusive). */
export async function sampleGithubCommits(
  owner: string,
  repo: string,
  branch: string,
  sampleCount: number = GROWTH_SAMPLES,
  onProgress?: (p: FeedProgress) => void,
): Promise<CommitSample[]> {
  onProgress?.({ phase: `history ${owner}/${repo}` });
  const firstUrl = `https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=100`;
  const first = await githubJson<GhCommit[]>(firstUrl);
  const lastPage = parseLastPage(first.link);

  const pagesNeeded = new Set<number>();
  pagesNeeded.add(1);
  pagesNeeded.add(lastPage);
  for (let i = 0; i < sampleCount; i++) {
    const page = 1 + Math.round((i / Math.max(1, sampleCount - 1)) * (lastPage - 1));
    pagesNeeded.add(Math.min(lastPage, Math.max(1, page)));
  }

  const bySha = new Map<string, GhCommit>();
  // Page 1 is newest; last page is oldest.
  for (const page of [...pagesNeeded].sort((a, b) => a - b)) {
    const { data } =
      page === 1
        ? first
        : await githubJson<GhCommit[]>(
            `https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=100&page=${page}`,
          );
    for (const c of data) bySha.set(c.sha, c);
    onProgress?.({ phase: `history page ${page}/${lastPage}` });
  }

  // Order oldest → newest by commit date, then sha.
  const ordered = [...bySha.values()].sort((a, b) => {
    const da = a.commit.committer?.date ?? a.commit.author?.date ?? "";
    const db = b.commit.committer?.date ?? b.commit.author?.date ?? "";
    if (da !== db) return da < db ? -1 : 1;
    return a.sha < b.sha ? -1 : 1;
  });

  if (!ordered.length) return [];

  const total = ordered.length;
  const picks = new Set<number>();
  picks.add(0);
  picks.add(total - 1);
  for (let i = 0; i < sampleCount; i++) {
    picks.add(Math.round((i / Math.max(1, sampleCount - 1)) * (total - 1)));
  }

  return [...picks]
    .sort((a, b) => a - b)
    .map((index) => {
      const c = ordered[index]!;
      const msg = (c.commit.message.split("\n")[0] ?? c.sha.slice(0, 7)).slice(0, 72);
      return {
        sha: c.sha,
        date: c.commit.committer?.date ?? c.commit.author?.date ?? "",
        message: msg,
        index,
        total,
      };
    });
}

interface GhTreeItem {
  readonly path: string;
  readonly type: string;
  readonly size?: number;
}

function isGrowthPath(path: string): boolean {
  if (/(^|\/)(node_modules|dist|docs\/assets|vendor|\.git|coverage|\.next)(\/|$)/i.test(path)) {
    return false;
  }
  // Prefer source-ish extensions; keep markdown/json for early commits that are docs-only.
  return /\.(ts|tsx|js|mjs|cjs|py|rs|go|c|cpp|h|hpp|java|rb|lua|qml|sh|hs|sql|md|json|toml|yml|yaml|css|html|vue|svelte|slaspec)$/i.test(
    path,
  );
}

/** Path-only vessel: files on outer shell, folders as modules — no blob fetch. */
export function buildTreeVessel(input: {
  readonly id: string;
  readonly label: string;
  readonly fed: string;
  readonly paths: readonly { path: string; size?: number }[];
  readonly commit?: CommitSample;
}): RemoteVessel {
  const prefix = `${input.id}:`;
  const nodes: VesselNode[] = [
    {
      id: `${prefix}core`,
      kind: "processor",
      label: "GROWTH",
      source: "sleigh",
      weight: 1,
    },
  ];
  const edges: VesselEdge[] = [];
  const nodeIds = new Set(nodes.map((n) => n.id));
  const dirIds = new Set<string>();

  const limited = [...input.paths]
    .sort((a, b) => (a.path.split("/").length - b.path.split("/").length) || a.path.localeCompare(b.path))
    .slice(0, GROWTH_MAX_FILES);

  for (const item of limited) {
    const parts = item.path.replace(/\\/g, "/").split("/");
    let parentId = `${prefix}core`;
    for (let depth = 0; depth < parts.length - 1; depth++) {
      const dirPath = parts.slice(0, depth + 1).join("/");
      const dirId = `${prefix}dir:${dirPath}`;
      if (!dirIds.has(dirId)) {
        dirIds.add(dirId);
        if (!nodeIds.has(dirId)) {
          nodes.push({
            id: dirId,
            kind: "module",
            label: parts[depth] ?? dirPath,
            source: "tree",
            weight: Number(Math.min(0.7, 0.25 + depth * 0.08).toFixed(3)),
          });
          nodeIds.add(dirId);
        }
        edges.push({ from: parentId, to: dirId, kind: "contains" as EdgeKind });
      }
      parentId = dirId;
    }

    const fileId = `${prefix}file:${item.path}`;
    if (nodeIds.has(fileId)) continue;
    const size = item.size ?? 0;
    const weight = Number(Math.min(1, Math.max(0.15, size / 12_000 || 0.22)).toFixed(3));
    nodes.push({
      id: fileId,
      kind: "file",
      label: parts[parts.length - 1] ?? item.path,
      source: "tree",
      weight,
    });
    nodeIds.add(fileId);
    edges.push({ from: parentId, to: fileId, kind: "contains" });
    edges.push({ from: fileId, to: `${prefix}core`, kind: "translates" });
  }

  const metaLabel = input.commit
    ? `${input.label} · #${input.commit.index + 1}/${input.commit.total}`
    : input.label;

  return {
    nodes,
    edges,
    meta: {
      stage: "live",
      id: input.id,
      label: metaLabel,
      fed: input.fed,
      files: limited.length,
      symbols: 0,
      loc: limited.reduce((n, p) => n + Math.max(1, Math.round((p.size ?? 80) / 40)), 0),
      mode: "growth",
    },
  };
}

async function treeAtGithubCommit(
  owner: string,
  repo: string,
  sha: string,
): Promise<{ path: string; size?: number }[]> {
  const { data } = await githubJson<{ tree: GhTreeItem[]; truncated?: boolean }>(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(sha)}?recursive=1`,
  );
  return data.tree
    .filter((t) => t.type === "blob" && isGrowthPath(t.path))
    .map((t) => ({ path: t.path, size: t.size }));
}

export async function feedGithubGrowth(
  target: DetectedTarget,
  cap: JobCap = DEFAULT_JOB_CAP,
  onProgress?: (p: FeedProgress) => void,
): Promise<GrowthSequence> {
  const owner = target.owner!;
  const repo = target.repo!;
  const branch = await resolveGithubRef(owner, repo, target.ref ?? "HEAD");
  const samples = await sampleGithubCommits(owner, repo, branch, GROWTH_SAMPLES, onProgress);
  if (!samples.length) throw new Error("no commits found");

  const vessels: (RemoteVessel | undefined)[] = new Array(samples.length);
  let done = 0;
  await withJobSlices(samples, { ...cap, concurrency: Math.min(2, cap.concurrency) }, async (commit, i) => {
    onProgress?.({
      phase: `growth ${commit.sha.slice(0, 7)} · ${commit.message}`,
      done,
      total: samples.length,
    });
    const paths = await treeAtGithubCommit(owner, repo, commit.sha);
    vessels[i] = buildTreeVessel({
      id: `${repo.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")}-g${commit.index}`,
      label: repo,
      fed: `github.com/${owner}/${repo}@${commit.sha.slice(0, 7)}`,
      paths,
      commit,
    });
    done += 1;
    onProgress?.({ phase: `growth ${done}/${samples.length}`, done, total: samples.length });
  });

  return {
    id: repo.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
    label: repo,
    fed: `github.com/${owner}/${repo} · growth`,
    commits: samples,
    vessels: vessels.filter((v): v is RemoteVessel => Boolean(v)),
  };
}

async function sampleGitlabCommits(
  projectPath: string,
  ref: string,
  sampleCount: number,
  onProgress?: (p: FeedProgress) => void,
): Promise<CommitSample[]> {
  const project = encodeURIComponent(projectPath);
  onProgress?.({ phase: `history gitlab ${projectPath}` });
  const all: Array<{ id: string; title: string; committed_date: string }> = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(
      `https://gitlab.com/api/v4/projects/${project}/repository/commits?ref_name=${encodeURIComponent(ref)}&per_page=100&page=${page}`,
    );
    if (!res.ok) throw new Error(`GitLab commits ${res.status}`);
    const batch = (await res.json()) as typeof all;
    if (!batch.length) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  // GitLab returns newest first.
  const ordered = [...all].reverse();
  if (!ordered.length) return [];
  const picks = new Set<number>([0, ordered.length - 1]);
  for (let i = 0; i < sampleCount; i++) {
    picks.add(Math.round((i / Math.max(1, sampleCount - 1)) * (ordered.length - 1)));
  }
  return [...picks]
    .sort((a, b) => a - b)
    .map((index) => {
      const c = ordered[index]!;
      return {
        sha: c.id,
        date: c.committed_date,
        message: (c.title ?? c.id.slice(0, 7)).slice(0, 72),
        index,
        total: ordered.length,
      };
    });
}

export async function feedGitlabGrowth(
  target: DetectedTarget,
  _cap: JobCap = DEFAULT_JOB_CAP,
  onProgress?: (p: FeedProgress) => void,
): Promise<GrowthSequence> {
  const projectPath = target.projectPath ?? "";
  const ref = target.ref ?? "HEAD";
  const samples = await sampleGitlabCommits(projectPath, ref, GROWTH_SAMPLES, onProgress);
  if (!samples.length) throw new Error("no commits found");
  const project = encodeURIComponent(projectPath);
  const id = projectPath.split("/").pop() ?? "gitlab";

  const vessels: RemoteVessel[] = [];
  let done = 0;
  for (const commit of samples) {
    onProgress?.({
      phase: `growth ${commit.sha.slice(0, 7)}`,
      done,
      total: samples.length,
    });
    const treeRes = await fetch(
      `https://gitlab.com/api/v4/projects/${project}/repository/tree?ref=${encodeURIComponent(commit.sha)}&recursive=true&per_page=100`,
    );
    if (!treeRes.ok) throw new Error(`GitLab tree ${treeRes.status}`);
    const tree = (await treeRes.json()) as Array<{ path: string; type: string }>;
    const paths = tree
      .filter((t) => t.type === "blob" && isGrowthPath(t.path))
      .map((t) => ({ path: t.path }));
    vessels.push(
      buildTreeVessel({
        id: `${id.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")}-g${commit.index}`,
        label: id,
        fed: `gitlab.com/${projectPath}@${commit.sha.slice(0, 7)}`,
        paths,
        commit,
      }),
    );
    done += 1;
  }

  return {
    id: id.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
    label: id,
    fed: `gitlab.com/${projectPath} · growth`,
    commits: samples,
    vessels,
  };
}

export async function feedGrowth(
  target: DetectedTarget,
  cap: JobCap = DEFAULT_JOB_CAP,
  onProgress?: (p: FeedProgress) => void,
): Promise<GrowthSequence> {
  if (target.kind === "github") return feedGithubGrowth(target, cap, onProgress);
  if (target.kind === "gitlab") return feedGitlabGrowth(target, cap, onProgress);
  throw new Error("growth mode needs a github or gitlab repository");
}
