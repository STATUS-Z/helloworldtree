/**
 * The state inspector.
 *
 * Selecting a checkpoint reads `GET /state/{run_id}` and shows what that run had
 * seen. In demo mode the bundle already carries the state, so nothing is fetched;
 * in live mode the server is the only source.
 *
 * This existed as an empty callback: `renderCheckpoints` fired `onSelect` and the
 * handler was `() => { /* state inspector reads /state/{run_id} *\/ }`. The
 * endpoint worked and no code called it, so scrubbing the timeline changed the
 * label and nothing else. A comment describing behaviour is not behaviour.
 */

export interface RunState {
  run_id: string;
  state: Record<string, unknown>;
}

/** Read one run's state from a live server. */
export async function fetchState(base: string, runId: string): Promise<RunState> {
  const res = await fetch(`${base}/state/${encodeURIComponent(runId)}`);
  if (!res.ok) {
    // A 404 here is informative, not exceptional: the server names the missing
    // checkpoint, and echoing that beats a generic failure.
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      /* keep the status text */
    }
    throw new Error(detail);
  }
  return (await res.json()) as RunState;
}

/** Render the inspector's contents for one state, or a refusal. */
export function renderState(state: RunState | null, error?: string): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "state-inspector";

  const title = document.createElement("div");
  title.className = "state-inspector__title";
  title.textContent = state ? `state · run ${state.run_id}` : "state";
  wrap.append(title);

  if (error) {
    const refusal = document.createElement("div");
    refusal.className = "state-inspector__refusal";
    refusal.textContent = error;
    wrap.append(refusal);
    return wrap;
  }

  const pairs = Object.entries(state?.state ?? {});
  if (pairs.length === 0) {
    const empty = document.createElement("div");
    empty.className = "state-inspector__empty";
    empty.textContent = "no state recorded for this checkpoint";
    wrap.append(empty);
    return wrap;
  }

  for (const [k, v] of pairs) {
    const row = document.createElement("div");
    row.className = "state-inspector__row";

    const key = document.createElement("span");
    key.className = "state-inspector__key";
    key.textContent = k;

    const val = document.createElement("span");
    val.className = "state-inspector__value";
    val.textContent = typeof v === "object" ? JSON.stringify(v) : String(v);

    row.append(key, val);
    wrap.append(row);
  }
  return wrap;
}
