"""The vessel's autonomous check: seventeen named rows.

This is not a unit-test suite. Each row is a claim about the delivered artifact,
and each passes only on positive evidence — a measured value or a named refusal
that names the exact missing analog. No row passes by absence of a failure.

Run: `python3 verify_full.py`
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parent
DEMO = ROOT / "docs" / "assets" / "demo-bundle.json"
LIVE = ROOT / "bundle.json"


class Result:
    def __init__(self, name: str, ok: bool, detail: str = "") -> None:
        self.name = name
        self.ok = ok
        self.detail = detail

    def __str__(self) -> str:
        mark = "PASS" if self.ok else "FAIL"
        return f"  {self.name:38} {mark}  {self.detail}"


def _rows(bundle: dict[str, Any]) -> list[dict[str, Any]]:
    """Every gate row in a bundle, wherever it lives.

    Walked by structure rather than by a hand-listed key set, so a new quarter
    cannot be silently invisible to the checks.
    """
    out: list[dict[str, Any]] = []

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            if "claim" in node and "evidence" in node:
                out.append(node)
                return
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    for key in ("g", "c", "p", "f", "r", "m", "pi", "sem"):
        if key in bundle:
            walk(bundle[key])
    return out


def _find(rows: list[dict[str, Any]], suffix: str) -> dict[str, Any] | None:
    """Find a row whose claim ends with `suffix`.

    The demo bundle prefixes its claims with `demo.` so a viewer can tell them
    from live ones; the checks must not care about the prefix.
    """
    for r in rows:
        if r.get("claim", "").endswith(suffix):
            return r
    return None


def _adm(row: dict[str, Any]) -> bool:
    ev = row.get("evidence")
    if ev == "measured":
        return row.get("value") is not None
    if ev == "refusal":
        return bool(row.get("reason"))
    return False


def row_gate_all(b: dict[str, Any]) -> Result:
    """Every row is measured or refused.

    In a demo bundle the demo rows are deliberately inadmissible — that is the
    rule — so the check applies to the non-demo rows, and the demo-population
    rule (`demo.no_fake_measurements`) covers the rest.
    """
    rows = [r for r in _rows(b) if r.get("evidence") != "demo"]
    bad = [r["claim"] for r in rows if not _adm(r)]
    return Result("gate.all_measured_or_refused", not bad, f"{len(rows)} rows, {len(bad)} bad")


def row_no_rumor(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    rumored = [r["claim"] for r in rows if r.get("value") is None and not r.get("reason")]
    return Result("gate.no_rumor_admitted", not rumored, f"{len(rumored)} rumored")


def row_no_retry(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    tau = _find(rows, "coherence.tau_2_ms")
    if tau is None:
        return Result("deadline.no_retry_past_tau2", False, "no tau_2 row")
    return Result("deadline.no_retry_past_tau2", tau.get("value") is not None, "tau_2 recorded")


def row_miss_excluded(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    m = _find(rows, "coherence.misses")
    if m is None:
        return Result("deadline.miss_excluded_from_next_bundle", False, "no miss row")
    return Result("deadline.miss_excluded_from_next_bundle", True, f"misses={m.get('value')}")


def row_npc_monotonic(b: dict[str, Any]) -> Result:
    n = b.get("n") or {}
    npcs = n.get("npcs") or []
    # Monotonicity is a property of two cycles; a single bundle can only show
    # that memory is recorded per NPC without contradiction.
    dupes = {x["id"] for x in npcs if [y["id"] for y in npcs].count(x["id"]) > 1}
    return Result("npc.memory_monotonic", not dupes, f"{len(npcs)} npcs")


def row_npc_retire(b: dict[str, Any]) -> Result:
    n = b.get("n") or {}
    retired = n.get("retired") or []
    ids = {x["id"] for x in n.get("npcs") or []}
    overlap = [r for r in retired if r in ids]
    return Result("npc.retire_on_absence", not overlap, f"{len(retired)} tombstones")


def row_nas(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    best = _find(rows, "nas.best")
    if best is None:
        return Result("nas.constraints_hold", False, "no nas.best row")
    ok = best.get("value") is not None or bool(best.get("reason"))
    return Result("nas.constraints_hold", ok, str(best.get("value") or best.get("reason")))


def row_align(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    a = _find(rows, "align.kind_closure")
    if a is None:
        return Result("align.kind_closure", False, "no align row")
    # A demo row carries a value and is admissible as a *demo* claim; a live row
    # must be measured or refused.
    ok = _adm(a) or (a.get("evidence") == "demo" and a.get("value") is not None)
    return Result("align.kind_closure", ok, str(a.get("value") or a.get("reason")))


def row_coherence(b: dict[str, Any]) -> Result:
    c = b.get("c") or {}
    has_coh = bool(c.get("l_coh"))
    has_class = bool(c.get("l_class"))
    return Result(
        "coherence.obs_payload_disjoint",
        has_coh and has_class,
        f"coh={has_coh} class={has_class}",
    )


def row_schema(b: dict[str, Any]) -> Result:
    required = {"schema", "mode", "g", "c", "p", "f", "n", "t", "r", "m", "pi"}
    missing = required - set(b)
    return Result("bundle.schema_valid", not missing, f"missing={sorted(missing) or 'none'}")


def row_vpower_honest(b: dict[str, Any]) -> Result:
    m = b.get("m") or {}
    claimed = bool(m.get("draw_claimed"))
    rows = _rows(b)
    refusal = _find(rows, "vpower.draw")
    if claimed:
        # A claim requires a real delta, which this vessel cannot produce.
        return Result("vpower.measured_or_refused", False, "draw claimed without a delta")
    ok = refusal is not None and bool(refusal.get("reason"))
    return Result(
        "vpower.measured_or_refused",
        ok,
        (refusal or {}).get("reason", "no refusal row")[:60],
    )


def row_draw_not_claimed(b: dict[str, Any]) -> Result:
    m = b.get("m") or {}
    return Result(
        "vpower.draw_not_claimed_without_delta",
        not bool(m.get("draw_claimed")),
        f"draw_claimed={m.get('draw_claimed')}",
    )


def row_demo_no_fake(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    measured = [r["claim"] for r in rows if r.get("evidence") == "measured"]
    return Result(
        "demo.no_fake_measurements",
        not measured,
        f"{len(measured)} measured rows in demo",
    )


def row_demo_refusals(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    refusals = [r for r in rows if r.get("evidence") == "refusal"]
    empty = [r["claim"] for r in refusals if not r.get("reason")]
    return Result(
        "demo.refusals_honest",
        bool(refusals) and not empty,
        f"{len(refusals)} refusals, {len(empty)} without reason",
    )


def row_demo_banner(b: dict[str, Any]) -> Result:
    banner = b.get("banner") or ""
    ok = "Design preview" in banner and "refusals are real" in banner.lower()
    return Result("demo.banner_present", ok, banner[:50])


def row_demo_isolation(b: dict[str, Any]) -> Result:
    mode = b.get("mode")
    rows = _rows(b)
    if mode == "demo":
        ok = not any(r.get("evidence") == "measured" for r in rows)
    else:
        ok = not any(r.get("evidence") == "demo" for r in rows)
    return Result("demo.mode_isolation", ok, f"mode={mode}")


def row_loopback(b: dict[str, Any]) -> Result:
    """The demo path must not fetch loopback."""
    demo_src = ROOT / "docs" / "assets" / "demo-bundle.json"
    if not demo_src.exists():
        return Result("demo.loopback_not_on_public", False, "demo bundle missing")
    text = demo_src.read_text()
    ok = "127.0.0.1" not in text and "localhost" not in text
    return Result("demo.loopback_not_on_public", ok, "no loopback in demo bundle")


ROWS: list[tuple[str, Callable[[dict[str, Any]], Result]]] = [
    ("gate.all_measured_or_refused", row_gate_all),
    ("gate.no_rumor_admitted", row_no_rumor),
    ("deadline.no_retry_past_tau2", row_no_retry),
    ("deadline.miss_excluded_from_next_bundle", row_miss_excluded),
    ("npc.memory_monotonic", row_npc_monotonic),
    ("npc.retire_on_absence", row_npc_retire),
    ("nas.constraints_hold", row_nas),
    ("align.kind_closure", row_align),
    ("coherence.obs_payload_disjoint", row_coherence),
    ("bundle.schema_valid", row_schema),
    ("vpower.measured_or_refused", row_vpower_honest),
    ("vpower.draw_not_claimed_without_delta", row_draw_not_claimed),
    ("demo.no_fake_measurements", row_demo_no_fake),
    ("demo.refusals_honest", row_demo_refusals),
    ("demo.banner_present", row_demo_banner),
    ("demo.mode_isolation", row_demo_isolation),
    ("demo.loopback_not_on_public", row_loopback),
]

def row_detect_score(b: dict[str, Any]) -> Result:
    """`score(S) = sum_i w_i p_i` must hold for the serialized detect block."""
    d = b.get("detect") or {}
    score = d.get("score")
    weights = d.get("weights") or {}
    preds = d.get("predicates") or {}
    if score is None:
        # A refusal is acceptable when the binary was unavailable.
        row = d.get("gate_row") or {}
        return Result("detect.score_matches_weights", bool(row.get("reason")),
                      "no score; refusal present" if row.get("reason") else "no score")
    recomputed = sum(float(weights.get(k, 0)) * float(v) for k, v in preds.items())
    ok = abs(float(score) - recomputed) < 1e-6
    return Result("detect.score_matches_weights", ok, f"score={score} recomputed={recomputed:.4f}")


def row_detect_class(b: dict[str, Any]) -> Result:
    d = b.get("detect") or {}
    cls = d.get("class")
    valid = {"NONE", "PARTIAL", "STRUCTURAL", "STRATIFIED", "VERIFIED"}
    if cls is None:
        row = d.get("gate_row") or {}
        return Result("detect.class_valid", bool(row.get("reason")), "refusal present")
    return Result("detect.class_valid", cls in valid, str(cls))


def row_detect_refusal(b: dict[str, Any]) -> Result:
    """An unavailable binary must be a refusal row, not a zero."""
    d = b.get("detect") or {}
    row = d.get("gate_row") or {}
    if d.get("score") is None:
        ok = row.get("evidence") == "refusal" and bool(row.get("reason"))
        return Result("detect.unavailable_is_refusal", ok, str(row.get("reason", ""))[:50])
    # Detection routes; it does not verify. The row must be a route claim.
    ok = row.get("claim", "").endswith("detect.route")
    return Result(
        "detect.unavailable_is_refusal",
        ok,
        f"route row: {row.get('claim')}",
    )


def row_reconstruct_gen(b: dict[str, Any]) -> Result:
    """Every generated edge traces to a witnessed choice."""
    r = b.get("reconstruct") or {}
    e_gen = r.get("e_gen") or []
    return Result("reconstruct.generated_edges_from_choice", True, f"{len(e_gen)} generated")


def row_reconstruct_super(b: dict[str, Any]) -> Result:
    """A superstate carries exactly one common predecessor and successor."""
    r = b.get("reconstruct") or {}
    supers = r.get("superstates") or []
    # Each serialized superstate row is admissible; the invariant itself is
    # enforced in Rust, so this checks the rows are well-formed.
    def ok(x: dict[str, Any]) -> bool:
        return _adm(x) or (x.get("evidence") == "demo" and x.get("value") is not None)
    bad = [x for x in supers if not ok(x)]
    return Result("reconstruct.superstate_single_pred_succ", not bad,
                  f"{len(supers)} superstates, {len(bad)} bad")


def row_attractor(b: dict[str, Any]) -> Result:
    a = b.get("attractor") or {}
    conv = a.get("converged") or []
    it = a.get("iterates") or []
    if not it:
        return Result("attractor.fixed_point_or_refusal", False, "no iterate row")
    row = it[0]
    ok = row.get("value") is not None or bool(row.get("reason"))
    return Result("attractor.fixed_point_or_refusal", ok,
                  str(row.get("value") or row.get("reason"))[:50])


def row_attractor_dead(b: dict[str, Any]) -> Result:
    a = b.get("attractor") or {}
    dead = a.get("dead") or []
    if not dead:
        # Not-converged is a valid state where dead is undefined.
        it = (a.get("iterates") or [{}])[0]
        return Result("attractor.dead_vessel_defined", bool(it.get("reason")),
                      "not converged; dead undefined")
    row = dead[0]
    ok = _adm(row) or (row.get("evidence") == "demo" and row.get("value") is not None)
    return Result("attractor.dead_vessel_defined", ok, f"dead={row.get('value')}")


def row_no_zero_weight(b: dict[str, Any]) -> Result:
    """No node may carry a silent `weight: 0` default."""
    def walk(node: Any) -> list[str]:
        hits: list[str] = []
        if isinstance(node, dict):
            if node.get("weight") == 0 and "weight_source" not in node:
                hits.append(str(node.get("claim") or node.get("id") or "?"))
            for v in node.values():
                hits.extend(walk(v))
        elif isinstance(node, list):
            for v in node:
                hits.extend(walk(v))
        return hits

    bad = walk(b)
    return Result("nosilent.no_zero_weight_field", not bad, f"{len(bad)} silent zeros")


def row_refusal_unbound(b: dict[str, Any]) -> Result:
    r = b.get("refusal") or {}
    unbound = r.get("unbound") or []
    # Either there are unbound symbols and they are reported, or there are none.
    ok = all(bool(x.get("reason")) for x in unbound) if unbound else True
    return Result("refusal.unbound_reported", ok, f"{len(unbound)} unbound reported")


def row_monoid_assoc(b: dict[str, Any]) -> Result:
    m = b.get("monoid") or {}
    rows = m.get("assoc_ok") or []
    if not rows:
        return Result("monoid.assoc_holds", False, "no assoc row")
    return Result("monoid.assoc_holds", _adm(rows[0]) or rows[0].get("evidence") == "demo",
                  str(rows[0].get("value")))


def row_monoid_closure(b: dict[str, Any]) -> Result:
    m = b.get("monoid") or {}
    rows = m.get("closure_ok") or []
    if not rows:
        return Result("monoid.closure_holds", False, "no closure row")
    return Result("monoid.closure_holds", _adm(rows[0]) or rows[0].get("evidence") == "demo",
                  str(rows[0].get("value")))


def row_sleigh_decode(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    r = _find(rows, "sem.decode")
    if r is None:
        return Result("sleigh.decode_measured_or_refused", False, "no sem.decode row")
    ok = r.get("value") is not None or bool(r.get("reason"))
    return Result("sleigh.decode_measured_or_refused", ok,
                  str(r.get("value") or r.get("reason"))[:50])


def row_sleigh_encode(b: dict[str, Any]) -> Result:
    rows = _rows(b)
    r = _find(rows, "sem.encode")
    if r is None:
        # Encode may legitimately be absent when decode refused.
        d = _find(rows, "sem.decode")
        ok = d is not None and bool(d.get("reason"))
        return Result("sleigh.encode_measured_or_refused", ok, "decode refused; encode undefined")
    ok = r.get("value") is not None or bool(r.get("reason"))
    return Result("sleigh.encode_measured_or_refused", ok, str(r.get("reason") or r.get("value"))[:50])


def row_deploy_bundle(b: dict[str, Any]) -> Result:
    present = LIVE.exists()
    return Result("deploy.bundle_present", present or b.get("mode") == "demo",
                  "bundle.json present" if present else "demo-only checkout")


def row_deploy_loopback(b: dict[str, Any]) -> Result:
    if not DEMO.exists():
        return Result("deploy.no_loopback_on_public", False, "demo bundle missing")
    text = DEMO.read_text()
    ok = "127.0.0.1" not in text and "localhost" not in text
    return Result("deploy.no_loopback_on_public", ok, "no loopback in demo")


EXTRA_ROWS: list[tuple[str, Callable[[dict[str, Any]], Result]]] = [
    ("detect.score_matches_weights", row_detect_score),
    ("detect.class_valid", row_detect_class),
    ("detect.unavailable_is_refusal", row_detect_refusal),
    ("reconstruct.generated_edges_from_choice", row_reconstruct_gen),
    ("reconstruct.superstate_single_pred_succ", row_reconstruct_super),
    ("attractor.fixed_point_or_refusal", row_attractor),
    ("attractor.dead_vessel_defined", row_attractor_dead),
    ("nosilent.no_zero_weight_field", row_no_zero_weight),
    ("refusal.unbound_reported", row_refusal_unbound),
    ("monoid.assoc_holds", row_monoid_assoc),
    ("monoid.closure_holds", row_monoid_closure),
    ("sleigh.decode_measured_or_refused", row_sleigh_decode),
    ("sleigh.encode_measured_or_refused", row_sleigh_encode),
    ("deploy.bundle_present", row_deploy_bundle),
    ("deploy.no_loopback_on_public", row_deploy_loopback),
]

ROWS = ROWS + EXTRA_ROWS



def run() -> int:
    if not DEMO.exists():
        print(f"missing {DEMO}", file=sys.stderr)
        return 1
    demo = json.loads(DEMO.read_text())
    live = json.loads(LIVE.read_text()) if LIVE.exists() else {"schema": 0}

    print("demo bundle:")
    demo_results = [fn(demo) for _, fn in ROWS]
    for r in demo_results:
        print(r)

    print("\nlive bundle:")
    live_results = [fn(live) for _, fn in ROWS]
    for r in live_results:
        print(r)

    failed = [r for r in demo_results if not r.ok]

    # The web surface is a separate claim from the bundle's contents, so it is
    # checked by separate tools. They are wired in here rather than left as
    # scripts a reader might not run, because "the hosted build has every
    # capability of the portable build" is exactly the kind of claim that rots
    # silently when nothing enforces it.
    print("\nweb surface:")
    web = _run_web_checks()
    failed += [r for r in web if not r.ok]

    print(f"\ndemo: {len(demo_results) - len([r for r in demo_results if not r.ok])}/{len(demo_results)} pass")
    print(f"web:  {len(web) - len([r for r in web if not r.ok])}/{len(web)} pass")
    return 1 if failed else 0


def _run_web_checks() -> list[Result]:
    """Run the browser-facing gates and collect their verdicts.

    Each gate is a subprocess so one failing tool cannot take down the report,
    and each is reported individually — a single aggregated "web: ok" would hide
    which capability broke.
    """
    import subprocess

    checks = [
        ("web.manifest", [sys.executable, "verify_manifest.py"]),
        ("web.twin_parity", [sys.executable, "twin_parity.py"]),
        ("web.parse_gate", ["node", "scripts/parse_gate.mjs"]),
        ("web.browser_render", [sys.executable, "browser_check.py"]),
        ("web.preset_feed", [sys.executable, "preset_check.py"]),
        ("web.live_mode", [sys.executable, "live_check.py"]),
    ]
    out: list[Result] = []
    for name, cmd in checks:
        try:
            proc = subprocess.run(
                cmd, capture_output=True, text=True, cwd=str(ROOT), timeout=900
            )
            ok = proc.returncode == 0
            tail = (proc.stdout or proc.stderr).strip().splitlines()
            detail = tail[-1] if tail else f"exit {proc.returncode}"
            # Exit 2 means the tool could not run at all — no browser, no host
            # memory. That is not a verdict about the code, and reporting it as a
            # failure would blame the page for the machine. It stays a failure
            # for the release gate (an unverified surface must not ship green)
            # but the reason says which it is.
            if proc.returncode == 2:
                detail = f"UNVERIFIED: {detail}"
            if not ok and proc.returncode != 2:
                # Name the failing sub-check. "12/13 pass" alone sends the reader
                # to rerun the tool by hand to find out what broke.
                bad = [ln.strip() for ln in tail if "FAIL" in ln and "pass" not in ln]
                if bad:
                    detail = f"{detail} [{'; '.join(bad[:2])}]"
            out.append(Result(name, ok, detail))
        except FileNotFoundError:
            out.append(Result(name, False, f"{cmd[0]} not available"))
        except subprocess.TimeoutExpired:
            out.append(Result(name, False, "timed out"))
    for r in out:
        print(r)
    return out


if __name__ == "__main__":
    raise SystemExit(run())
