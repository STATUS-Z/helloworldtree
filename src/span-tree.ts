/**
 * The span tree: nested spans rendered from the bundle's `t.spans`.
 *
 * Mirrors what `GET /runs/{id}/tree` serves. An error span is rendered with its
 * message visible, because a tree that hides a failure is not a trace.
 */

export interface SpanRecord {
  id: string;
  parent_id: string | null;
  name: string;
  run_type: string;
  start_ms?: number;
  end_ms?: number | null;
  error?: string | null;
}

/** Build parent -> children from a flat span list. */
export function nest(spans: SpanRecord[]): Map<string | null, SpanRecord[]> {
  const byParent = new Map<string | null, SpanRecord[]>();
  for (const s of spans) {
    const key = s.parent_id ?? null;
    const list = byParent.get(key) ?? [];
    list.push(s);
    byParent.set(key, list);
  }
  return byParent;
}

/** The depth of a span in the tree, root = 0. */
export function depthOf(span: SpanRecord, spans: SpanRecord[]): number {
  const byId = new Map(spans.map((s) => [s.id, s]));
  let d = 0;
  let cur = span;
  const seen = new Set<string>();
  while (cur.parent_id && !seen.has(cur.id)) {
    seen.add(cur.id);
    const parent = byId.get(cur.parent_id);
    if (!parent) break;
    cur = parent;
    d += 1;
  }
  return d;
}

/** Render the tree. */
export function renderSpanTree(spans: SpanRecord[]): HTMLElement {
  const root = document.createElement("div");
  root.className = "span-tree";

  const byParent = nest(spans);
  const emit = (parent: string | null, container: HTMLElement): void => {
    for (const s of byParent.get(parent) ?? []) {
      const row = document.createElement("div");
      row.className = s.error ? "span span--error" : "span";
      row.style.paddingLeft = `${depthOf(s, spans) * 14}px`;
      row.dataset.runType = s.run_type;

      const name = document.createElement("span");
      name.className = "span__name";
      name.textContent = s.name;

      const type = document.createElement("span");
      type.className = "span__type";
      type.textContent = s.run_type;

      row.append(name, type);

      if (s.error) {
        const err = document.createElement("span");
        err.className = "span__error";
        err.textContent = s.error;
        row.append(err);
      }

      container.append(row);
      emit(s.id, container);
    }
  };

  emit(null, root);
  return root;
}
