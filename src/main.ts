/**
 * Hello World Tree — page entry.
 *
 * Skeleton first, then remote feeds. Presets pull STATUS-Z repos over the network;
 * the intake field accepts a URL or local file. Forge URLs ask: repository or webpage.
 * HOS alignment here is job-capped, time-sliced fetching so the scene stays responsive.
 */

import {
  createVesselRenderer,
  type Vessel,
  type VesselNode,
  type VesselRenderer,
} from "./vessel";
import {
  PRESET_REMOTES,
  detectTarget,
  feedFile,
  feedRemote,
  type FeedMode,
  type RemoteVessel,
} from "./remote-feed";
import { DEFAULT_JOB_CAP } from "./hos-schedule";

const SERVICE_PORTS = [8930, 8931, 8932, 8933] as const;
const HOLD_MS = 4800;
const MORPH_MS = 3200;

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
  if (noteEl && note != null) noteEl.textContent = note;
}

function sleep(ms: number, signal?: { stopped: boolean }): Promise<void> {
  const step = 80;
  let left = ms;
  return (async () => {
    while (left > 0) {
      if (signal?.stopped) return;
      await new Promise<void>((r) => window.setTimeout(r, Math.min(step, left)));
      left -= step;
    }
  })();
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

function askForgeMode(label: string): Promise<FeedMode | null> {
  const modal = document.getElementById("forge-modal");
  const title = document.getElementById("forge-title");
  const btnRepo = document.getElementById("forge-repo");
  const btnPage = document.getElementById("forge-page");
  const btnCancel = document.getElementById("forge-cancel");
  if (!modal || !btnRepo || !btnPage || !btnCancel) return Promise.resolve("repository");

  if (title) title.textContent = label;
  modal.hidden = false;

  return new Promise((resolve) => {
    const done = (mode: FeedMode | null): void => {
      modal.hidden = true;
      btnRepo.removeEventListener("click", onRepo);
      btnPage.removeEventListener("click", onPage);
      btnCancel.removeEventListener("click", onCancel);
      resolve(mode);
    };
    const onRepo = (): void => done("repository");
    const onPage = (): void => done("webpage");
    const onCancel = (): void => done(null);
    btnRepo.addEventListener("click", onRepo);
    btnPage.addEventListener("click", onPage);
    btnCancel.addEventListener("click", onCancel);
  });
}

async function loadPresetVessels(
  onProgress: (msg: string) => void,
): Promise<RemoteVessel[]> {
  const out: RemoteVessel[] = [];
  for (const preset of PRESET_REMOTES) {
    onProgress(`remote feed · ${preset.label}`);
    const target = detectTarget(preset.url);
    try {
      const vessel = await feedRemote(target, "repository", DEFAULT_JOB_CAP, (p) => {
        const frac =
          p.total && p.done != null ? ` ${p.done}/${p.total}` : "";
        onProgress(`${preset.label} · ${p.phase}${frac}`);
      });
      out.push(vessel);
    } catch (err) {
      console.warn(`[feed] preset ${preset.id} failed`, err);
      onProgress(`${preset.label} · unavailable`);
    }
  }
  return out;
}

async function runCycle(
  renderer: VesselRenderer,
  skeleton: Vessel,
  feeds: RemoteVessel[],
  signal: { stopped: boolean },
): Promise<void> {
  while (!signal.stopped) {
    renderer.setVessel(skeleton);
    setStatus(
      `${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · no flow`,
      "a vessel, not yet filled",
    );
    document.documentElement.dataset.stage = "skeleton";
    await sleep(HOLD_MS * 0.45, signal);
    if (signal.stopped) return;

    for (const payload of feeds) {
      if (signal.stopped) return;
      const label = payload.meta.label;
      // Always suppress into the skeleton mold first, then grow into the next target — lit throughout.
      setStatus(`suppressing · skeleton mold`, `before ${payload.meta.fed}`);
      document.documentElement.dataset.stage = "suppress";
      await renderer.morphTo(payload, { durationMs: MORPH_MS, via: skeleton });
      if (signal.stopped) return;
      setStatus(
        `live · ${label} · ${payload.meta.files} files · ${payload.nodes.length} nodes · ${payload.edges.length} edges · ${payload.meta.loc} loc`,
        `${payload.meta.mode} · ${payload.meta.fed}`,
      );
      document.documentElement.dataset.stage = payload.meta.id;
      await sleep(HOLD_MS, signal);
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

  document.documentElement.dataset.service = (await findService()) ?? "offline";

  setStatus("loading remote presets…", "HOS job-cap · network feed");
  const presets = await loadPresetVessels((msg) => setStatus(msg, "remote · no local bake"));

  let cycleSignal = { stopped: false };
  let cycleTask = presets.length
    ? runCycle(renderer, skeleton, presets, cycleSignal)
    : Promise.resolve();

  const restartCycle = (feeds: RemoteVessel[]): void => {
    cycleSignal.stopped = true;
    window.setTimeout(() => {
      cycleSignal = { stopped: false };
      cycleTask = runCycle(renderer, skeleton, feeds, cycleSignal);
    }, 40);
  };

  canvas.addEventListener("dblclick", () => renderer.reset());

  document.getElementById("replay")?.addEventListener("click", (e) => {
    e.preventDefault();
    if (!presets.length) return;
    restartCycle(presets);
  });

  const intake = document.getElementById("intake") as HTMLInputElement | null;
  const intakeGo = document.getElementById("intake-go");
  const intakeFile = document.getElementById("intake-file") as HTMLInputElement | null;

  const consume = async (raw: string, file?: File): Promise<void> => {
    try {
      let vessel: RemoteVessel;
      if (file) {
        setStatus(`reading ${file.name}`, "local file");
        vessel = await feedFile(file, DEFAULT_JOB_CAP, (p) => setStatus(p.phase, "file"));
      } else {
        const target = detectTarget(raw);
        if (target.kind === "unknown") {
          setStatus("unrecognized target", "url, github, gitlab, or file");
          return;
        }
        let mode: FeedMode = "webpage";
        if (target.forgeChoice) {
          const chosen = await askForgeMode(
            target.kind === "github"
              ? `${target.owner}/${target.repo}`
              : (target.projectPath ?? "forge"),
          );
          if (!chosen) return;
          mode = chosen;
        } else if (target.kind === "url") {
          mode = "webpage";
        }
        setStatus(`feeding · ${raw}`, mode);
        vessel = await feedRemote(target, mode, DEFAULT_JOB_CAP, (p) => {
          const frac = p.total && p.done != null ? ` ${p.done}/${p.total}` : "";
          setStatus(`${p.phase}${frac}`, mode);
        });
      }

      cycleSignal.stopped = true;
      setStatus(`suppressing · skeleton → ${vessel.meta.label}`, `feeding ${vessel.meta.fed}`);
      await renderer.morphTo(vessel, { durationMs: MORPH_MS, via: skeleton });
      setStatus(
        `live · ${vessel.meta.label} · ${vessel.meta.files} files · ${vessel.nodes.length} nodes`,
        `${vessel.meta.mode} · ${vessel.meta.fed}`,
      );
      // Resume preset cycle after a long hold on the custom feed.
      window.setTimeout(() => {
        if (presets.length) restartCycle(presets);
      }, HOLD_MS * 2);
    } catch (err) {
      console.error(err);
      setStatus(
        `feed failed · ${err instanceof Error ? err.message : "error"}`,
        "cors, rate limit, or private target",
      );
    }
  };

  intakeGo?.addEventListener("click", (e) => {
    e.preventDefault();
    const raw = intake?.value?.trim() ?? "";
    if (!raw) return;
    void consume(raw);
  });

  intake?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const raw = intake.value.trim();
      if (raw) void consume(raw);
    }
  });

  intakeFile?.addEventListener("change", () => {
    const file = intakeFile.files?.[0];
    if (file) void consume(file.name, file);
    intakeFile.value = "";
  });

  // Preset chips: jump to that remote immediately.
  document.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const url = btn.dataset.preset;
      if (url) void consume(url);
    });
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
  void cycleTask;
}

main().catch((err: unknown) => {
  console.error("[vessel] failed:", err);
  setStatus("renderer unavailable", "renderer unavailable");
});
