/**
 * The reconstruction panel.
 *
 * Shows the observed edges, the generated edges, and the superstate quotient.
 * The generated edges are visually distinct because they are inferred from
 * choices rather than read from the artifact.
 */

export interface ReconstructQuarter {
  e_obs: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  e_gen: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  superstates: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
}

/** Render the panel. */
export function renderReconstructPanel(q: ReconstructQuarter): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "reconstruct-panel";

  const title = document.createElement("h3");
  title.textContent = "reconstruction";
  wrap.append(title);

  const section = (label: string, rows: ReconstructQuarter["e_obs"], cls: string) => {
    const box = document.createElement("div");
    box.className = `reconstruct__section reconstruct__section--${cls}`;

    const heading = document.createElement("div");
    heading.className = "reconstruct__heading";
    heading.textContent = `${label} (${rows.length})`;

    box.append(heading);
    if (rows.length === 0) {
      const empty = document.createElement("div");
      empty.className = "reconstruct__empty";
      empty.textContent = "none";
      box.append(empty);
    }
    wrap.append(box);
  };

  section("observed edges", q.e_obs ?? [], "obs");
  section("generated edges", q.e_gen ?? [], "gen");
  section("superstates", q.superstates ?? [], "super");

  return wrap;
}
