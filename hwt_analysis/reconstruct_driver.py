"""Reconstruction driver: edge union, the superstate quotient, the attractor.

Every computation here calls Rust. The superstate quotient in particular must
not be reimplemented in Python — that is the whole point of the boundary: one
implementation, one truth.

When the PyO3 module is unavailable, each function returns a named refusal
rather than a locally-computed substitute. A Python fallback that silently
disagreed with Rust would be worse than a refusal.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from hwt_trace.span import span


def _rows(claim: str, value: float | None, evidence: str, reason: str | None) -> dict[str, Any]:
    return {"claim": claim, "value": value, "evidence": evidence, "reason": reason}


@dataclass
class ReconstructResult:
    e_obs: list[tuple[str, str]] = field(default_factory=list)
    e_gen: list[tuple[str, str]] = field(default_factory=list)
    superstates: list[tuple[str, str, str]] = field(default_factory=list)
    rows: list[dict[str, Any]] = field(default_factory=list)
    refused: bool = False


@dataclass
class AttractorResult:
    iterates: int = 0
    converged: bool = False
    dead: bool = False
    activity: float = 0.0
    rows: list[dict[str, Any]] = field(default_factory=list)
    refused: bool = False


def _hos():
    """The Rust binding, or None when it is not built."""
    try:
        import hwt_hos  # type: ignore

        return hwt_hos
    except Exception:
        return None


@span("reconstruct.run", run_type="reconstruct")
def reconstruct(
    nodes: list[str],
    observed: list[tuple[str, str]],
    choices: list[tuple[str, str]],
) -> ReconstructResult:
    """Union observed and generated edges, then compute the quotient."""
    r = ReconstructResult()
    hos = _hos()

    if hos is None:
        r.refused = True
        r.rows.append(
            _rows(
                "reconstruct.union",
                None,
                "refusal",
                "reconstruct: Rust binding unavailable; superstate not computed in Python",
            )
        )
        return r

    r.e_obs = list(observed)
    r.e_gen = list(hos.py_egen([tuple(c) for c in choices]))
    union = hos.py_union_edges(
        [tuple(e) for e in observed], [tuple(e) for e in r.e_gen]
    )
    r.rows.append(_rows("reconstruct.union", float(len(union)), "measured", None))

    r.superstates = list(hos.py_superstate(list(nodes), [tuple(e) for e in union]))
    r.rows.append(
        _rows("reconstruct.superstates", float(len(r.superstates)), "measured", None)
    )
    return r


@span("attractor.run", run_type="attractor")
def attractor(
    initial: float = 1.0,
    factor: float = 0.5,
    max_iterates: int = 100,
    epsilon: float = 1e-6,
) -> AttractorResult:
    """Iterate to a fixed point, or refuse when it does not settle."""
    r = AttractorResult()
    hos = _hos()

    if hos is None:
        r.refused = True
        r.rows.append(
            _rows(
                "attractor.iterates",
                None,
                "refusal",
                "attractor: Rust binding unavailable",
            )
        )
        return r

    iterates, converged, dead, activity = hos.py_attractor(
        initial, factor, max_iterates, epsilon
    )
    r.iterates = int(iterates)
    r.converged = bool(converged)
    r.dead = bool(dead)
    r.activity = float(activity)

    if r.converged:
        r.rows.append(_rows("attractor.iterates", float(r.iterates), "measured", None))
        r.rows.append(_rows("attractor.converged", 1.0, "measured", None))
        r.rows.append(_rows("attractor.dead", 1.0 if r.dead else 0.0, "measured", None))
        r.rows.append(_rows("attractor.activity", r.activity, "measured", None))
    else:
        r.refused = True
        r.rows.append(
            _rows("attractor.iterates", None, "refusal", "attractor did not converge")
        )
    return r


def bundle_quarters(
    nodes: list[str],
    observed: list[tuple[str, str]],
    choices: list[tuple[str, str]],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """The `reconstruct` and `attractor` quarters of the bundle."""
    rec = reconstruct(nodes, observed, choices)
    att = attractor()

    reconstruct_quarter = {
        "e_obs": [_rows(f"reconstruct.e_obs.{i}", 1.0, "measured", None) for i in range(len(rec.e_obs))],
        "e_gen": [_rows(f"reconstruct.e_gen.{i}", 1.0, "measured", None) for i in range(len(rec.e_gen))],
        "superstates": [
            _rows(f"reconstruct.superstate.{i}", 1.0, "measured", None)
            for i in range(len(rec.superstates))
        ],
    }
    attractor_quarter = {
        "iterates": [r for r in att.rows if r["claim"] == "attractor.iterates"],
        "fixed_point": [],
        "converged": [r for r in att.rows if r["claim"] == "attractor.converged"],
        "dead": [r for r in att.rows if r["claim"] == "attractor.dead"],
        "activity": [r for r in att.rows if r["claim"] == "attractor.activity"],
    }
    return reconstruct_quarter, attractor_quarter


def main() -> int:
    import argparse
    import json

    ap = argparse.ArgumentParser(prog="hwt_analysis.reconstruct_driver")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    rec = reconstruct(
        nodes=["p", "x", "y", "s"],
        observed=[("p", "x"), ("p", "y"), ("x", "s"), ("y", "s")],
        choices=[("u", "v")],
    )
    att = attractor()

    out = {
        "e_obs": rec.e_obs,
        "e_gen": rec.e_gen,
        "superstates": rec.superstates,
        "attractor": {
            "iterates": att.iterates,
            "converged": att.converged,
            "dead": att.dead,
        },
    }
    print(json.dumps(out, indent=2) if args.json else out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
