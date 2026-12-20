/**
 * The refusal panel: the fail modes actually hit, and the symbols left unbound.
 *
 * The panel exists so a surface that could not be measured says *why* in the
 * same place a measurement would have appeared. An empty panel is rendered as
 * "no refusals" rather than omitted, because an absent panel and a clean panel
 * look identical otherwise.
 */

export interface RefusalQuarter {
  fail_modes: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
  unbound: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
}

/** Render the panel. */
export function renderRefusalPanel(q: RefusalQuarter): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "refusal-panel";

  const title = document.createElement("h3");
  title.textContent = "refusals";
  wrap.append(title);

  const modes = q.fail_modes ?? [];
  const unbound = q.unbound ?? [];

  if (modes.length === 0 && unbound.length === 0) {
    const none = document.createElement("div");
    none.className = "refusal__none";
    none.textContent = "no refusals";
    wrap.append(none);
    return wrap;
  }

  for (const m of modes) {
    const row = document.createElement("div");
    row.className = "refusal__row refusal__row--mode";
    row.dataset.claim = m.claim;

    const name = document.createElement("span");
    name.className = "refusal__name";
    name.textContent = m.claim.replace(/^refusal\./, "");

    const reason = document.createElement("span");
    reason.className = "refusal__reason";
    reason.textContent = m.reason ?? "";

    row.append(name, reason);
    wrap.append(row);
  }

  for (const u of unbound) {
    const row = document.createElement("div");
    row.className = "refusal__row refusal__row--unbound";
    row.dataset.claim = u.claim;

    const name = document.createElement("span");
    name.className = "refusal__name";
    name.textContent = u.claim.replace(/^refusal\.unbound\./, "");

    const reason = document.createElement("span");
    reason.className = "refusal__reason";
    reason.textContent = u.reason ?? "unbound";

    row.append(name, reason);
    wrap.append(row);
  }

  return wrap;
}
