/**
 * Browser-side HOS alignment.
 *
 * The real Surface/HOS primitives are Windows job/affinity/IO caps and cannot run in Pages.
 * Here the same thesis is applied to the feed hot path: hard caps, cooperative yielding, and
 * bounded concurrency so a large remote tree cannot freeze the renderer.
 */

export interface JobCap {
  /** Max parallel network reads. */
  readonly concurrency: number;
  /** Max files admitted into a vessel. */
  readonly maxFiles: number;
  /** Skip blobs larger than this (bytes). */
  readonly maxBytes: number;
  /** Yield to the event loop after this many ms of continuous work. */
  readonly sliceMs: number;
}

/** Defaults tuned for Intel HD 520-class hosts and GitHub Pages guests. */
export const DEFAULT_JOB_CAP: JobCap = {
  concurrency: 3,
  maxFiles: 48,
  maxBytes: 96_000,
  sliceMs: 12,
};

export function yieldToRenderer(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
      return;
    }
    setTimeout(resolve, 0);
  });
}

/** Run an async body, yielding whenever a time slice is exceeded. */
export async function withJobSlices<T>(
  items: readonly T[],
  cap: JobCap,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let i = 0;
  let sliceStart = performance.now();

  const runOne = async (): Promise<void> => {
    while (i < items.length) {
      const index = i;
      i += 1;
      await worker(items[index] as T, index);
      if (performance.now() - sliceStart >= cap.sliceMs) {
        await yieldToRenderer();
        sliceStart = performance.now();
      }
    }
  };

  const runners = Array.from({ length: Math.min(cap.concurrency, Math.max(1, items.length)) }, () =>
    runOne(),
  );
  await Promise.all(runners);
}
