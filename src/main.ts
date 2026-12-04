/**
 * Hello World Tree — the page entry.
 *
 * Starts as the dead vessel (structure, no flow), then feeds STATUS-Z/helloworldtree into itself and
 * morphs to the live instrument. The live graph is baked at build time into public/vessel.live.json
 * so GitHub Pages can show the progression with no local service.
 */

import {
  createVesselRenderer,
  type NodeKind,
  type Vessel,
  type VesselNode,
} from "./vessel";

const SERVICE_PORTS = [8930, 8931, 8932, 8933] as const;

const FEED_DELAY_MS = 4200;
/** public/ file — must use BASE_URL, not import.meta.url (that points at the hashed chunk). */
const LIVE_URL = `${import.meta.env.BASE_URL}vessel.live.json`;

interface LivePayload {
  readonly meta?: {
    readonly stage?: string;
    readonly fed?: string;
    readonly files?: number;
    readonly symbols?: number;
    readonly loc?: number;
  };
  readonly nodes: readonly VesselNode[];
  readonly edges: Vessel["edges"];
}

/**
 * The static vessel.
 *
 * Every language in the repository registers itself here. This is what "starting from the languages
 * alone" means concretely: the structure exists before any artifact has been analysed, so the vessel
 * is visible and empty rather than absent.
 */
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

  const nodes: VesselNode[] = [];
  nodes.push({ id: "core", kind: "processor", label: "SLEIGH", source: "sleigh" });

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

function setStatus(text: string): void {
  const status = document.getElementById("status");
  if (status) status.textContent = text;
  const note = document.getElementById("stage-note");
  if (!note) return;
  if (text.includes("live")) {
    note.textContent = "self-fed instrument";
  } else if (text.includes("feeding")) {
    note.textContent = "feeding own repository";
  } else {
    note.textContent = "a vessel, not yet filled";
  }
}

/** Find the local service, if one is running. */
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
      // A refused connection is a normal answer, not an error.
    }
  }
  return null;
}

async function loadLiveVessel(): Promise<LivePayload | null> {
  try {
    const res = await fetch(LIVE_URL, { cache: "no-cache" });
    if (!res.ok) return null;
    return (await res.json()) as LivePayload;
  } catch {
    return null;
  }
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

async function main(): Promise<void> {
  const canvas = document.getElementById("vessel") as HTMLCanvasElement | null;
  if (!canvas) return;

  const renderer = createVesselRenderer(canvas);
  const skeleton = staticVessel();
  renderer.setVessel(skeleton);
  setStatus(`${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · no flow`);

  const service = await findService();
  document.documentElement.dataset.service = service ?? "offline";
  if (service) {
    setStatus(
      `${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · service live`,
    );
  }

  const livePayload = await loadLiveVessel();

  window.setTimeout(() => {
    if (!livePayload) {
      setStatus(`${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · feed missing`);
      return;
    }

    setStatus(`feeding · ${livePayload.meta?.fed ?? "own repository"}`);

    window.setTimeout(() => {
      const live = asVessel(livePayload);
      renderer.setVessel(live);
      const meta = livePayload.meta;
      const loc = meta?.loc != null ? ` · ${meta.loc} loc` : "";
      const files = meta?.files != null ? `${meta.files} files` : `${live.nodes.length} nodes`;
      setStatus(
        `live instrument · ${files} · ${live.nodes.length} nodes · ${live.edges.length} edges${loc}`,
      );
      document.documentElement.dataset.stage = "live";
    }, 900);
  }, FEED_DELAY_MS);

  // Empty-canvas double-click still reframes. Replay is an explicit control.
  canvas.addEventListener("dblclick", () => renderer.reset());

  const replay = document.getElementById("replay");
  replay?.addEventListener("click", (e) => {
    e.preventDefault();
    if (!livePayload) return;
    renderer.setVessel(skeleton);
    setStatus(`${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · no flow`);
    document.documentElement.dataset.stage = "skeleton";
    window.setTimeout(() => {
      setStatus(`feeding · ${livePayload.meta?.fed ?? "own repository"}`);
      window.setTimeout(() => {
        const live = asVessel(livePayload);
        renderer.setVessel(live);
        setStatus(`live instrument · ${live.nodes.length} nodes · ${live.edges.length} edges`);
        document.documentElement.dataset.stage = "live";
      }, 900);
    }, FEED_DELAY_MS);
  });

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
}

main().catch((err: unknown) => {
  console.error("[vessel] failed:", err);
  setStatus("renderer unavailable");
});
