/**
 * The attractor panel.
 *
 * Shows the iterate count, whether it converged, and whether the vessel is dead.
 * A non-converged attractor renders as a refusal, not as a large iterate count:
 * the count alone would look like progress when it is the opposite.
 */

export interface AttractorQuarter {
  iterates: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  fixed_point: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  converged: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  dead: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  activity: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
}

/** Render the panel. */
export function renderAttractorPanel(q: AttractorQuarter): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "attractor-panel";

  const title = document.createElement("h3");
  title.textContent = "attractor";
  wrap.append(title);

  const it = (q.iterates ?? [])[0];
  if (!it || it.value === null) {
    const refusal = document.createElement("div");
    refusal.className = "attractor__refusal";
    refusal.textContent = it?.reason ?? "attractor did not converge";
    wrap.append(refusal);
    return wrap;
  }

  const stats = document.createElement("div");
  stats.className = "attractor__stats";

  const cells: Array<[string, string]> = [
    ["iterates", String(it.value)],
    ["converged", String((q.converged ?? [])[0]?.value ?? "?")],
    ["dead", String((q.dead ?? [])[0]?.value ?? "?")],
    ["activity", String((q.activity ?? [])[0]?.value ?? "?")],
  ];

  for (const [label, value] of cells) {
    const cell = document.createElement("div");
    cell.className = "attractor__cell";
    cell.dataset.field = label;

    const l = document.createElement("span");
    l.className = "attractor__label";
    l.textContent = label;

    const v = document.createElement("span");
    v.className = "attractor__value";
    v.textContent = value;

    cell.append(l, v);
    stats.append(cell);
  }

  wrap.append(stats);
  return wrap;
}
