/**
 * The interrupt panel: a deadline miss, and the only affordance that clears it.
 *
 * A miss is final for the file it names. Resume continues the run past the
 * interrupt; it does not retry the missed file. The UI must say both things, or
 * a viewer will believe resume re-runs the work.
 */

export interface Interrupt {
  run_id: string;
  miss: string;
  resume?: string;
}

export interface ResumeResult {
  run_id: string;
  resumed: boolean;
  note: string;
  miss?: string;
}

/** Render one interrupt with its resume affordance. */
export function renderInterrupt(
  interrupt: Interrupt,
  onResume: (runId: string) => void,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "interrupt interrupt--miss";

  const title = document.createElement("div");
  title.className = "interrupt__title";
  title.textContent = "deadline miss";

  const detail = document.createElement("div");
  detail.className = "interrupt__detail";
  detail.textContent = interrupt.miss;

  const note = document.createElement("div");
  note.className = "interrupt__note";
  note.textContent = "a miss is not retried; resume continues past it";

  const button = document.createElement("button");
  button.className = "interrupt__resume";
  button.type = "button";
  button.textContent = "resume";
  button.addEventListener("click", () => onResume(interrupt.run_id));

  wrap.append(title, detail, note, button);
  return wrap;
}

/** Call the resume endpoint. */
export async function resume(base: string, runId: string): Promise<ResumeResult> {
  const res = await fetch(`${base}/runs/${runId}/resume`, { method: "POST" });
  if (!res.ok) throw new Error(`resume failed: HTTP ${res.status}`);
  return (await res.json()) as ResumeResult;
}
