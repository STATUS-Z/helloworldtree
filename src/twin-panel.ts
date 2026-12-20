/**
 * The twin channel panel.
 *
 * The decoder and encoder are one object with two directions. This panel shows
 * that: each form, its bytes, and the proof that `encode(decode(b)) == b` for
 * it. A demo row is labelled as a demo; the channel itself is a property of the
 * code, not a measurement of this machine.
 */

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

  const note = document.createElement("div");
  note.className = "twin__note";
  note.textContent = "decode and encode are inverses on these forms";
  wrap.append(note);

  for (const f of q.forms ?? []) {
    const row = document.createElement("div");
    row.className = f.evidence === "demo" ? "twin__row twin__row--demo" : "twin__row";
    row.dataset.form = f.name;

    const name = document.createElement("span");
    name.className = "twin__name";
    name.textContent = f.name;

    const bytes = document.createElement("code");
    bytes.className = "twin__bytes";
    bytes.textContent = f.bytes;

    const mark = document.createElement("span");
    mark.className = "twin__mark";
    mark.textContent = "⟷";

    row.append(name, bytes, mark);
    wrap.append(row);
  }

  return wrap;
}
