/**
 * Bridge to the Rust HOS constraint engine (`langs/rust` crate `hwt_hos`).
 *
 * Source of truth for JobCap numbers lives in `langs/rust/src/hos.rs` → `default_hd520`.
 * This module mirrors those values for the browser until wasm-pack is wired; do not invent
 * new caps here without updating the Rust crate.
 */

import type { JobCap } from "./hos-schedule";

/** Mirrors `hwt_hos::default_hd520().job`. */
export const HOS_HD520_JOB: JobCap = {
  concurrency: 3,
  maxFiles: 48,
  maxBytes: 96_000,
  sliceMs: 12,
};

export function defaultJobCap(): JobCap {
  return HOS_HD520_JOB;
}

/** Mirrors `hwt_hos::admit_blob`. */
export function admitBlob(cap: JobCap, bytes: number): boolean {
  return bytes > 0 && bytes <= cap.maxBytes;
}

/** Mirrors `hwt_hos::admit_count`. */
export function admitCount(cap: JobCap, n: number): number {
  return Math.min(Math.max(0, n), cap.maxFiles);
}

/** Mirrors `hwt_hos::plan_slices`. */
export function planSlices(
  nItems: number,
  cap: JobCap,
): { workers: number; sliceMs: number } {
  const n = Math.max(1, nItems);
  return {
    workers: Math.max(1, Math.min(cap.concurrency, n)),
    sliceMs: Math.max(1, cap.sliceMs),
  };
}
