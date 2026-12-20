/**
 * Darkfini detection adapter.
 *
 * Detection lives in `status-z/darkfinity` because it is a tool, not a math
 * layer. This module does not reimplement it: it shells out to the `darkfinity`
 * binary and returns the parsed result. helloworldtree only displays it.
 *
 *     Detect_HWT(S)  = Parse(Darkfinity.detect(S))
 *     Render_HWT(S)  = View(class(S), score(S), predicates(S))
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** A single detection report, as produced by `darkfinity detect --json`. */
export interface DarkfiniReport {
  root: string;
  score: number;
  class: "NONE" | "PARTIAL" | "STRUCTURAL" | "STRATIFIED" | "VERIFIED";
  predicates: Record<string, number>;
  weights: Record<string, number>;
  error?: string;
}

/** Thrown when the darkfinity binary is missing or returns unusable output. */
export class DarkfiniUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DarkfiniUnavailable";
  }
}

/**
 * Run `darkfinity detect <path> --json` and parse the report.
 *
 * The binary is looked up on PATH. If it is absent, this throws
 * DarkfiniUnavailable rather than returning a fabricated NONE — a missing
 * instrument is not the same as a negative result.
 */
export async function detectDarkfini(path: string): Promise<DarkfiniReport> {
  let stdout: string;
  try {
    const result = await execFileAsync("darkfinity", ["detect", path, "--json"]);
    stdout = result.stdout;
  } catch (err: unknown) {
    const e = err as { code?: string; stdout?: string; message?: string };
    // `detect` exits 1 for class NONE, which is a valid answer, not a failure.
    if (e.code === "ENOENT") {
      throw new DarkfiniUnavailable(
        "the `darkfinity` binary was not found on PATH; install status-z/darkfinity",
      );
    }
    if (e.stdout) {
      stdout = e.stdout;
    } else {
      throw new DarkfiniUnavailable(
        `darkfinity detect failed: ${e.message ?? "unknown error"}`,
      );
    }
  }

  let report: DarkfiniReport;
  try {
    report = JSON.parse(stdout) as DarkfiniReport;
  } catch {
    throw new DarkfiniUnavailable(
      `darkfinity detect returned unparseable output: ${stdout.slice(0, 200)}`,
    );
  }

  if (typeof report?.class !== "string" || typeof report?.score !== "number") {
    throw new DarkfiniUnavailable("darkfinity detect returned an incomplete report");
  }
  return report;
}

/**
 * The renderable view: exactly the fields a projection needs, nothing more.
 */
export function renderView(report: DarkfiniReport) {
  return {
    class: report.class,
    score: report.score,
    predicates: report.predicates,
    root: report.root,
  };
}
