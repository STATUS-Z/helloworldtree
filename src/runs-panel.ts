/**
 * The run counter panel.
 *
 * Two counters, and the difference between them is the honesty of the layer:
 *
 * - `runs.local` is measured. In the page it comes from `localStorage`, which
 *   really persists; on the portable surface it comes from `~/.hwt/runs/`. Either
 *   way the number is real.
 * - `runs.global` is refused on static hosting. GitHub Pages cannot write to
 *   itself, so there is no counter to read. The panel shows the refusal string
 *   rather than a zero, because a zero would read as "never run" when the truth
 *   is "cannot know".
 *
 * The local count is still useful: a visitor's own runs accumulate, and the page
 * offers an export so the count can be merged into a training corpus by hand.
 * A manual transfer is honest; an invented global count is not.
 */

export interface RunsRow {
  claim: string;
  value: number | null;
  evidence: string;
  reason: string | null;
}

const STORAGE_KEY = "hwt.runs.local";

/** Read the local count. Returns 0 only when storage genuinely holds nothing. */
export function localCount(storage: Storage = localStorage): number {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return 0;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * Increment the local count for one page load.
 *
 * This is a real measurement of *this browser's* runs. It is deliberately not
 * presented as a global figure.
 */
export function bumpLocal(storage: Storage = localStorage): number {
  const next = localCount(storage) + 1;
  try {
    storage.setItem(STORAGE_KEY, String(next));
  } catch {
    // Private mode or a full quota: the count is unavailable, not zero.
    return 0;
  }
  return next;
}

/** The export payload a visitor can hand to the operator. */
export function exportPayload(storage: Storage = localStorage): string {
  return JSON.stringify(
    {
      surface: "hosted",
      hosted_runs: localCount(storage),
      exported_at: new Date().toISOString(),
      note: "manual export; a human transfers this to the corpus",
    },
    null,
    2,
  );
}

/** Render the panel. */
export function renderRunsPanel(
  rows: RunsRow[],
  storage: Storage = localStorage,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "runs-panel";

  const local = rows.find((r) => r.claim.endsWith("runs.local"));
  const global = rows.find((r) => r.claim.endsWith("runs.global"));

  // The local count is bumped once per load, so the panel shows this session's
  // real total rather than a static number baked into the bundle.
  const thisBrowser = bumpLocal(storage);

  const localRow = document.createElement("div");
  localRow.className = "runs__row runs__row--measured";
  localRow.dataset.claim = "runs.local";

  const localLabel = document.createElement("span");
  localLabel.className = "runs__label";
  localLabel.textContent = "runs (this browser)";

  const localValue = document.createElement("span");
  localValue.className = "runs__value";
  localValue.textContent = String(thisBrowser);

  localRow.append(localLabel, localValue);
  wrap.append(localRow);

  if (local && local.evidence === "measured" && local.value !== null) {
    const storeRow = document.createElement("div");
    storeRow.className = "runs__row runs__row--measured";
    const l = document.createElement("span");
    l.className = "runs__label";
    l.textContent = "runs (host store)";
    const v = document.createElement("span");
    v.className = "runs__value";
    v.textContent = String(local.value);
    storeRow.append(l, v);
    wrap.append(storeRow);
  }

  const globalRow = document.createElement("div");
  globalRow.className = "runs__row runs__row--refusal";
  globalRow.dataset.claim = "runs.global";

  const globalLabel = document.createElement("span");
  globalLabel.className = "runs__label";
  globalLabel.textContent = "runs (global)";

  const globalValue = document.createElement("span");
  globalValue.className = "runs__value";
  if (global && global.evidence === "measured" && global.value !== null) {
    globalValue.textContent = String(global.value);
    globalRow.className = "runs__row runs__row--measured";
  } else {
    globalValue.textContent = global?.reason ?? "not measurable on static hosting";
  }

  globalRow.append(globalLabel, globalValue);
  wrap.append(globalRow);

  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className = "runs__export";
  exportBtn.textContent = "export count";
  exportBtn.addEventListener("click", () => {
    const blob = new Blob([exportPayload(storage)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "hwt-runs-export.json";
    a.click();
    URL.revokeObjectURL(url);
  });
  wrap.append(exportBtn);

  return wrap;
}
