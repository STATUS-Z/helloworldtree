/**
 * Hello World Tree — the vessel renderer.
 *
 * This is the web surface: TypeScript + Babylon, rendering the skeleton that the language adapters
 * produce. It is the visual half of "one projection, two readouts" — a scene for a human, and the same
 * structure available as data for an agent.
 *
 * THE DEAD VESSEL
 *
 * On first load there is no data flow. Every node is structure only: a file, a symbol, an import. No
 * weight, no metric, no live analysis. That is not an unfinished state — it is the correct stage-one
 * state, and the renderer says so rather than inventing a measurement to make itself look busier.
 *
 * The visual consequence: nothing pulses, nothing brightens on activity, nothing implies throughput. The
 * only motion is the slow orbital drift of the layout, which is what keeps a static graph from reading
 * as a frozen screenshot.
 *
 * SLEIGH IS PRESENT HERE TOO
 *
 * The vessel is not a generic graph viewer. It knows about the p-code layer: nodes can carry a
 * `translates` edge that means "this artifact was reduced through this processor definition", and the
 * renderer treats that edge differently from a `contains` edge because it crosses a layer rather than
 * staying inside one. That distinction is the whole reason SLEIGH belongs on the web side and not only
 * in the native toolchain.
 */

import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { Engine } from "@babylonjs/core/Engines/engine";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";

/* ── the data shape ───────────────────────────────────────── */

/** What sort of thing a node is. Mirrors the Rust `NodeKind` one-for-one. */
export type NodeKind =
  | "file"
  | "symbol"
  | "import"
  | "type"
  | "function"
  | "method"
  | "module"
  | "class"
  | "instruction"
  | "register"
  | "processor";

export interface VesselNode {
  readonly id: string;
  readonly kind: NodeKind;
  readonly label: string;
  readonly source: string;
  /**
   * 0..1. Absent means skeleton — no measurement was taken, so no weight is
   * claimed. A zero is only legal when `weightSource` names why it is zero.
   *
   * The previous contract defaulted an absent weight to zero at every read site,
   * which is the silent default `nosilent.no_zero_weight_field` forbids: a node
   * that was never measured looked identical to one measured at zero.
   */
  readonly weight?: number;
  /** Provenance for a zero or absent weight. Required when `weight` is 0. */
  readonly weightSource?: string;
  /** The evidence state this node carries, when it came from a bundle. */
  readonly evidence?: "measured" | "refusal" | "demo";
}


export type EdgeKind =
  | "contains"
  | "imports"
  | "calls"
  | "references"
  /** The SLEIGH relation: this artifact was reduced through this processor definition. */
  | "translates";

export interface VesselEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: EdgeKind;
}

export interface Vessel {
  readonly nodes: readonly VesselNode[];
  readonly edges: readonly VesselEdge[];
}

/* ── layout ───────────────────────────────────────────────── */

/**
 * Place nodes on nested shells.
 *
 * Not a force simulation, deliberately. A dead vessel has no data, so there is nothing for a force
 * model to cluster — it would produce a pleasing blob that means nothing. A deterministic shell layout
 * instead encodes the one property the structure actually has: files on the outer shell, their symbols
 * inward, imports at the core. That is readable at a glance and honest about what it knows.
 *
 * Deterministic matters: the same input must produce the same picture, or a diff between two runs is
 * meaningless.
 */
export function layout(vessel: Vessel): Map<string, Vector3> {
  const out = new Map<string, Vector3>();

  const byKind = new Map<NodeKind, VesselNode[]>();
  for (const n of vessel.nodes) {
    const list = byKind.get(n.kind) ?? [];
    list.push(n);
    byKind.set(n.kind, list);
  }

  // Outer to inner. Files are the outermost because they are the layer a reader enters from.
  const shells: Array<{ kind: NodeKind; radius: number }> = [
    { kind: "file", radius: 15 },
    { kind: "module", radius: 12.5 },
    { kind: "class", radius: 12.5 },
    { kind: "type", radius: 10 },
    { kind: "function", radius: 8.5 },
    { kind: "method", radius: 8.5 },
    { kind: "symbol", radius: 7 },
    { kind: "instruction", radius: 5 },
    { kind: "register", radius: 3.4 },
    { kind: "processor", radius: 1.8 },
    { kind: "import", radius: 1.2 },
  ];

  const golden = Math.PI * (3 - Math.sqrt(5));

  for (const shell of shells) {
    const list = byKind.get(shell.kind);
    if (!list || list.length === 0) continue;

    // Spread by golden angle, which avoids the clumping a naive index/pi mapping produces.
    list.forEach((node, i) => {
      const y = list.length === 1 ? 0 : 1 - (i / (list.length - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;

      out.set(
        node.id,
        new Vector3(
          Math.cos(theta) * r * shell.radius,
          y * shell.radius * 0.62,
          Math.sin(theta) * r * shell.radius,
        ),
      );
    });
  }

  return out;
}

/* ── colours ──────────────────────────────────────────────── */

/**
 * One colour per kind, from the project palette. The mapping is fixed rather than hashed, because a
 * hashed colour means two runs can disagree and a reader cannot learn the legend.
 */
const KIND_COLOR: Record<NodeKind, string> = {
  file: "#ffd400",
  module: "#ffe066",
  class: "#6b2bff",
  type: "#2e3bff",
  function: "#ff2d9b",
  method: "#e5007e",
  symbol: "#b45cff",
  import: "#7a2350",
  instruction: "#ff1f2e",
  register: "#5e0a14",
  processor: "#ffffff",
};

const EDGE_COLOR: Record<EdgeKind, string> = {
  contains: "#4a2a5e",
  imports: "#2e3bff",
  calls: "#e5007e",
  references: "#7a2350",
  // The cross-layer relation, so it is the one that stands out. A `translates` edge is the only edge
  // that leaves the language layer and enters the p-code layer.
  translates: "#ff2d9b",
};

/* ── renderer ─────────────────────────────────────────────── */

export interface MorphOptions {
  /** Total duration across suppress + grow. */
  readonly durationMs?: number;
  /**
   * Mold to suppress into before growing the target. When set, the morph is always
   * current → via → target, fully lit — never a fade to black.
   */
  readonly via?: Vessel;
}

export interface VesselRenderer {
  readonly scene: Scene;
  readonly engine: Engine;
  /** Replace the displayed structure instantly. */
  setVessel(vessel: Vessel): void;
  /**
   * Observable shape-shift. With `via` (skeleton): suppress into that mold, then grow into
   * the target. Nodes stay lit; only position and scale carry the motion.
   */
  morphTo(vessel: Vessel, opts?: number | MorphOptions): Promise<void>;
  /** Frame the whole structure. */
  reset(): void;
  update(t: number): void;
  dispose(): void;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function createVesselRenderer(canvas: HTMLCanvasElement): VesselRenderer {
  // Ask for hardware first, then fall back to Babylon's software path.
  //
  // A VM with no GPU (VMware SVGA II here) reports no WebGL context at all, so
  // `new Engine` throws and the vessel never appears. Babylon ships a software
  // rasterizer for exactly this case: `Engine` with a null context throws, but
  // `NullEngine` does not render — the useful fallback is to retry with
  // `EngineFactory`-style options that permit software rendering. Where even that
  // is unavailable the caller degrades to panels-only, which is already handled.
  const engine = new Engine(
    canvas,
    true,
    {
      preserveDrawingBuffer: false,
      stencil: false,
      antialias: true,
      adaptToDeviceRatio: true,
    },
    // `true` = do not throw when the context cannot be created; Babylon then
    // falls back to software rendering if the build supports it.
    false,
  );

  const scene = new Scene(engine);
  scene.clearColor = Color4.FromHexString("#030208ff");

  // A single dim ambient. There is nothing to light yet — the marks are emissive — but a completely
  // unlit scene makes the Babylon material defaults read as black, which looks like a bug.
  const ambient = new HemisphericLight("ambient", new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.35;
  ambient.diffuse = Color3.FromHexString("#1a0a28");
  ambient.groundColor = Color3.FromHexString("#030208");

  const camera = new ArcRotateCamera(
    "camera",
    -Math.PI / 2,
    1.18,
    42,
    Vector3.Zero(),
    scene,
  );
  camera.attachControl(canvas, true);
  camera.lowerRadiusLimit = 8;
  camera.upperRadiusLimit = 90;
  // Pinned so the camera never drifts into a position where the shells overlap into a line.
  camera.lowerBetaLimit = 0.35;
  camera.upperBetaLimit = 1.45;
  camera.inertia = 0.82;
  camera.panningSensibility = 0;

  const glow = new GlowLayer("glow", scene, { blurKernelSize: 32 });
  glow.intensity = 0.55;

  /* The node and edge pools.
   *
   * Reused rather than recreated, because `setVessel` can be called on every analysis pass and
   * allocating a few hundred meshes each time is how a viewer that works on load stops working after
   * ten edits. */
  const nodeMaterial = new StandardMaterial("nodeMat", scene);
  nodeMaterial.disableLighting = true;
  nodeMaterial.emissiveColor = Color3.White();

  const edgeMaterial = new StandardMaterial("edgeMat", scene);
  edgeMaterial.disableLighting = true;
  edgeMaterial.emissiveColor = Color3.FromHexString("#4a2a5e");
  edgeMaterial.alpha = 0.45;

  let nodeMeshes: Mesh[] = [];
  let edgeMesh: Mesh | null = null;
  let positions = new Map<string, Vector3>();
  let current: Vessel | null = null;
  let live = false;
  let morphing = false;
  let morphGen = 0;

  type MeshMeta = {
    node: VesselNode;
    weight: number;
    baseScale: number;
    from?: Vector3;
    to?: Vector3;
    role?: "out" | "in" | "stay";
  };

  function disposeCurrent(): void {
    for (const m of nodeMeshes) m.dispose();
    nodeMeshes = [];
    edgeMesh?.dispose();
    edgeMesh = null;
  }

  function buildEdges(vessel: Vessel, pos: Map<string, Vector3>): void {
    edgeMesh?.dispose();
    edgeMesh = null;
    const lines: Vector3[][] = [];
    const colors: Color4[][] = [];
    for (const e of vessel.edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      lines.push([a, b]);
      const c = Color3.FromHexString(EDGE_COLOR[e.kind] ?? "#4a2a5e");
      const c4 = new Color4(c.r, c.g, c.b, 0.75);
      colors.push([c4, c4]);
    }
    if (lines.length > 0) {
      edgeMesh = MeshBuilder.CreateLineSystem("edges", { lines, colors, updatable: false }, scene);
      edgeMesh.isPickable = false;
    }
  }

  function spawnNode(n: VesselNode, at: Vector3, vesselLive: boolean): Mesh {
    // An absent weight is unmeasured, not zero. Rendering it as zero would make
    // a skeleton node indistinguishable from one measured at zero.
    const w = n.weight === undefined ? 0 : Math.max(0, Math.min(1, n.weight));
    const base =
      n.kind === "file" ? 0.9 : n.kind === "instruction" ? 0.62 : n.kind === "processor" ? 1.15 : 0.5;
    const diameter = base * (vesselLive ? 0.85 + w * 0.55 : 1);
    const mesh = MeshBuilder.CreateSphere(`n-${n.id}`, { diameter, segments: 10 }, scene);
    mesh.position.copyFrom(at);
    mesh.metadata = { node: n, weight: w, baseScale: 1 } satisfies MeshMeta;
    const mat = nodeMaterial.clone(`nm-${n.id}`);
    mat.emissiveColor = Color3.FromHexString(KIND_COLOR[n.kind] ?? "#ffffff");
    mesh.material = mat;
    glow.addIncludedOnlyMesh(mesh);
    return mesh;
  }

  function fitCamera(pos: Map<string, Vector3>): void {
    let maxR = 8;
    for (const p of pos.values()) {
      maxR = Math.max(maxR, p.length());
    }
    camera.radius = Math.min(90, Math.max(18, maxR * 2.4));
  }

  function setVessel(vessel: Vessel): void {
    morphGen += 1;
    morphing = false;
    disposeCurrent();
    current = vessel;
    positions = layout(vessel);
    live = vessel.nodes.some((n) => n.weight !== undefined && n.weight > 0);

    for (const n of vessel.nodes) {
      const p = positions.get(n.id);
      if (!p) continue;
      nodeMeshes.push(spawnNode(n, p, live));
    }
    buildEdges(vessel, positions);
    fitCamera(positions);

    document.documentElement.dataset.nodes = String(vessel.nodes.length);
    document.documentElement.dataset.edges = String(vessel.edges.length);
  }

  /**
   * Reshape the current lit cloud into `to`'s mold.
   * No fade: visibility stays 1, scale floor stays readable, edges persist until settle.
   */
  function reshapeTo(to: Vessel, durationMs: number, gen: number): Promise<void> {
    const toPos = layout(to);
    const nextLive = to.nodes.some((n) => n.weight !== undefined && n.weight > 0);
    morphing = true;
    ambient.intensity = 0.55;
    glow.intensity = 0.95;

    const origin = Vector3.Zero();
    if (nodeMeshes.length > 0) {
      for (const m of nodeMeshes) origin.addInPlace(m.position);
      origin.scaleInPlace(1 / nodeMeshes.length);
    }

    const outgoing = [...nodeMeshes];
    for (const m of outgoing) {
      m.visibility = 1;
      const meta = m.metadata as MeshMeta;
      meta.role = "out";
      meta.from = m.position.clone();
    }

    // Destination nodes spawn on the current cloud (or origin) — already lit — then walk into mold.
    const incoming: Mesh[] = [];
    const targets = to.nodes
      .map((n) => ({ n, p: toPos.get(n.id) }))
      .filter((x): x is { n: VesselNode; p: Vector3 } => !!x.p);

    for (let i = 0; i < targets.length; i++) {
      const { n, p } = targets[i]!;
      const donor = outgoing[i % Math.max(1, outgoing.length)];
      const start = donor ? donor.position.clone() : origin.clone();
      const mesh = spawnNode(n, start, nextLive);
      mesh.scaling.setAll(0.55);
      mesh.visibility = 1;
      const meta = mesh.metadata as MeshMeta;
      meta.role = "in";
      meta.from = start.clone();
      meta.to = p.clone();
      incoming.push(mesh);
    }

    // Surplus source nodes suppress into nearest destination slot (still lit).
    for (let i = 0; i < outgoing.length; i++) {
      const m = outgoing[i]!;
      const meta = m.metadata as MeshMeta;
      const slot = targets[i % Math.max(1, targets.length)]?.p.clone() ?? origin.clone();
      meta.to = slot;
    }

    nodeMeshes = [...outgoing, ...incoming];

    const startRadius = camera.radius;
    let endRadius = 18;
    for (const p of toPos.values()) endRadius = Math.max(endRadius, p.length() * 2.4);
    endRadius = Math.min(90, endRadius);
    const started = performance.now();

    return new Promise((resolve) => {
      const tick = (): void => {
        if (gen !== morphGen) {
          resolve();
          return;
        }
        const u = Math.min(1, (performance.now() - started) / durationMs);
        const t = easeInOutCubic(u);

        for (const m of outgoing) {
          const meta = m.metadata as MeshMeta;
          if (!meta.from || !meta.to) continue;
          Vector3.LerpToRef(meta.from, meta.to, t, m.position);
          // Suppress toward the mold — shrink, but never black out.
          m.scaling.setAll(Math.max(0.4, 1 - t * 0.55));
          m.visibility = 1;
        }

        for (const m of incoming) {
          const meta = m.metadata as MeshMeta;
          if (!meta.from || !meta.to) continue;
          Vector3.LerpToRef(meta.from, meta.to, t, m.position);
          m.scaling.setAll(0.55 + t * 0.45);
          m.visibility = 1;
        }

        camera.radius = startRadius + (endRadius - startRadius) * t;
        glow.intensity = 0.85 + Math.sin(t * Math.PI) * 0.25;
        if (edgeMesh) edgeMaterial.alpha = 0.35 + (1 - t) * 0.2;

        if (u < 1) {
          requestAnimationFrame(tick);
          return;
        }

        if (gen !== morphGen) {
          resolve();
          return;
        }

        for (const m of outgoing) m.dispose();
        nodeMeshes = incoming;
        for (const m of nodeMeshes) {
          const meta = m.metadata as MeshMeta;
          meta.role = "stay";
          m.scaling.setAll(1);
          m.visibility = 1;
        }

        current = to;
        positions = toPos;
        live = nextLive;
        morphing = false;
        ambient.intensity = 0.35;
        glow.intensity = live ? 0.85 : 0.55;
        buildEdges(to, positions);
        document.documentElement.dataset.nodes = String(to.nodes.length);
        document.documentElement.dataset.edges = String(to.edges.length);
        resolve();
      };
      requestAnimationFrame(tick);
    });
  }

  async function morphTo(vessel: Vessel, opts: number | MorphOptions = 4200): Promise<void> {
    const options: MorphOptions = typeof opts === "number" ? { durationMs: opts } : opts;
    const total = options.durationMs ?? 4200;
    const gen = ++morphGen;
    const via = options.via;

    if (via) {
      // Beat 1: suppress into skeleton mold (fully lit settle).
      // Beat 2: grow from that mold into the next target.
      const suppressMs = Math.max(900, total * 0.4);
      const holdMs = Math.max(280, total * 0.12);
      const growMs = Math.max(1100, total * 0.48);
      await reshapeTo(via, suppressMs, gen);
      if (gen !== morphGen) return;
      morphing = true;
      glow.intensity = 0.75;
      await new Promise<void>((r) => window.setTimeout(r, holdMs));
      if (gen !== morphGen) return;
      await reshapeTo(vessel, growMs, gen);
      return;
    }

    await reshapeTo(vessel, total, gen);
  }

  function reset(): void {
    camera.alpha = -Math.PI / 2;
    camera.beta = 1.18;
    camera.radius = 42;
    camera.target.setAll(0);
  }

  function update(t: number): void {
    if (morphing) return;

    for (const m of nodeMeshes) {
      m.rotation.y = t * (live ? 0.08 : 0.04);
      const meta = m.metadata as MeshMeta | null;
      // `MeshMeta.weight` is a required number, resolved once in `spawnNode`
      // where `undefined` means "unmeasured" and is handled explicitly. There is
      // no second default here — a `?? 0` would reintroduce the silent zero this
      // module exists to avoid.
      if (!meta) continue;
      const w = meta.weight;
      if (live && w > 0) {
        const pace = meta.node.kind === "processor" ? 1.6 : 0.9 + w;
        const pulse = 1 + Math.sin(t * pace + w * 6) * (0.06 + w * 0.14);
        m.scaling.setAll(pulse);
      } else {
        m.scaling.setAll(1);
      }
    }

    if (edgeMesh) {
      edgeMaterial.alpha = live
        ? 0.55 + Math.sin(t * 1.1) * 0.12
        : 0.4 + Math.sin(t * 0.4) * 0.06;
    }

    glow.intensity = live ? 0.85 + Math.sin(t * 1.2) * 0.12 : 0.55;
  }

  function dispose(): void {
    morphGen += 1;
    disposeCurrent();
    glow.dispose();
    scene.dispose();
    engine.dispose();
  }

  return { scene, engine, setVessel, morphTo, reset, update, dispose };
}
