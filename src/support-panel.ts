/**
 * The support panel.
 *
 * Shows the route rows the Rust support surface produced: one row per detected
 * target, each either measured at a route depth or refused by name. The
 * coverage counters sit underneath, because the interesting number is not how
 * many targets were detected but how many of the 89 the registry knows about
 * this corpus actually reached.
 *
 * A refusal is rendered as a refusal, never as a zero. `support.route.native-binary`
 * refusing on a page that has no native binary is a true statement about the
 * corpus; showing `0` there would say the same thing while hiding that the
 * provider was consulted and declined.
 */

export interface SupportRow {
  claim: string;
  value: number | null;
  evidence: string;
  reason: string | null;
}

export interface SupportCatalogueEntry {
  id: string;
  catalogue: string;
}

export interface SupportQuarter {
  rows?: SupportRow[];
  coverage?: SupportRow[];
  registry?: SupportRow[];
  /** What a deep engine would return. Never counted as support. */
  catalogue?: SupportCatalogueEntry[];
}

/** `support.route.native-binary` → `native-binary`. */
function shortClaim(claim: string): string {
  return claim.replace(/^support\.(route|coverage|registry)\./, "");
}

/** Render the panel, or null when the bundle carries no support quarter. */
export function renderSupportPanel(q: SupportQuarter): HTMLElement | null {
  const rows = q.rows ?? [];
  const coverage = q.coverage ?? [];
  if (rows.length === 0 && coverage.length === 0) return null;

  const wrap = document.createElement("div");
  wrap.className = "support-panel";

  const title = document.createElement("h3");
  title.textContent = "support";
  wrap.append(title);

  const measured = rows.filter((r) => r.evidence === "measured").length;
  const refused = rows.filter((r) => r.evidence === "refusal").length;

  const note = document.createElement("div");
  note.className = "support__note";
  note.textContent =
    `${rows.length} target${rows.length === 1 ? "" : "s"} · ` +
    `${measured} routed · ${refused} refused`;
  wrap.append(note);

  for (const r of rows) {
    const isRefusal = r.evidence === "refusal";
    const row = document.createElement("div");
    row.className = isRefusal
      ? "support__row support__row--refusal"
      : "support__row support__row--measured";
    row.dataset.claim = r.claim;
    row.dataset.evidence = r.evidence;

    const name = document.createElement("span");
    name.className = "support__name";
    name.textContent = shortClaim(r.claim);

    const depth = document.createElement("span");
    depth.className = "support__depth";
    // A measured row carries its route depth; a refusal carries the reason.
    depth.textContent =
      r.value !== null && !isRefusal ? `depth ${r.value}` : (r.reason ?? "refused");
    if (r.reason) depth.title = r.reason;

    row.append(name, depth);
    wrap.append(row);
  }

  // The catalogue is what a deep engine would return, and it is not what
  // happened. It sits behind a disclosure so a reader can see the target's
  // intended depth without mistaking it for a measurement.
  const catalogue = q.catalogue ?? [];
  if (catalogue.length > 0) {
    const det = document.createElement("details");
    det.className = "support__catalogue";
    const sum = document.createElement("summary");
    sum.textContent = `catalogue · ${catalogue.length} target(s), not measured`;
    det.append(sum);
    for (const c of catalogue) {
      const line = document.createElement("div");
      line.className = "support__cat-row";
      line.textContent = `${c.id} — ${c.catalogue}`;
      det.append(line);
    }
    wrap.append(det);
  }

  // Coverage: detected out of registry is the number that says how much of the
  // table this corpus actually touched.
  const byClaim = new Map(coverage.map((c) => [c.claim, c.value]));
  const detected = byClaim.get("support.coverage.detected");
  const registry = byClaim.get("support.coverage.registry");
  if (detected != null && registry != null) {
    const cov = document.createElement("div");
    cov.className = "support__coverage";
    cov.textContent = `coverage · ${detected} of ${registry} known targets`;
    wrap.append(cov);
  }

  return wrap;
}
