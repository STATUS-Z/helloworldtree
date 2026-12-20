/**
 * Gate rendering: the three evidence treatments.
 *
 * Measured is solid. Refusal is dashed. Demo is hatched and watermarked. The
 * distinction is the whole point — a viewer must be able to tell a measurement
 * from an example at a glance, without reading a label.
 */

export type Evidence = "measured" | "refusal" | "demo";

export interface GateRow {
  claim: string;
  value: number | null;
  evidence: Evidence;
  reason: string | null;
}

/** The CSS class for a row's evidence state. */
export function evidenceClass(ev: Evidence): string {
  switch (ev) {
    case "measured":
      return "row row--measured";
    case "refusal":
      return "row row--refusal";
    case "demo":
      return "row row--demo";
    default:
      return "row row--refusal";
  }
}

/** A row is admissible when measured with a value, or refused with a reason. */
export function admissible(row: GateRow): boolean {
  if (row.evidence === "measured") return row.value !== null;
  if (row.evidence === "refusal") return !!row.reason;
  return false;
}

/** The display value: a number, or the refusal reason, or a dash. */
export function displayValue(row: GateRow): string {
  if (row.value !== null) return String(row.value);
  if (row.reason) return row.reason;
  return "—";
}

/** Render one row as a DOM node. */
export function renderRow(row: GateRow): HTMLElement {
  const el = document.createElement("div");
  el.className = evidenceClass(row.evidence);
  el.dataset.evidence = row.evidence;

  const claim = document.createElement("span");
  claim.className = "row__claim";
  claim.textContent = row.claim;

  const value = document.createElement("span");
  value.className = "row__value";
  value.textContent = displayValue(row);

  el.append(claim, value);

  if (row.evidence === "demo") {
    const mark = document.createElement("span");
    mark.className = "row__demo-mark";
    mark.textContent = "demo";
    el.append(mark);
  }

  return el;
}

/** Render a whole table. */
export function renderGateTable(rows: GateRow[]): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "gate-table";
  for (const r of rows) wrap.append(renderRow(r));
  return wrap;
}
