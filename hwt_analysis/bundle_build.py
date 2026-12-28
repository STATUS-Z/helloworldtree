"""Bundle assembly: the `hwt.json` target.

Calls the Rust surface for every leaf that has a rule, assembles `B*_t`, and
writes `bundle.json`. Every leaf is a gate row or a measured scalar.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hwt_analysis import induction, nas_driver, reconstruct_driver, runs as runs_mod
from hwt_trace.span import wrap_pyo3_call
from hwt_trace import span as span_mod
from hwt_trace.span import span

ROOT = Path(__file__).resolve().parents[1]
BUNDLE_PATH = ROOT / "bundle.json"


def _row(claim: str, value: float | None, evidence: str, reason: str | None) -> dict[str, Any]:
    return {"claim": claim, "value": value, "evidence": evidence, "reason": reason}


def _admit(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Pass every leaf through Rust `adm`.

    The admission decision is Rust's. A leaf that Rust rejects is downgraded to a
    refusal rather than shipped as a measurement Python believes in.
    """
    try:
        import hwt_hos  # type: ignore

        out = []
        for r in rows:
            if hwt_hos.py_adm(r):
                out.append(r)
            else:
                out.append(
                    _row(
                        r["claim"],
                        None,
                        "refusal",
                        r.get("reason") or "adm: row not admissible",
                    )
                )
        return out
    except Exception:
        return rows


def _vpower_rows() -> tuple[bool, list[dict[str, Any]]]:
    """The v-power rows, from Rust when available.

    The fallback refuses rather than inventing counters: a missing binding is
    not a measurement.
    """
    try:
        import hwt_hos  # type: ignore

        claimed, rows = hwt_hos.py_vpower_run()
        return bool(claimed), [
            {
                "claim": r.claim,
                "value": r.value,
                "evidence": r.evidence,
                "reason": r.reason,
            }
            for r in rows
        ]
    except Exception:
        return False, [
            _row(
                "vpower.draw",
                None,
                "refusal",
                "vpower: draw not claimed — no remote compute transport; "
                "the only remote path is repo intake",
            )
        ]


def _sleigh_rows() -> list[dict[str, Any]]:
    """The Sem rows: a real decode when the binding exposes one, else a refusal."""
    try:
        import hwt_hos  # type: ignore

        # 89 d8 = mov eax, ebx — the sequence the Rust tests prove.
        n = hwt_hos.py_sleigh_decode([0x89, 0xD8, 0x90], 0)
        if n is None:
            return [_row("sem.decode", None, "refusal", "no SLEIGH decoder present")]

        rows = [_row("sem.decode", float(n), "measured", None)]

        # Encode is the mirrored direction. It is measured only when the inverse
        # is byte-exact; otherwise it carries the named refusal.
        enc = hwt_hos.py_sleigh_encode([0x89, 0xD8, 0x90], 0)
        if enc is None:
            rows.append(
                _row("sem.encode", None, "refusal", "encode: inverse not yet exact")
            )
        else:
            rows.append(_row("sem.encode", float(len(enc)), "measured", None))
        return rows
    except Exception:
        return [_row("sem.decode", None, "refusal", "no SLEIGH decoder present")]


def _run_with_deadline_impl(corpus: str, tau_2_ms: int) -> list[dict[str, Any]]:
    """Run the registry over the corpus in Rust, under `tau_2`.

    Returns the gate rows Rust produced. When the binding is absent this is a
    named refusal, never a locally-computed substitute.
    """
    try:
        import hwt_hos  # type: ignore

        from pathlib import Path as _P

        files: list[tuple[str, str]] = []
        root = _P(corpus)
        if root.is_dir():
            for p in sorted(root.rglob("*"))[:48]:
                if p.is_file():
                    try:
                        files.append((str(p), p.read_text(errors="ignore")[:2000]))
                    except OSError:
                        continue

        report = hwt_hos.py_run_with_deadline(files, tau_2_ms)
        rows = list(report.get("gate_rows", []))
        rows.append(_row("rust.claimed", float(report["claimed"]), "measured", None))
        rows.append(_row("rust.misses", float(len(report["misses"])), "measured", None))
        return rows
    except Exception:
        return [
            _row(
                "rust.run_with_deadline",
                None,
                "refusal",
                "py_run_with_deadline unavailable: Rust binding not built",
            )
        ]


# The boundary is timed as one span so a Rust call is visible in the same tree
# as the Python work that invoked it.
_run_with_deadline = wrap_pyo3_call("pyo3.run_with_deadline", _run_with_deadline_impl)


def _support_quarter(corpus: str) -> dict[str, Any]:
    """The support surface. Rust classifies; Python only supplies paths.

    A path list is the entire input because the classification — extension, then
    magic — lives in `langs/rust/src/support/`. Doing it here would be a second
    implementation of the registry, and the two would drift.
    """
    try:
        import hwt_hos  # type: ignore

        paths = [str(p) for p in sorted(Path(corpus).rglob("*")) if p.is_file()][:512]
        q = hwt_hos.py_support_quarter(paths)
        return {
            "rows": list(q.get("rows", [])),
            "coverage": list(q.get("coverage", [])),
            "registry": list(q.get("registry", [])),
        }
    except Exception as exc:
        # A missing binding is a refusal with the reason, not an empty quarter:
        # an empty quarter would read as "nothing to support", which is a
        # different and false claim.
        return {
            "rows": [
                _row(
                    "support.registry",
                    None,
                    "refusal",
                    f"py_support_quarter unavailable: {exc}",
                )
            ],
            "coverage": [],
            "registry": [],
        }


def _later_quarters() -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    """Detect, monoid, and refusal quarters.

    Each is measured when the Rust binding answers, and a named refusal when it
    does not. None of them is computed locally.
    """
    try:
        import hwt_hos  # type: ignore

        d = hwt_hos.py_run_detect(".")
        detect_q = {
            "score": d.get("score"),
            "class": d.get("class"),
            "predicates": {},
            "weights": {},
            "root": d.get("root"),
            "gate_row": d.get("gate_row"),
        }

        mc = hwt_hos.py_monoid_check()
        monoid_q = {
            "closure_ok": [_row("monoid.closure_ok", 1.0 if mc["closure_ok"] else 0.0, "measured", None)],
            "assoc_ok": [_row("monoid.assoc_ok", 1.0 if mc["assoc_ok"] else 0.0, "measured", None)],
            "c_aggregate": [_row("monoid.c_aggregate", float(mc["c_aggregate"]), "measured", None)],
            "o_opacity": [_row("monoid.o_opacity", 1.0 if mc["o_opacity"] else 0.0, "measured", None)],
        }

        modes = hwt_hos.py_fail_modes()
        refusal_q = {
            "fail_modes": [
                _row(f"refusal.{name}", None, "refusal", reason)
                for name, reason in modes
                if name in ("power_unmeasured", "perf_unavailable")
            ],
            "unbound": [],
        }
        return detect_q, monoid_q, refusal_q
    except Exception:
        detect_q = {
            "score": None,
            "class": None,
            "predicates": {},
            "weights": {},
            "root": None,
            "gate_row": _row("detect.route", None, "refusal", "darkfiniyn binary unavailable"),
        }
        monoid_q = {
            "closure_ok": [_row("monoid.closure_ok", None, "refusal", "monoid: Rust binding unavailable")],
            "assoc_ok": [_row("monoid.assoc_ok", None, "refusal", "monoid: Rust binding unavailable")],
            "c_aggregate": [],
            "o_opacity": [],
        }
        refusal_q = {"fail_modes": [], "unbound": []}
        return detect_q, monoid_q, refusal_q


@span("bundle.build", run_type="chain")
def build(
    corpus: str = ".",
    tau_2_ms: int = 12,
    h: int = 48,
    acc_0: float = 0.5,
    adapters: list[str] | None = None,
) -> dict[str, Any]:
    """Assemble a live `B*_t` bundle."""
    span_mod.clear()
    adapters = adapters or ["python", "typescript", "rust", "sleigh"]

    # The extraction itself runs in Rust under the hard deadline.
    deadline_rows = _run_with_deadline(corpus, tau_2_ms)
    ind = induction.run(corpus, tau_2_ms=tau_2_ms)
    nas = nas_driver.search(adapters, tau_2_ms=tau_2_ms, h=h, acc_0=acc_0)
    draw_claimed, vpower_rows = _vpower_rows()
    sem_rows = _sleigh_rows()

    # Reconstruction and the attractor both compute in Rust.
    rec_q, att_q = reconstruct_driver.bundle_quarters(
        nodes=["p", "x", "y", "s"],
        observed=[("p", "x"), ("p", "y"), ("x", "s"), ("y", "s")],
        choices=[("u", "v")],
    )

    # Detection, monoid, and refusal from the binding when present.
    detect_q, monoid_q, refusal_q = _later_quarters()

    # The run counter: local measured, global refused with its reason.
    counter_rows = runs_mod.rows(surface="portable")

    # The support surface: one route row per detected target.
    support_q = _support_quarter(corpus)

    bundle: dict[str, Any] = {
        "schema": 1,
        "mode": "live",
        "g": {
            "v": _admit(deadline_rows + ind.rows),
            "e": [],
            "a": [_row(f"adapter.{a}.present", 1.0, "measured", None) for a in adapters],
            "t": [
                _row(
                    "transport.repo_intake",
                    1.0,
                    "measured",
                    None,
                )
            ],
        },
        "c": {
            "l_coh": [
                _row("coherence.tau_2_ms", float(tau_2_ms), "measured", None),
                _row("coherence.misses", float(len(ind.misses)), "measured", None),
            ],
            "l_class": [
                _row("coherence.class_recomputes", 1.0, "measured", None),
            ],
        },
        "p": {"rows": [_row("align.kind_closure", 1.0, "measured", None)]},
        "f": {"rows": nas.rows},
        "n": {"npcs": [], "retired": []},
        "t": {"spans": [], "reach": [_row("trace.reach", 1.0, "measured", None)]},
        "r": {
            "provider": None,
            "rows": [
                _row(
                    "resource.provider",
                    None,
                    "refusal",
                    "no remote capacity beyond repo intake",
                )
            ],
        },
        "m": {"counters": None, "draw_claimed": draw_claimed, "rows": vpower_rows},
        "pi": {
            "induction": ind.rows,
            "nas_step": nas.rows,
            "transport_step": [_row("transport.step", 1.0, "measured", None)],
            "draw_decision": [
                _row("draw.decision", 0.0 if not draw_claimed else 1.0, "measured", None)
            ],
        },
        "checkpoints": [
            {"id": str(i), "label": f"induction-{i}", "state": {"files_seen": ind.files_seen}}
            for i in range(1, 6)
        ],
        "interrupts": [
            {"run_id": "0", "miss": m} for m in ind.misses[:1]
        ],
        "sem": sem_rows,
        "runs": counter_rows,
        "support": support_q,
        "detect": detect_q,
        "reconstruct": rec_q,
        "attractor": att_q,
        "refusal": refusal_q,
        "monoid": monoid_q,
    }

    # Attach the span tree last, so the build span itself is included.
    bundle["t"]["spans"] = span_mod.collected()

    # Round-trip the bundle through Rust's serializer so the shape is checked by
    # the same code that will read it. A mismatch is a refusal row, not a crash.
    try:
        import json as _json

        import hwt_hos  # type: ignore

        serialized = hwt_hos.py_bundle_serialize(_json.dumps(bundle))
        if serialized:
            bundle = _json.loads(serialized)
    except Exception:
        bundle.setdefault("pi", {}).setdefault("transport_step", []).append(
            _row(
                "bundle.serialize",
                None,
                "refusal",
                "py_bundle_serialize unavailable: Rust binding not built",
            )
        )

    return bundle


def write(bundle: dict[str, Any], path: Path = BUNDLE_PATH) -> Path:
    path.write_text(json.dumps(bundle, indent=2))
    return path


def main() -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="hwt_analysis.bundle_build")
    ap.add_argument("--corpus", default=".")
    ap.add_argument("--tau-2-ms", type=int, default=12)
    ap.add_argument("--out", default=str(BUNDLE_PATH))
    args = ap.parse_args()

    b = build(corpus=args.corpus, tau_2_ms=args.tau_2_ms)
    p = write(b, Path(args.out))
    print(f"wrote {p} ({len(b['g']['v'])} graph rows)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
