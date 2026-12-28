/**
 * The twin channel panel.
 *
 * The decoder and encoder are one object with two directions, and this panel
 * runs that object in the page rather than printing constants that describe it.
 * Every row is the result of an actual `encode(decode(b)) == b` and
 * `decode(encode(i)) == i` on this visitor's machine, which is what makes the
 * hosted build's claim the same claim the portable build makes.
 *
 * A row that fails either direction still renders, marked as a refusal. A
 * channel that silently drops its failures is not evidence of a channel.
 */

import { proveForms, type TwinFormProof } from "./twin";

export interface TwinForm {
  name: string;
  bytes: string;
  evidence: string;
}

export interface TwinQuarter {
  forms: TwinForm[];
  rows: Array<{ claim: string; value: number | null; evidence: string; reason: string | null }>;
}

/** Render the panel. */
export function renderTwinPanel(q: TwinQuarter): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "twin-panel";

  const title = document.createElement("h3");
  title.textContent = "twin channel";
  wrap.append(title);

  const proofs: TwinFormProof[] = proveForms();
  const closed = proofs.filter((p) => p.forward && p.reverse).length;

  const note = document.createElement("div");
  note.className = "twin__note";
  note.textContent = `${closed}/${proofs.length} forms close both directions in this browser`;
  wrap.append(note);

  for (const p of proofs) {
    const ok = p.forward && p.reverse;
    const row = document.createElement("div");
    row.className = ok ? "twin__row twin__row--measured" : "twin__row twin__row--refusal";
    row.dataset.form = p.name;
    row.dataset.forward = String(p.forward);
    row.dataset.reverse = String(p.reverse);

    const name = document.createElement("span");
    name.className = "twin__name";
    name.textContent = p.name;

    const bytes = document.createElement("code");
    bytes.className = "twin__bytes";
    bytes.textContent = p.bytes;

    const mark = document.createElement("span");
    mark.className = "twin__mark";
    mark.textContent = ok ? "⟷" : "✕";
    if (p.reason) mark.title = p.reason;

    const text = document.createElement("code");
    text.className = "twin__text";
    text.textContent = p.disassembly;

    row.append(name, bytes, mark, text);
    wrap.append(row);
  }

  // The bundle may carry forms this module does not admit. Showing them as
  // demo rows keeps the target shape visible without claiming they ran.
  const known = new Set(proofs.map((p) => p.name));
  for (const f of q.forms ?? []) {
    if (known.has(f.name)) continue;
    const row = document.createElement("div");
    row.className = "twin__row twin__row--demo";
    row.dataset.form = f.name;

    const name = document.createElement("span");
    name.className = "twin__name";
    name.textContent = f.name;

    const bytes = document.createElement("code");
    bytes.className = "twin__bytes";
    bytes.textContent = f.bytes;

    const mark = document.createElement("span");
    mark.className = "twin__mark";
    mark.textContent = "demo";

    row.append(name, bytes, mark);
    wrap.append(row);
  }

  return wrap;
}
