/**
 * The detection panel — a routing panel, not a verdict.
 *
 * Detection measures how much stratified structure a repository presents and
 * routes it to a depth of analysis and a visualization. `VERIFIED` is the
 * deepest route, not a statement that the repository's claims hold. The panel
 * therefore leads with the route, and shows the score and predicates as the
 * evidence for that routing decision.
 *
 * It also shows whether the emitted score matches the weighted sum, because a
 * route chosen from a score that does not follow from its weights is a route
 * chosen from nothing.
 */

export interface DetectQuarter {
  score: number | null;
  class: string | null;
  predicates: Record<string, number>;
  weights: Record<string, number>;
  root: string | null;
  gate_row?: { claim: string; value: number | null; evidence: string; reason: string | null };
}

/** The route depth a class implies. Mirrors `Class::route_depth` in Rust. */
export function routeDepth(cls: string | null): number {
  switch (cls) {
    case "VERIFIED":
      return 4;
    case "STRATIFIED":
      return 3;
    case "STRUCTURAL":
      return 2;
    case "PARTIAL":
      return 1;
    default:
      return 0;
  }
}

/** The analysis a route enables. Mirrors `Class::route_label` in Rust. */
export function routeLabel(cls: string | null): string {
  switch (cls) {
    case "VERIFIED":
      return "full instrument";
    case "STRATIFIED":
      return "proof attempt";
    case "STRUCTURAL":
      return "layer walk";
    case "PARTIAL":
      return "surface scan";
    default:
      return "no route";
  }
}

/** `score(S) = sum_i w_i p_i`, recomputed. */
export function recomputeScore(q: DetectQuarter): number {
  let total = 0;
  for (const [name, weight] of Object.entries(q.weights ?? {})) {
    total += weight * (q.predicates?.[name] ?? 0);
  }
  return total;
}

/** True when the emitted score agrees with the weights. */
export function scoreMatchesWeights(q: DetectQuarter): boolean {
  if (q.score === null || q.score === undefined) return false;
  return Math.abs(q.score - recomputeScore(q)) < 1e-6;
}

/** Render the panel. */
export function renderDetectPanel(q: DetectQuarter): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "detect-panel";

  const title = document.createElement("h3");
  title.textContent = "detection";
  wrap.append(title);

  if (q.score === null || q.score === undefined) {
    const refusal = document.createElement("div");
    refusal.className = "detect__refusal";
    refusal.textContent = q.gate_row?.reason ?? "darkfiniyn binary unavailable";
    wrap.append(refusal);
    return wrap;
  }

  // The route is the claim. The class and score are the evidence for it.
  const route = document.createElement("div");
  route.className = "detect__route";

  const depth = document.createElement("span");
  depth.className = "detect__depth";
  depth.textContent = `depth ${routeDepth(q.class)}`;

  const label = document.createElement("span");
  label.className = "detect__label";
  label.textContent = routeLabel(q.class);

  route.append(depth, label);
  wrap.append(route);

  const head = document.createElement("div");
  head.className = "detect__head";

  const cls = document.createElement("span");
  cls.className = "detect__class";
  cls.textContent = q.class ?? "?";

  const score = document.createElement("span");
  score.className = "detect__score";
  score.textContent = `score ${q.score.toFixed(3)}`;

  const consistent = document.createElement("span");
  consistent.className = scoreMatchesWeights(q) ? "detect__ok" : "detect__mismatch";
  consistent.textContent = scoreMatchesWeights(q) ? "weights consistent" : "score ≠ Σ w·p";

  head.append(cls, score, consistent);
  wrap.append(head);

  const note = document.createElement("div");
  note.className = "detect__note";
  note.textContent = "route only — detection does not verify the repository's claims";
  wrap.append(note);

  const table = document.createElement("div");
  table.className = "detect__predicates";
  for (const [name, p] of Object.entries(q.predicates ?? {})) {
    const row = document.createElement("div");
    row.className = "detect__pred";
    const w = q.weights?.[name] ?? 0;
    row.textContent = `${name}: ${p} × ${w} = ${(p * w).toFixed(3)}`;
    table.append(row);
  }
  wrap.append(table);

  return wrap;
}
