/**
 * The monoid panel: closure, associativity, and the two content operators.
 *
 * `C` is additive and order-insensitive; `O` holds only when the identity is the
 * sole fixer of the state. Both are checks, not assumptions — a panel that
 * printed "monoid OK" without a check behind it would be decoration.
 */

export interface MonoidQuarter {
  closure_ok: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  assoc_ok: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  c_aggregate: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  o_opacity: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
}

type Row = MonoidQuarter["closure_ok"][number];

/** A row reads as a pass when its value is 1, or as a refusal when it carries one. */
function state(row: Row | undefined): { label: string; cls: string } {
  if (!row) return { label: "absent", cls: "monoid--absent" };
  if (row.evidence === "refusal") return { label: row.reason ?? "refused", cls: "monoid--refusal" };
  if (row.value === null) return { label: "—", cls: "monoid--absent" };
  return {
    label: row.value === 1 ? "holds" : String(row.value),
    cls: row.value === 1 ? "monoid--ok" : "monoid--fail",
  };
}

/** Render the panel. */
export function renderMonoidPanel(q: MonoidQuarter): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "monoid-panel";

  const items: Array<[string, Row | undefined]> = [
    ["closure", (q.closure_ok ?? [])[0]],
    ["associativity", (q.assoc_ok ?? [])[0]],
    ["Γ aggregate", (q.c_aggregate ?? [])[0]],
    ["O opacity", (q.o_opacity ?? [])[0]],
  ];

  for (const [label, row] of items) {
    const el = document.createElement("div");
    const s = state(row);
    el.className = `monoid__row ${s.cls}`;
    el.dataset.field = label;

    const name = document.createElement("span");
    name.className = "monoid__name";
    name.textContent = label;

    const value = document.createElement("span");
    value.className = "monoid__value";
    value.textContent = s.label;

    el.append(name, value);
    wrap.append(el);
  }

  return wrap;
}
