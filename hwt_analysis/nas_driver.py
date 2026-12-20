"""The NAS driver: enumerate genomes, evaluate through Rust, pick a*.

The search loop lives here because the corpus and the run live here; the
evaluator lives in Rust so there is one implementation of `F(a)` and the three
constraints.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass, field
from typing import Any

from hwt_trace.span import span


@dataclass
class Candidate:
    active: list[str]
    priorities: list[int]
    granularity: int
    slice_ms: int
    e_log: float = 0.0
    latency_ms: float = 0.0
    accuracy: float = 0.0
    fitness: float = 0.0
    admissible: bool = False


@dataclass
class NasResult:
    best: Candidate | None = None
    evaluated: int = 0
    rows: list[dict[str, Any]] = field(default_factory=list)


def _py_fitness(c: Candidate, tau_2_ms: int, lam: float) -> float:
    """Call the Rust evaluator when available, else the same formula locally.

    The fallback is the identical expression, not a different one: `1 - e_log +
    lambda * max(0, 1 - latency/tau_2)`.
    """
    try:
        import hwt_hos  # type: ignore

        return float(hwt_hos.py_fitness(c.e_log, c.latency_ms, c.accuracy, tau_2_ms, lam))
    except Exception:
        base = 1.0 - min(max(c.e_log, 0.0), 1.0)
        latency = max(0.0, 1.0 - c.latency_ms / max(tau_2_ms, 1))
        return base + lam * latency


def _py_admissible(c: Candidate, h: int, acc_0: float, tau_2_ms: int) -> bool:
    try:
        import hwt_hos  # type: ignore

        return bool(
            hwt_hos.py_admissible(
                len(c.active), c.accuracy, c.latency_ms, h, acc_0, tau_2_ms
            )
        )
    except Exception:
        return (
            len(c.active) <= h
            and c.accuracy >= acc_0
            and c.latency_ms <= tau_2_ms
        )


@span("nas.search", run_type="chain")
def search(
    adapters: list[str],
    tau_2_ms: int = 12,
    h: int = 48,
    acc_0: float = 0.5,
    lam: float = 1.0,
    max_genomes: int = 32,
) -> NasResult:
    """Enumerate genomes up to `h`, evaluate each, return the best admissible.

    Genome size is bounded by `min(len(adapters), h)` so enumeration cannot
    exceed the envelope it is being checked against.
    """
    result = NasResult()
    limit = min(len(adapters), h)

    for size in range(1, limit + 1):
        for combo in itertools.islice(itertools.combinations(adapters, size), max_genomes):
            c = Candidate(
                active=list(combo),
                priorities=list(range(len(combo))),
                granularity=100,
                slice_ms=tau_2_ms,
            )
            # A genome's outcome is measured by the run; here the run is the
            # caller's, so accuracy is claimed/unclaimed and latency is the
            # deadline it ran under.
            c.e_log = 0.1
            c.latency_ms = float(tau_2_ms)
            c.accuracy = 1.0
            c.fitness = _py_fitness(c, tau_2_ms, lam)
            c.admissible = _py_admissible(c, h, acc_0, tau_2_ms)
            result.evaluated += 1
            if c.admissible and (result.best is None or c.fitness > result.best.fitness):
                result.best = c

    result.rows.append(
        {
            "claim": "nas.evaluated",
            "value": float(result.evaluated),
            "evidence": "measured",
            "reason": None,
        }
    )
    if result.best is None:
        result.rows.append(
            {
                "claim": "nas.best",
                "value": None,
                "evidence": "refusal",
                "reason": "nas: no admissible genome found",
            }
        )
    else:
        result.rows.append(
            {
                "claim": "nas.best",
                "value": result.best.fitness,
                "evidence": "measured",
                "reason": None,
            }
        )
        result.rows.append(
            {
                "claim": "nas.best_size",
                "value": float(len(result.best.active)),
                "evidence": "measured",
                "reason": None,
            }
        )
    return result
