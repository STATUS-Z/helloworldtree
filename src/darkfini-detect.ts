/**
 * The detection quarter, read from the bundle.
 *
 * This file used to shell out to the `darkfiniyn` binary itself. It no longer
 * does: detection lives in Rust (`detect.rs`), which emits a gate row, and the
 * renderer only reads that row. Two implementations of one contract is how a
 * display value and a gate value start disagreeing.
 */

import type { DetectQuarter } from "./detect-panel.ts";

export interface DetectGateRow {
  claim: string;
  value: number | null;
  evidence: string;
  reason: string | null;
}

/** The detection quarter, or a refusal quarter when the bundle lacks one. */
export function detectFromBundle(bundle: Record<string, unknown>): DetectQuarter {
  const d = bundle.detect as DetectQuarter | undefined;
  if (d) return d;

  return {
    score: null,
    class: null,
    predicates: {},
    weights: {},
    root: null,
    gate_row: {
      claim: "detect.class",
      value: null,
      evidence: "refusal",
      reason: "darkfiniyn binary unavailable",
    },
  };
}

/** True when detection produced a measurement rather than a refusal. */
export function isMeasured(q: DetectQuarter): boolean {
  return q.score !== null && q.score !== undefined;
}
