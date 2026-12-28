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
import { feedGrowth, type GrowthSequence } from "./growth";
import { DEFAULT_JOB_CAP } from "./hos-schedule";
import {
  DEMO_BANNER,
  isLocalhost,
  LOOPBACK,
  loadBundle,
  renderBanner,
  SERVICE_PORTS,
} from "./mode";
import { renderGateTable, type GateRow } from "./gate";
import { renderNpcPanel } from "./npc-panel";
import { renderVpowerPanel } from "./vpower-panel";
import { renderDetectPanel } from "./detect-panel";
import { renderAttractorPanel } from "./attractor-panel";
import { renderMonoidPanel } from "./monoid-panel";
import { renderRefusalPanel } from "./refusal-panel";
import { renderRunsPanel } from "./runs-panel";
import { renderTwinPanel } from "./twin-panel";
import { renderSupportPanel } from "./support-panel";
import { renderSleighPanel } from "./sleigh-panel";
import { renderReconstructPanel } from "./reconstruct-panel";
import { renderSpanTree } from "./span-tree";
import { renderCheckpoints } from "./checkpoint";
import { fetchState, renderState } from "./state-inspector";
import { renderInterrupt } from "./interrupt";

const HOLD_MS = 4800;
const MORPH_MS = 4800;
const GROWTH_MORPH_MS = 2800;
const GROWTH_HOLD_MS = 1600;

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
  const btnGrowth = document.getElementById("forge-growth");
  const btnPage = document.getElementById("forge-page");
  const btnCancel = document.getElementById("forge-cancel");
  if (!modal || !btnRepo || !btnPage || !btnCancel) return Promise.resolve("repository");

  if (title) title.textContent = label;
  modal.hidden = false;

  return new Promise((resolve) => {
    const done = (mode: FeedMode | null): void => {
      modal.hidden = true;
      btnRepo.removeEventListener("click", onRepo);
      btnGrowth?.removeEventListener("click", onGrowth);
      btnPage.removeEventListener("click", onPage);
      btnCancel.removeEventListener("click", onCancel);
      resolve(mode);
    };
    const onRepo = (): void => done("repository");
    const onGrowth = (): void => done("growth");
    const onPage = (): void => done("webpage");
    const onCancel = (): void => done(null);
    btnRepo.addEventListener("click", onRepo);
    btnGrowth?.addEventListener("click", onGrowth);
    btnPage.addEventListener("click", onPage);
    btnCancel.addEventListener("click", onCancel);
  });
}

async function playGrowth(
  renderer: VesselRenderer,
  skeleton: Vessel,
  sequence: GrowthSequence,
  signal?: { stopped: boolean },
): Promise<void> {
  const n = sequence.vessels.length;
  for (let i = 0; i < n; i++) {
    if (signal?.stopped) return;
    const vessel = sequence.vessels[i]!;
    const commit = sequence.commits[i];
    const step = commit
      ? `${i + 1}/${n} · ${commit.sha.slice(0, 7)} · ${commit.message}`
      : `${i + 1}/${n}`;
    setStatus(`suppress → skeleton`, `grow · ${step}`);
    document.documentElement.dataset.stage = "growth";
    await renderer.morphTo(vessel, { durationMs: GROWTH_MORPH_MS, via: skeleton });
    if (signal?.stopped) return;
    setStatus(
      `growth · ${sequence.label} · ${step} · ${vessel.meta.files} files`,
      `${vessel.meta.fed}`,
    );
    await sleep(GROWTH_HOLD_MS, signal);
  }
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
      // Suppress into skeleton (visible), then grow into the next target mold — never shade to black.
      setStatus(`suppress → skeleton`, `then grow → ${label}`);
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

/**
 * Build a vessel from a bundle's graph quarter.
 *
 * A node whose row is a refusal carries no weight — it was not measured, so a
 * weight would be a fabricated number. That is the difference the renderer must
 * show, and it is why `weight` is absent rather than zero.
 */
function vesselFromBundle(bundle: Record<string, unknown>): Vessel | null {
  const g = bundle.g as { v?: GateRow[]; e?: GateRow[] } | undefined;
  if (!g?.v) return null;

  const nodes: VesselNode[] = g.v.map((row, i) => {
    const measured = row.evidence === "measured" && row.value !== null;
    return {
      id: row.claim,
      kind: "file" as const,
      label: row.claim,
      source: "bundle",
      evidence: row.evidence,
      // Only a measured row gets a weight. A refusal or demo row stays absent.
      ...(measured ? { weight: Math.min(1, Math.abs(row.value as number) / 10) } : {}),
      ...(measured ? {} : { weightSource: row.reason ?? "unmeasured" }),
    };
  });

  const edges = (g.e ?? []).map((row, i) => ({
    from: nodes[i % Math.max(1, nodes.length)]?.id ?? "",
    to: nodes[(i + 1) % Math.max(1, nodes.length)]?.id ?? "",
    kind: "contains" as const,
  }));

  return { nodes, edges };
}

/**
 * Mount the bundle panels and the demo banner.
 *
 * The banner is persistent and not dismissible: a viewer who cannot tell an
 * example from a measurement is the failure this whole layer exists to prevent.
 */
function mountBundlePanels(bundle: Record<string, unknown>, banner: string | null): void {
  const host = document.getElementById("panels");
  if (!host) return;

  host.replaceChildren();

  const bannerEl = renderBanner(banner);
  if (bannerEl) host.append(bannerEl);

  const add = (label: string, el: HTMLElement | null): void => {
    if (!el) return;
    const section = document.createElement("section");
    section.className = "panel";
    const h = document.createElement("h2");
    h.textContent = label;
    section.append(h, el);
    host.append(section);
  };

  const b = bundle as {
    detect?: Parameters<typeof renderDetectPanel>[0];
    monoid?: Parameters<typeof renderMonoidPanel>[0];
    reconstruct?: Parameters<typeof renderReconstructPanel>[0];
    attractor?: Parameters<typeof renderAttractorPanel>[0];
    refusal?: Parameters<typeof renderRefusalPanel>[0];
    m?: Parameters<typeof renderVpowerPanel>[0];
    n?: Parameters<typeof renderNpcPanel>[0];
    sem?: Parameters<typeof renderSleighPanel>[0];
    t?: { spans?: Parameters<typeof renderSpanTree>[0] };
    checkpoints?: Parameters<typeof renderCheckpoints>[0];
    interrupts?: Array<Parameters<typeof renderInterrupt>[0]>;
    g?: { v?: GateRow[] };
    twin?: Parameters<typeof renderTwinPanel>[0];
  };

  if (b.detect) add("detection", renderDetectPanel(b.detect));
  if (b.monoid) add("monoid", renderMonoidPanel(b.monoid));
  if (b.reconstruct) add("reconstruction", renderReconstructPanel(b.reconstruct));
  if (b.attractor) add("attractor", renderAttractorPanel(b.attractor));
  if (b.refusal) add("refusals", renderRefusalPanel(b.refusal));
  if (b.m) add("v-power", renderVpowerPanel(b.m));
  if (b.n) add("NPC memory", renderNpcPanel(b.n));
  if (b.sem) add("SLEIGH", renderSleighPanel(b.sem, undefined));
  if (b.t?.spans) add("span tree", renderSpanTree(b.t.spans));
  if (b.checkpoints) {
    // Selecting a checkpoint reads its state. The callback used to be empty, so
    // scrubbing the timeline changed the label and nothing else.
    const inspector = document.createElement("div");
    inspector.className = "state-host";
    const checkpointList = b.checkpoints as Array<{
      id: string;
      label?: string;
      state?: Record<string, unknown>;
    }>;
    add(
      "checkpoints",
      renderCheckpoints(b.checkpoints, (cp) => {
        // In live mode the server is the source of truth for state, so it is
        // asked first. The bundle embeds `state` inline, and reading that first
        // meant the `/state/{run_id}` call never happened in the one mode where
        // it matters — the inspector "worked" while the endpoint went untested.
        if (isLocalhost()) {
          inspector.replaceChildren(renderState(null, "reading…"));
          void fetchState(LOOPBACK, cp.id)
            .then((st) => inspector.replaceChildren(renderState(st)))
            .catch((err: unknown) => {
              // The server refused: fall back to the bundle's copy rather than
              // showing an error for a checkpoint the page already has.
              const local = checkpointList.find((c) => c.id === cp.id);
              if (local?.state) {
                inspector.replaceChildren(
                  renderState({ run_id: cp.id, state: local.state }),
                );
                return;
              }
              inspector.replaceChildren(renderState(null, String(err)));
            });
          return;
        }
        const local = checkpointList.find((c) => c.id === cp.id);
        if (local?.state) {
          inspector.replaceChildren(
            renderState({ run_id: cp.id, state: local.state }),
          );
          return;
        }
        inspector.replaceChildren(
          renderState(null, "state not in the demo bundle; live mode reads it from the service"),
        );
      }),
    );
    add("state", inspector);
  }
  if (b.interrupts?.[0]) {
    // Resume reports `{resumed, note}`. The handler used to discard it with
    // `.catch(() => {})`, so a refused resume looked identical to a successful
    // one — the button appeared to work and nothing changed.
    const resumeStatus = document.createElement("div");
    resumeStatus.className = "resume-status";
    add(
      "interrupt",
      renderInterrupt(b.interrupts[0], async (runId) => {
        if (!isLocalhost()) {
          resumeStatus.textContent =
            "resume needs the local service; the hosted page cannot restart a run";
          return;
        }
        resumeStatus.textContent = "resuming…";
        try {
          const { resume } = await import("./interrupt");
          const result = await resume(LOOPBACK, runId);
          resumeStatus.textContent = result.resumed
            ? `resumed · ${result.note}`
            : `not resumed · ${result.note}`;
        } catch (err) {
          // A bare `TypeError: NetworkError` tells a reader nothing. The common
          // case is no service running, which is worth naming.
          const msg = String(err);
          resumeStatus.textContent = /NetworkError|Failed to fetch/i.test(msg)
            ? "resume failed · no local service (start `hwt dev`)"
            : `resume failed · ${msg.slice(0, 90)}`;
        }
      }),
    );
    add("resume", resumeStatus);
  }
  if (b.g?.v) add("gate table", renderGateTable(b.g.v));

  // Readiness markers: a browser check reads these to tell "mounted nothing"
  // apart from "never ran", which are different bugs.
  document.documentElement.dataset.panels = String(host.children.length);
  // The run counter is always shown: the local count is real, and the global
  // refusal is the honest state on static hosting.
  add("runs", renderRunsPanel((b as { runs?: Parameters<typeof renderRunsPanel>[0] }).runs ?? []));
  const twin = (b as { twin?: Parameters<typeof renderTwinPanel>[0] }).twin;
  if (twin) add("twin channel", renderTwinPanel(twin));
  const support = (b as { support?: Parameters<typeof renderSupportPanel>[0] }).support;
  if (support) {
    const panel = renderSupportPanel(support);
    if (panel) add("support", panel);
  }
}

async function main(): Promise<void> {
  const canvas = document.getElementById("vessel") as HTMLCanvasElement | null;
  if (!canvas) return;

  // The renderer is optional. A machine without WebGL — a VM with no GPU, a
  // browser with it disabled, a locked-down kiosk — must still get the panels,
  // because the panels are the artifact and the vessel is a view of it. Creating
  // the renderer first and letting it throw took the whole page down with it,
  // which is the opposite of "renders on any browser".
  let renderer: VesselRenderer | null = null;
  try {
    renderer = createVesselRenderer(canvas);
  } catch (err) {
    // Record the refusal so the page can say why the view is flat rather than
    // leaving a silent black rectangle.
    document.documentElement.dataset.vessel = "unavailable";
    document.documentElement.dataset.vesselError = String(err).slice(0, 200);
    console.warn("[vessel] no WebGL; panels still render:", err);
  }

  const skeleton = staticVessel();
  if (renderer) {
    renderer.setVessel(skeleton);
    setStatus(
      `${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · skeleton · no flow`,
      "a vessel, not yet filled",
    );
  } else {
    // Without a renderer the counts still come from the same skeleton, so the
    // status line stays truthful; only the drawing is missing.
    setStatus(
      `${skeleton.nodes.length} nodes · ${skeleton.edges.length} edges · no WebGL · panels only`,
      "renderer unavailable · data surface intact",
    );
  }

  // The bundle is the artifact. On localhost we try the live server first and
  // fall back to the committed demo bundle; anywhere else we load the demo
  // directly. Either way the banner tells the viewer which they are seeing.
  let bundleMode: "live" | "demo" = "demo";
  try {
    const loaded = await loadBundle();
    bundleMode = loaded.mode;
    document.documentElement.dataset.bundleMode = loaded.mode;

    document.documentElement.dataset.bundleLoad = "ok";
    const fromBundle = vesselFromBundle(loaded.bundle);
    if (fromBundle && renderer) renderer.setVessel(fromBundle);

    mountBundlePanels(loaded.bundle, loaded.banner);

    setStatus(
      loaded.mode === "live"
        ? "live bundle · measured and refused rows"
        : "demo bundle · refusals real, demo rows labeled",
      loaded.mode === "live" ? "live" : DEMO_BANNER,
    );
  } catch (err) {
    document.documentElement.dataset.bundleLoad = "failed";
    document.documentElement.dataset.bundleError = String(err).slice(0, 200);
    console.warn("[vessel] bundle unavailable:", err);
    setStatus("no bundle · skeleton only", "a vessel, not yet filled");
  }

  document.documentElement.dataset.service = (await findService()) ?? "offline";

  // Every renderer call goes through these. On a GPU-less machine the feed still
  // fetches, still measures, and still updates the status line; only the
  // animation is absent. Skipping the whole interaction because the drawing is
  // unavailable would hide working code behind a missing video card.
  const showVessel = (v: Vessel): void => {
    if (renderer) renderer.setVessel(v);
  };
  const morphTo = async (v: Vessel): Promise<void> => {
    if (renderer) await renderer.morphTo(v, { durationMs: MORPH_MS, via: skeleton });
  };

  // Preset vessels the visitor has actually asked for, and the cycle over them.
  // Declared before `feedPreset` because that function closes over both; a later
  // `const` would be in the temporal dead zone if the chip were clicked during
  // module evaluation.
  const presets: RemoteVessel[] = [];
  let cycleSignal = { stopped: false };
  let cycleTask: Promise<void> = Promise.resolve();

  const restartCycle = (feeds: RemoteVessel[]): void => {
    if (!renderer || !feeds.length) return;
    const r = renderer;
    cycleSignal.stopped = true;
    window.setTimeout(() => {
      cycleSignal = { stopped: false };
      cycleTask = runCycle(r, skeleton, feeds, cycleSignal);
    }, 40);
  };

  /**
   * Feed a preset repository directly.
   *
   * A preset names a repository, so there is nothing to ask: the tree mode is the
   * only sensible one. Sharing `consume` meant opening the forge modal and
   * waiting for a click that a preset chip never promised, which made the buttons
   * look dead.
   */
  const feedPreset = async (url: string): Promise<void> => {
    cycleSignal.stopped = true;
    const target = detectTarget(url);
    if (target.kind !== "github" && target.kind !== "gitlab") {
      setUserStatus(`unrecognized preset · ${url}`, "preset");
      return;
    }
    try {
      setUserStatus(`feeding · ${url}`, "preset · repository");
      const vessel = await feedRemote(target, "repository", DEFAULT_JOB_CAP, (p) => {
        const frac = p.total && p.done != null ? ` ${p.done}/${p.total}` : "";
        setUserStatus(`${p.phase}${frac}`, "preset · repository");
      });
      setUserStatus(`suppress → skeleton → grow · ${vessel.meta.label}`, `feeding ${vessel.meta.fed}`);
      await morphTo(vessel);
      setUserStatus(
        `live · ${vessel.meta.label} · ${vessel.meta.files} files · ${vessel.nodes.length} nodes`,
        `${vessel.meta.mode} · ${vessel.meta.fed}`,
      );
      // Remember it so replay has something to cycle over. Only vessels the
      // visitor actually asked for are kept; nothing is fetched speculatively.
      const existing = presets.findIndex((p) => p.meta.fed === vessel.meta.fed);
      if (existing === -1) presets.push(vessel);
      else presets[existing] = vessel;
      if (presets.length > 1) restartCycle(presets);
    } catch (err) {
      setUserStatus(`preset unavailable · ${url}`, String(err).slice(0, 120));
      console.warn("[feed] preset failed", err);
    }
  };

  // Presets are fetched on demand, one at a time.
  //
  // This used to be `await loadPresetVessels(...)` ahead of every listener
  // below: four repositories over a rate-limited network took minutes, and until
  // they finished the intake box, the preset chips, and the replay button had no
  // handlers at all. Making it background-only fixed the dead buttons and then
  // starved the page — 596 files across four repositories left the main thread
  // too busy to answer a WebDriver probe, which is a fair proxy for a visitor
  // trying to type.
  //
  // The portable build induces one vessel on request; the web build now does the
  // same. A preset chip feeds exactly that repository, and the cycle only runs
  // over vessels that have actually been loaded.

  // A user-initiated feed owns the status line. Background preset loading must
  // not overwrite it, or clicking a chip appears to do nothing while four
  // repositories quietly report their own progress over the top.
  let userOwnsStatus = false;
  const setUserStatus = (text: string, note?: string): void => {
    userOwnsStatus = true;
    setStatus(text, note);
  };
  const setBackgroundStatus = (text: string, note?: string): void => {
    if (!userOwnsStatus) setStatus(text, note);
  };

  setBackgroundStatus("presets · feed a repository", "HOS job-cap · on demand");

  setBackgroundStatus("presets · feed a repository", "HOS job-cap · on demand");

  if (renderer) {
    const r = renderer;
    canvas.addEventListener("dblclick", () => r.reset());
  }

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
      cycleSignal.stopped = true;

      if (file) {
        setUserStatus(`reading ${file.name}`, "local file");
        const vessel = await feedFile(file, DEFAULT_JOB_CAP, (p) => setUserStatus(p.phase, "file"));
        setUserStatus(`suppress → skeleton → grow · ${vessel.meta.label}`, `feeding ${vessel.meta.fed}`);
        await morphTo(vessel);
        setUserStatus(
          `live · ${vessel.meta.label} · ${vessel.meta.files} files · ${vessel.nodes.length} nodes`,
          `${vessel.meta.mode} · ${vessel.meta.fed}`,
        );
      } else {
        const target = detectTarget(raw);
        if (target.kind === "unknown") {
          setUserStatus("unrecognized target", "url, github, gitlab, or file");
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

        if (mode === "growth") {
          setUserStatus(`feeding growth · ${raw}`, "first → last");
          const sequence = await feedGrowth(target, DEFAULT_JOB_CAP, (p) => {
            const frac = p.total && p.done != null ? ` ${p.done}/${p.total}` : "";
            setUserStatus(`${p.phase}${frac}`, "growth");
          });
          const growthSignal = { stopped: false };
          if (renderer) await playGrowth(renderer, skeleton, sequence, growthSignal);
          const last = sequence.vessels[sequence.vessels.length - 1];
          setUserStatus(
            `growth complete · ${sequence.label} · ${sequence.commits.length} samples`,
            last ? last.meta.fed : sequence.fed,
          );
        } else {
          setUserStatus(`feeding · ${raw}`, mode);
          const vessel = await feedRemote(target, mode, DEFAULT_JOB_CAP, (p) => {
            const frac = p.total && p.done != null ? ` ${p.done}/${p.total}` : "";
            setUserStatus(`${p.phase}${frac}`, mode);
          });
          setUserStatus(`suppress → skeleton → grow · ${vessel.meta.label}`, `feeding ${vessel.meta.fed}`);
          await morphTo(vessel);
          setUserStatus(
            `live · ${vessel.meta.label} · ${vessel.meta.files} files · ${vessel.nodes.length} nodes`,
            `${vessel.meta.mode} · ${vessel.meta.fed}`,
          );
        }
      }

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
  //
  // `consume` asks a forge URL which mode to use, which opens a modal and waits
  // for a click. That is right for a typed URL — the reader may want the tree,
  // the growth history, or the rendered page — but wrong for a preset chip,
  // which names a repository and nothing else. Routing presets through `consume`
  // left the page sitting on a modal with the status line unchanged, which looks
  // exactly like a broken button. Presets feed the repository directly.
  document.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const url = btn.dataset.preset;
      if (!url) return;
      void feedPreset(url);
    });
  });

  // The render loop only exists when a renderer does. Guarding here keeps the
  // rest of the page — intake, presets, panels — working on a GPU-less machine,
  // which is the common case for a headless check and for some real visitors.
  if (renderer) {
    const r = renderer;
    let last = performance.now();
    let elapsed = 0;
    r.engine.runRenderLoop(() => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;
      r.update(elapsed);
      r.scene.render();
    });
    window.addEventListener("resize", () => r.engine.resize());
  }
  void cycleTask;
}

main().catch((err: unknown) => {
  console.error("[vessel] failed:", err);
  setStatus("renderer unavailable", "renderer unavailable");
});
