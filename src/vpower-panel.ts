/**
 * The v-power panel.
 *
 * Two states, and the panel must never blur them:
 *   - measured counters, with the draw still refused (the local side is real,
 *     the draw side does not exist)
 *   - no counters at all, with the refusal string
 *
 * An empty counter grid is rendered deliberately, labeled "no counters: draw
 * not claimed", so the absence is visible rather than hidden behind a dash.
 */

export interface Counters {
  ipc: number;
  mpki: number;
  bw_gbps: number;
  cycles: number;
}

export interface MeterQuarter {
  counters: Counters | null;
  draw_claimed: boolean;
  rows: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
}

/** The refusal reason carried by the meter rows. */
export function refusalReason(meter: MeterQuarter): string | null {
  const row = meter.rows.find((r) => r.claim.endsWith("vpower.draw"));
  return row?.reason ?? null;
}

/** Render the panel. */
export function renderVpowerPanel(meter: MeterQuarter): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "vpower-panel";

  const title = document.createElement("h3");
  title.textContent = "v-power";
  wrap.append(title);

  const grid = document.createElement("div");
  grid.className = "vpower__grid";

  if (meter.counters) {
    for (const [key, value] of Object.entries(meter.counters)) {
      const cell = document.createElement("div");
      cell.className = "vpower__cell";
      cell.dataset.counter = key;

      const label = document.createElement("span");
      label.className = "vpower__label";
      label.textContent = key;

      const val = document.createElement("span");
      val.className = "vpower__value";
      val.textContent = String(value);

      cell.append(label, val);
      grid.append(cell);
    }
  } else {
    // The absence is the message.
    const empty = document.createElement("div");
    empty.className = "vpower__empty";
    empty.textContent = "no counters: draw not claimed";
    grid.append(empty);
  }

  wrap.append(grid);

  const reason = refusalReason(meter);
  if (reason) {
    const refusal = document.createElement("div");
    refusal.className = "vpower__refusal";
    refusal.textContent = reason;
    wrap.append(refusal);
  }

  if (meter.draw_claimed) {
    const claimed = document.createElement("div");
    claimed.className = "vpower__claimed";
    claimed.textContent = "draw claimed";
    wrap.append(claimed);
  }

  return wrap;
}
