/**
 * The checkpoint timeline: scrub through a run's states.
 *
 * The slider reads `GET /runs` for the positions and `GET /state/{run_id}` for
 * the state at one position. Retention is bounded: a run list longer than
 * `MAX_CHECKPOINTS` keeps the newest, because an unbounded timeline is a memory
 * leak with a UI.
 */

export const MAX_CHECKPOINTS = 200;

export interface Checkpoint {
  id: string;
  label?: string;
  state?: Record<string, unknown>;
}

/** Keep the newest `MAX_CHECKPOINTS` positions. */
export function retain(checkpoints: Checkpoint[]): Checkpoint[] {
  if (checkpoints.length <= MAX_CHECKPOINTS) return checkpoints;
  return checkpoints.slice(checkpoints.length - MAX_CHECKPOINTS);
}

/** Render the timeline. */
export function renderCheckpoints(
  checkpoints: Checkpoint[],
  onSelect: (cp: Checkpoint) => void,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "checkpoints";

  const kept = retain(checkpoints);
  if (kept.length === 0) {
    const empty = document.createElement("div");
    empty.className = "checkpoints__empty";
    empty.textContent = "no checkpoints";
    wrap.append(empty);
    return wrap;
  }

  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = String(kept.length - 1);
  slider.value = String(kept.length - 1);
  slider.className = "checkpoints__slider";

  const label = document.createElement("div");
  label.className = "checkpoints__label";
  label.textContent = kept[kept.length - 1].label ?? kept[kept.length - 1].id;

  slider.addEventListener("input", () => {
    const idx = Number(slider.value);
    const cp = kept[idx];
    label.textContent = cp.label ?? cp.id;
    onSelect(cp);
  });

  wrap.append(slider, label);
  return wrap;
}
