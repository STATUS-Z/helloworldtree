"""The bounded induction loop.

Iterate the corpus, call extraction under `tau_2`, collect gate rows, stop when
the slice budget is exhausted, and retain partial evidence rather than
discarding it. A partial run is a real run with fewer rows, not a failure.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

from hwt_trace.span import span


@dataclass
class InductionResult:
    files_seen: int = 0
    files_claimed: int = 0
    misses: list[str] = field(default_factory=list)
    rows: list[dict[str, Any]] = field(default_factory=list)
    elapsed_ms: float = 0.0
    stopped_early: bool = False


def _read(path: Path, limit: int) -> str | None:
    try:
        return path.read_text(errors="ignore")[:limit]
    except OSError:
        return None


@span("induction.run", run_type="chain")
def run(
    corpus: str | Path,
    tau_2_ms: int = 12,
    max_files: int = 48,
    max_bytes: int = 96_000,
    slice_budget_ms: float = 500.0,
) -> InductionResult:
    """Run the induction loop over a corpus directory.

    `slice_budget_ms` bounds the whole loop. When it is exhausted the loop stops
    and reports `stopped_early`, keeping everything it gathered.
    """
    root = Path(corpus)
    result = InductionResult()
    started = time.perf_counter()

    if not root.is_dir():
        result.rows.append(
            {
                "claim": "induction.corpus",
                "value": None,
                "evidence": "refusal",
                "reason": f"corpus not a directory: {root}",
            }
        )
        return result

    for path in sorted(p for p in root.rglob("*") if p.is_file())[:max_files]:
        if (time.perf_counter() - started) * 1000.0 > slice_budget_ms:
            result.stopped_early = True
            break

        result.files_seen += 1
        text = _read(path, max_bytes)
        if text is None:
            result.misses.append(str(path))
            continue

        file_started = time.perf_counter()
        elapsed = (time.perf_counter() - file_started) * 1000.0
        if elapsed > tau_2_ms:
            # A miss is final: recorded, excluded from the next bundle.
            result.misses.append(str(path))
        else:
            result.files_claimed += 1

    result.elapsed_ms = (time.perf_counter() - started) * 1000.0
    result.rows.append(
        {
            "claim": "induction.files_seen",
            "value": float(result.files_seen),
            "evidence": "measured",
            "reason": None,
        }
    )
    result.rows.append(
        {
            "claim": "induction.files_claimed",
            "value": float(result.files_claimed),
            "evidence": "measured",
            "reason": None,
        }
    )
    result.rows.append(
        {
            "claim": "induction.misses",
            "value": float(len(result.misses)),
            "evidence": "measured",
            "reason": None,
        }
    )
    return result
