/**
 * Hello World Tree — the page entry.
 *
 * Starts as the dead vessel, then shape-shifts through self-fed instruments:
 * helloworldtree → archetypal → STATUS-Z. Morphs collapse/expand over seconds so
 * the change of shape is readable, not a blink.
 */

import {
  createVesselRenderer,
  type NodeKind,
  type Vessel,
  type VesselNode,
  type VesselRenderer,
} from "./vessel";

const SERVICE_PORTS = [8930, 8931, 8932, 8933] as const;
const BASE = import.meta.env.BASE_URL;

interface FeedMeta {
  readonly stage?: string;
  readonly id?: string;
  readonly label?: string;
  readonly fed?: string;
  readonly files?: number;
  readonly symbols?: number;
  readonly loc?: number;
}

interface LivePayload {
  readonly meta?: FeedMeta;
  readonly nodes: readonly VesselNode[];
  readonly edges: Vessel["edges"];
}

interface Manifest {
  readonly cycle: readonly string[];
  readonly holdMs: number;
  readonly morphMs: number;
  readonly feeds: readonly {
    readonly id: string;
    readonly label: string;
    readonly fed: string;
    readonly file: string;
  }[];
}

function staticVessel(): Vessel {
  const languages = [
    { id: "typescript", label: "TypeScript", ext: ".ts" },
    { id: "python", label: "Python", ext: ".py" },
    { id: "sql", label: "SQL", ext: ".sql" },
    { id: "c", label: "C", ext: ".c" },
    { id: "cpp", label: "C++", ext: ".cpp" },
    { id: "csharp", label: "C#", ext: ".cs" },
    { id: "java", label: "Java", ext: ".java" },
    { id: "perl", label: "Perl", ext: ".pl" },
    { id: "ruby", label: "Ruby", ext: ".rb" },
    { id: "rust", label: "Rust", ext: ".rs" },
    { id: "bash", label: "Bash", ext: ".sh" },
    { id: "haskell", label: "Haskell", ext: ".hs" },
    { id: "lua", label: "Lua", ext: ".lua" },
    { id: "qml", label: "QML", ext: ".qml" },
    { id: "assembly", label: "Assembly", ext: ".asm" },
    { id: "tex", label: "TeX", ext: ".tex" },
    { id: "go", label: "Go", ext: ".go" },
    { id: "vimscript", label: "Vim Script", ext: ".vim" },
    { id: "sleigh", label: "SLEIGH", ext: ".slaspec" },
  ];

  const nodes: VesselNode[] = [
    { id: "core", kind: "processor", label: "SLEIGH", source: "sleigh" },
  ];

  for (const lang of languages) {
    nodes.push({
      id: `lang:${lang.id}`,
      kind: lang.id === "sleigh" ? "processor" : "module",
      label: lang.label,
      source: lang.id,
    });
    nodes.push({
      id: `file:${lang.id}`,
      kind: "file",
      label: `vessel${lang.ext}`,
      source: lang.id,
    });
  }

  const edges = [] as Vessel["edges"][number][];
  for (const lang of languages) {
    edges.push({ from: `file:${lang.id}`, to: "core", kind: "translates" });
    edges.push({ from: `lang:${lang.id}`, to: `file:${lang.id}`, kind: "contains" });
  }

  return { nodes, edges };
}

function setStatus(text: string, note?: string): void {
  const status = document.getElementById("status");
  if (status) status.textContent = text;
  const noteEl = document.getElementById("stage-note");
  if (noteEl && note) noteEl.textContent = note;
}

function asVessel(payload: LivePayload): Vessel {
  return {
    nodes: payload.nodes.map((n) => ({
      id: n.id,
      kind: n.kind as NodeKind,
      label: n.label,
      source: n.source,
      weight: n.weight,
    })),
    edges: payload.edges,
  };
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function findService(): Promise<string | null> {
  for (const port of SERVICE_PORTS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 350);
      const res = await fetch(`http://127.0.0.1:${port}/status`, {
        mode: "cors",
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) return `http://127.0.0.1:${port}`;
    } catch {
      /* offline is normal */
    }
  }
  return null;
}

async function sleep(ms: number, signal?: { stopped: boolean }): Promise<void> {
  const step = 80;
  let left = ms;
  while (left > 0) {
    if (signal?.stopped) return;
    await new Promise<void>((r) => window.setTimeout(r, Math.min(step, left)));
    left -= step;
  }
}

function statusFor(payload: LivePayload): { text: string; note: string } {
  const meta = payload.meta;
  const label = meta?.label ?? meta?.fed ?? meta?.id ?? "feed";
  const files = meta?.files != null ? `${meta.files} files` : `${payload.nodes.length} nodes`;
  const loc = meta?.loc != null ? ` · ${meta.loc} loc` : "";
  return {
    text: `live · ${label} · ${files} · ${payload.nodes.length} nodes · ${payload.edges.length} edges${loc}`,
    note: meta?.fed ? `fed ${meta.fed}` : "self-fed instrument",
  };
}

async function runCycle(
  renderer: VesselRenderer,
  skeleton: Vessel,
  feeds: LivePayload[],
  morphMs: number,
  holdMs: number,
  signal: { stopped: boolean },
): Promise<void> {
  while (!signal.stopped) {
    renderer.setVessel(skeleton);
    setStatus(
      `${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · no flow`,
      "a vessel, not yet filled",
    );
    document.documentElement.dataset.stage = "skeleton";
    await sleep(holdMs * 0.55, signal);
    if (signal.stopped) return;

    for (const payload of feeds) {
      if (signal.stopped) return;
      const label = payload.meta?.label ?? payload.meta?.id ?? "repository";
      setStatus(`shape-shifting · → ${label}`, `feeding ${payload.meta?.fed ?? label}`);
      document.documentElement.dataset.stage = "morph";
      await renderer.morphTo(asVessel(payload), morphMs);
      if (signal.stopped) return;
      const s = statusFor(payload);
      setStatus(s.text, s.note);
      document.documentElement.dataset.stage = payload.meta?.id ?? "live";
      await sleep(holdMs, signal);
    }
  }
}

async function main(): Promise<void> {
  const canvas = document.getElementById("vessel") as HTMLCanvasElement | null;
  if (!canvas) return;

  const renderer = createVesselRenderer(canvas);
  const skeleton = staticVessel();
  renderer.setVessel(skeleton);
  setStatus(
    `${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · no flow`,
    "a vessel, not yet filled",
  );

  const service = await findService();
  document.documentElement.dataset.service = service ?? "offline";

  const manifest =
    (await fetchJson<Manifest>(`${BASE}vessel.manifest.json`)) ?? {
      cycle: ["helloworldtree", "archetypal", "status-z"],
      holdMs: 5200,
      morphMs: 3200,
      feeds: [
        { id: "helloworldtree", label: "Hello World Tree", fed: "STATUS-Z/helloworldtree", file: "vessel.helloworldtree.json" },
        { id: "archetypal", label: "ARCHETYPAL", fed: "STATUS-Z/archetypal", file: "vessel.archetypal.json" },
        { id: "status-z", label: "STATUS-Z", fed: "STATUS-Z/STATUS-Z", file: "vessel.status-z.json" },
      ],
    };

  const feeds: LivePayload[] = [];
  for (const id of manifest.cycle) {
    const entry = manifest.feeds.find((f) => f.id === id);
    const file = entry?.file ?? `vessel.${id}.json`;
    const payload = await fetchJson<LivePayload>(`${BASE}${file}`);
    if (payload?.nodes?.length) feeds.push(payload);
  }

  // Fallback to the first live alias if the multi-feed set is missing.
  if (feeds.length === 0) {
    const live = await fetchJson<LivePayload>(`${BASE}vessel.live.json`);
    if (live?.nodes?.length) feeds.push(live);
  }

  if (feeds.length === 0) {
    setStatus(
      `${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · feed missing`,
      "run npm run feed",
    );
  }

  let runId = 0;
  const startCycle = (): void => {
    const id = ++runId;
    const signal = { stopped: false };
    const stop = (): void => {
      signal.stopped = true;
    };
    (startCycle as { stop?: () => void }).stop = stop;
    void (async () => {
      if (!feeds.length) return;
      await runCycle(renderer, skeleton, feeds, manifest.morphMs, manifest.holdMs, signal);
      void id;
    })();
  };

  canvas.addEventListener("dblclick", () => renderer.reset());

  const replay = document.getElementById("replay");
  replay?.addEventListener("click", (e) => {
    e.preventDefault();
    if (!feeds.length) return;
    (startCycle as { stop?: () => void }).stop?.();
    window.setTimeout(() => startCycle(), 40);
  });

  startCycle();

  let last = performance.now();
  let elapsed = 0;
  renderer.engine.runRenderLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    elapsed += dt;
    renderer.update(elapsed);
    renderer.scene.render();
  });

  window.addEventListener("resize", () => renderer.engine.resize());
  void cyclePromise;
}

main().catch((err: unknown) => {
  console.error("[vessel] failed:", err);
  setStatus("renderer unavailable", "renderer unavailable");
});
