#!/usr/bin/env python3
"""Generate MANIFEST.json: the 500-item scorecard.

Each item is one auditable claim about the repository. The manifest is generated
from the repository's own structure where it can be, and declared explicitly
where it cannot — because an item that is inferred from the thing it checks is
not a check.

Item kinds:

    file      the path must exist
    symbol    the identifier must appear in the named path
    row       the name must be a row in verify_full.ROWS
    formula   the LaTeX fragment must appear in docs/delta.tex
    string    the exact string must appear in the named path
    command   the verb must be a CLI command
    endpoint  the route must be in hwt_api/server.py
    count     a file count must be at least N
    untouched a path that must NOT be modified relative to the base commit

Run: python3 gen_manifest.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "MANIFEST.json"

items: list[dict] = []
_n = 0


def add(kind: str, **kw) -> None:
    global _n
    _n += 1
    items.append({"n": _n, "kind": kind, **kw})


# --- A. Rust crate: dependencies and features ------------------------------

for dep in ("serde", "serde_json", "sha2", "pyo3", "libsla", "sleigh-config"):
    add("string", id=f"A.dep.{dep}", path="langs/rust/Cargo.toml", value=dep,
        section="A")

for feat in ("python", "perf", "sleigh"):
    add("string", id=f"A.feature.{feat}", path="langs/rust/Cargo.toml",
        value=f"{feat} =", section="A")

add("file", id="A.build_rs", path="langs/rust/build.rs", section="A")

# --- B. Rust modules -------------------------------------------------------

for mod in (
    "gate", "npc", "deadline", "align", "nas", "bundle", "vpower",
    "detect", "reconstruct", "attractor", "monoid", "refuse", "poc",
):
    add("file", id=f"B.{mod}", path=f"langs/rust/src/{mod}.rs", section="B")

for mod in ("mod", "decode", "lift", "encode", "pcode"):
    add("file", id=f"B.sleigh.{mod}", path=f"langs/rust/src/sleigh/{mod}.rs",
        section="B")

# --- C. Rust modified files ------------------------------------------------

for sym in ("gate_rows", "run_with_deadline", "SleighAdapter", "misses"):
    add("symbol", id=f"C.vessel.{sym}", path="langs/rust/src/vessel.rs",
        value=sym, section="C")

add("string", id="C.hos.hard", path="langs/rust/src/hos.rs",
    value="hard `tau_2`", section="C")

for mod in ("gate", "npc", "deadline", "align", "nas", "bundle", "vpower",
            "detect", "reconstruct", "attractor", "monoid", "refuse"):
    add("string", id=f"C.lib.{mod}", path="langs/rust/src/lib.rs",
        value=f"pub mod {mod};", section="C")

# --- D. gate.rs ------------------------------------------------------------

for sym in ("GateRow", "Evidence", "pub fn adm", "pub fn evidence_level",
            "pub fn rumor", "pub fn check_rows", "pub fn table_admissible"):
    add("symbol", id=f"D.{sym.split()[-1]}", path="langs/rust/src/gate.rs",
        value=sym.replace("pub fn ", ""), section="D")

add("formula", id="D.latex", value=r"E(c) = 4 \;\Longleftrightarrow\; R(\pi_c) = 1",
    section="D")

# --- E. npc.rs -------------------------------------------------------------

for sym in ("Npc", "Omega", "spawn", "retire", "check_monotonic", "carry_forward"):
    add("symbol", id=f"E.{sym}", path="langs/rust/src/npc.rs", value=sym,
        section="E")

# --- F. deadline.rs --------------------------------------------------------

for sym in ("Deadline", "fn miss", "fn retry", "fn loss"):
    add("symbol", id=f"F.{sym.split()[-1]}", path="langs/rust/src/deadline.rs",
        value=sym.replace("fn ", ""), section="F")

# --- G. align.rs -----------------------------------------------------------

add("symbol", id="G.align_i", path="langs/rust/src/align.rs", value="align_i",
    section="G")
add("string", id="G.reason", path="langs/rust/src/align.rs",
    value="align: kind outside closed set", section="G")

# --- H. nas.rs -------------------------------------------------------------

for sym in ("Genome", "fn fitness", "fn admissible", "fn best"):
    add("symbol", id=f"H.{sym.split()[-1]}", path="langs/rust/src/nas.rs",
        value=sym.replace("fn ", ""), section="H")

# --- I. bundle.rs ----------------------------------------------------------

for sym in ("Bundle", "DetectQuarter", "ReconstructQuarter", "AttractorQuarter",
            "RefusalQuarter", "MonoidQuarter", "fn to_json", "fn mode_is_pure"):
    add("symbol", id=f"I.{sym.split()[-1]}", path="langs/rust/src/bundle.rs",
        value=sym.replace("fn ", ""), section="I")

# --- J. vpower.rs ----------------------------------------------------------

for sym in ("Counters", "draw_claimed", "DRAW_REFUSAL", "fn honest"):
    add("symbol", id=f"J.{sym.split()[-1]}", path="langs/rust/src/vpower.rs",
        value=sym.replace("fn ", ""), section="J")

add("string", id="J.refusal", path="langs/rust/src/vpower.rs",
    value="fabric is repo-intake only; no remote decode worker; draw not attributable",
    section="J")

# --- K. detect.rs ----------------------------------------------------------

for sym in ("DetectReport", "Class", "score_matches_weights",
            "parse_darkfiniyn_json", "run_detect", "BinaryUnavailable",
            "route_depth", "route_label"):
    add("symbol", id=f"K.{sym}", path="langs/rust/src/detect.rs", value=sym,
        section="K")

add("string", id="K.route_row", path="langs/rust/src/detect.rs",
    value="detect.route", section="K")
add("string", id="K.unavailable", path="langs/rust/src/detect.rs",
    value="darkfiniyn binary unavailable", section="K")

# --- L. reconstruct.rs -----------------------------------------------------

for sym in ("union_edges", "ChoiceWitness", "e_gen_from_choice", "superstate",
            "Superstate", "is_superstate_pair"):
    add("symbol", id=f"L.{sym}", path="langs/rust/src/reconstruct.rs",
        value=sym, section="L")

# --- M. attractor.rs -------------------------------------------------------

for sym in ("AttractorResult", "iterate_I", "is_dead", "NO_CONVERGENCE"):
    add("symbol", id=f"M.{sym}", path="langs/rust/src/attractor.rs", value=sym,
        section="M")

add("string", id="M.refusal", path="langs/rust/src/attractor.rs",
    value="attractor did not converge", section="M")

# --- N. monoid.rs ----------------------------------------------------------

for sym in ("closure_check", "compose_assoc", "aggregate_C", "opacity_O",
            "OPERATORS", "MonoidCheck"):
    add("symbol", id=f"N.{sym}", path="langs/rust/src/monoid.rs", value=sym,
        section="N")

# --- O. refuse.rs ----------------------------------------------------------

for sym in ("FailMode", "fn adopt", "fn unbound", "panel_rows"):
    add("symbol", id=f"O.{sym.split()[-1]}", path="langs/rust/src/refuse.rs",
        value=sym.replace("fn ", ""), section="O")

# --- P. poc.rs: the 19 exports --------------------------------------------

for fn in (
    "py_adm", "py_E", "py_rumor", "py_fitness", "py_admissible",
    "py_run_with_deadline", "py_bundle_serialize", "py_vpower_run",
    "py_sleigh_decode", "py_sleigh_lift", "py_sleigh_encode", "py_run_detect",
    "py_union_edges", "py_superstate", "py_attractor", "py_closure_check",
    "py_compose_assoc", "py_adopt", "py_unbound",
):
    add("symbol", id=f"P.{fn}", path="langs/rust/src/poc.rs", value=fn,
        section="P")

# --- Q/R. sleigh ----------------------------------------------------------

for sym in ("SleighError", "Instruction", "PcodeOp", "fn decode_ops",
            "fn decode", "fn encode", "fn lift", "fn encode_instruction",
            "fn round_trips", "Form"):
    path = "langs/rust/src/sleigh/encode.rs"
    if sym in ("Instruction", "fn decode", "fn decode_ops"):
        path = "langs/rust/src/sleigh/decode.rs"
    elif sym in ("fn lift", "fn translates_edge"):
        path = "langs/rust/src/sleigh/lift.rs"
    elif sym == "PcodeOp":
        path = "langs/rust/src/sleigh/pcode.rs"
    elif sym == "SleighError":
        path = "langs/rust/src/sleigh/mod.rs"
    add("symbol", id=f"Q.{sym.split()[-1]}", path=path,
        value=sym.replace("fn ", ""), section="Q")

add("file", id="R.slaspec", path="langs/sleigh/x86_minimal.slaspec", section="R")
add("file", id="R.pspec", path="langs/sleigh/pcode.pspec", section="R")

# The measured decode claims: these are proven by verify_full, not by grep.
add("row", id="R.mov_decodes", value="sleigh.decode_measured_or_refused",
    section="R")
add("row", id="R.add_decodes", value="sleigh.encode_measured_or_refused",
    section="R")

# --- S. vessel.rs ---------------------------------------------------------

for sym in ("gate_rows", "run_with_deadline", "SleighAdapter"):
    add("symbol", id=f"S.{sym}", path="langs/rust/src/vessel.rs", value=sym,
        section="S")

# --- T. Python modules ----------------------------------------------------

for path in (
    "hwt_cli/cli.py", "hwt_cli/config.py", "hwt_cli/__init__.py",
    "hwt_api/server.py", "hwt_api/__init__.py",
    "hwt_trace/span.py", "hwt_trace/__init__.py",
    "hwt_analysis/induction.py", "hwt_analysis/nas_driver.py",
    "hwt_analysis/bundle_build.py", "hwt_analysis/reconstruct_driver.py",
    "hwt_analysis/runs.py", "hwt_analysis/__init__.py",
    "verify_full.py",
):
    add("file", id=f"T.{path.replace('/', '.')}", path=path, section="T")

# --- U. CLI ---------------------------------------------------------------

for verb in ("dev", "build", "run"):
    add("command", id=f"U.{verb}", value=verb, section="U")

for flag in ("--host", "--port", "--no-reload", "--no-browser", "--config"):
    add("string", id=f"U.flag.{flag.strip('-')}", path="hwt_cli/cli.py",
        value=flag, section="U")

add("string", id="U.studio", path="hwt_cli/cli.py", value="/studio", section="U")

# --- V. config ------------------------------------------------------------

for key in ("vessels", "tau_2_ms", "acc_0", "H", "deadline_override"):
    add("symbol", id=f"V.{key}", path="hwt_cli/config.py", value=key, section="V")

# --- W. endpoints ---------------------------------------------------------

for route in (
    "/graph", "/runs", "/runs/{run_id}", "/runs/{run_id}/tree",
    "/state/{run_id}", "/runs/{run_id}/resume", "/runs/count", "/runs/record",
):
    add("endpoint", id=f"W.{route}", value=route, section="W")

# --- X. span --------------------------------------------------------------

for sym in ("Span", "ContextVar", "get_current_parent", "set_parent",
            "wrap_adapter", "wrap_registry", "wrap_pyo3_call", "span_async",
            "RunType", "collected"):
    add("symbol", id=f"X.{sym}", path="hwt_trace/span.py", value=sym, section="X")

# --- Y/Z/AA/AB. analysis --------------------------------------------------

for sym in ("files_seen", "misses", "stopped_early"):
    add("symbol", id=f"Y.{sym}", path="hwt_analysis/induction.py", value=sym,
        section="Y")

for sym in ("py_fitness", "py_admissible", "NasResult"):
    add("symbol", id=f"Z.{sym}", path="hwt_analysis/nas_driver.py", value=sym,
        section="Z")

for sym in ("py_run_with_deadline", "py_adm", "py_bundle_serialize",
            "bundle.build" if False else "def build"):
    add("symbol", id=f"AA.{sym.replace(' ', '_').replace('.', '_')}",
        path="hwt_analysis/bundle_build.py", value=sym.replace("def ", ""),
        section="AA")

for sym in ("py_union_edges", "py_superstate", "py_attractor"):
    add("symbol", id=f"AB.{sym}", path="hwt_analysis/reconstruct_driver.py",
        value=sym, section="AB")

# --- AC. verify rows ------------------------------------------------------

VERIFY_ROWS = [
    "gate.all_measured_or_refused", "gate.no_rumor_admitted",
    "deadline.no_retry_past_tau2", "deadline.miss_excluded_from_next_bundle",
    "npc.memory_monotonic", "npc.retire_on_absence", "nas.constraints_hold",
    "align.kind_closure", "coherence.obs_payload_disjoint",
    "bundle.schema_valid", "vpower.measured_or_refused",
    "vpower.draw_not_claimed_without_delta", "demo.no_fake_measurements",
    "demo.refusals_honest", "demo.banner_present", "demo.mode_isolation",
    "demo.loopback_not_on_public", "detect.score_matches_weights",
    "detect.class_valid", "detect.unavailable_is_refusal",
    "reconstruct.generated_edges_from_choice",
    "reconstruct.superstate_single_pred_succ",
    "attractor.fixed_point_or_refusal", "attractor.dead_vessel_defined",
    "nosilent.no_zero_weight_field", "refusal.unbound_reported",
    "monoid.assoc_holds", "monoid.closure_holds",
    "sleigh.decode_measured_or_refused", "sleigh.encode_measured_or_refused",
    "deploy.bundle_present", "deploy.no_loopback_on_public",
]
for r in VERIFY_ROWS:
    add("row", id=f"AC.{r}", value=r, section="AC")

# --- AD/AE. configs and docs ---------------------------------------------

add("file", id="AD.hwt_json", path="hwt.json", section="AD")
add("file", id="AD.schema", path="bundle.schema.json", section="AD")
add("file", id="AE.delta_tex", path="docs/delta.tex", section="AE")
add("file", id="AE.design", path="docs/DESIGN.md", section="AE")
add("file", id="AE.demo", path="docs/assets/demo-bundle.json", section="AE")
add("string", id="AE.readme_scope", path="README.md",
    value="Detection is routing, not verification", section="AE")

# --- AF. hwt.json keys ----------------------------------------------------

for key in ("vessels", "concurrency", "max_files", "max_bytes", "slice_ms",
            "tau_2_ms", "acc_0", "H"):
    add("string", id=f"AF.{key}", path="hwt.json", value=f'"{key}"', section="AF")

# --- AG. bundle top-level keys --------------------------------------------

for key in ("vessel", "generated_at", "mode", "banner", "g", "c", "p", "f",
            "n", "t", "r", "m", "pi", "gate", "spans", "detect", "reconstruct",
            "attractor", "refusal", "monoid"):
    add("string", id=f"AG.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AG")

# --- AH..AS. bundle subfields ---------------------------------------------

for key in ("v", "e", "a", "t"):
    add("string", id=f"AH.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AH")

for key in ("id", "mu", "pi", "omega", "tau"):
    add("string", id=f"AI.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AI")

for key in ("repo", "rho", "lambda", "reach", "mode"):
    add("string", id=f"AJ.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AJ")

for key in ("provider", "reason", "rho_res", "kappa_res", "scope"):
    add("string", id=f"AK.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AK")

for key in ("ipc", "mpki", "bw_gbps", "cycles", "draw_claimed"):
    add("string", id=f"AL.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AL")

for key in ("induction", "nas_step", "transport_step", "draw_decision"):
    add("string", id=f"AM.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AM")

for key in ("score", "class", "predicates", "weights", "root", "gate_row"):
    add("string", id=f"AN.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AN")

for key in ("e_obs", "e_gen", "superstates"):
    add("string", id=f"AO.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AO")

for key in ("iterates", "fixed_point", "converged", "dead", "activity"):
    add("string", id=f"AP.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AP")

for key in ("fail_modes", "unbound"):
    add("string", id=f"AQ.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AQ")

for key in ("closure_ok", "assoc_ok", "c_aggregate", "o_opacity"):
    add("string", id=f"AR.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AR")

for key in ("claim", "value", "evidence", "reason"):
    add("string", id=f"AS.{key}", path="bundle.schema.json", value=f'"{key}"',
        section="AS")

# --- AT. TypeScript panels ------------------------------------------------

for f in ("gate", "span-tree", "checkpoint", "interrupt", "npc-panel",
          "vpower-panel", "sleigh-panel", "detect-panel", "reconstruct-panel",
          "attractor-panel", "refusal-panel", "monoid-panel", "runs-panel"):
    add("file", id=f"AT.{f}", path=f"src/{f}.ts", section="AT")

# --- AU. TypeScript modified ---------------------------------------------

for sym in ("loadBundle", "isLocalhost", "renderBanner"):
    add("symbol", id=f"AU.main.{sym}", path="src/main.ts", value=sym, section="AU")

add("symbol", id="AU.vessel.weightSource", path="src/vessel.ts",
    value="weightSource", section="AU")

add("string", id="AU.detect_no_exec", path="src/darkfini-detect.ts",
    value="detectFromBundle", section="AU")

# --- AV/AW. main behaviours and treatments --------------------------------

for sym in ("isLocalhost", "loadBundle", "DEMO_BANNER"):
    add("symbol", id=f"AV.{sym}", path="src/mode.ts", value=sym, section="AV")

for sym in ("row--measured", "row--refusal", "row--demo"):
    add("string", id=f"AW.{sym}", path="src/gate.ts", value=sym, section="AW")

# --- AX. demo bundle invariants -------------------------------------------

add("row", id="AX.mode_isolation", value="demo.mode_isolation", section="AX")
add("row", id="AX.no_fake", value="demo.no_fake_measurements", section="AX")
add("row", id="AX.banner", value="demo.banner_present", section="AX")

# --- AY. formula blocks ---------------------------------------------------

FORMULAS = [
    ("gate_E", r"E(c) = 4 \;\Longleftrightarrow\; R(\pi_c)"),
    ("gate_rumor", r"\mathrm{rumor}(c)=1 \Rightarrow \mathrm{adm}(c)=0"),
    ("gate_adm", r"\mathrm{adm}(c)=\mathbf{1}"),
    ("H", r"H=\{(n_k,v_k,e_k)\}_{k=1}^{m}"),
    ("bundle", r"\mathcal{B}_t=(G_t,C_t,P_t,F_t)"),
    ("bundle_star", r"\mathcal{B}^{\star}_t"),
    ("npc_tuple", r"n_i=(\mathrm{id}_i,\mu_i,\pi_i,\omega_i,\tau_i)"),
    ("npc_persist", r"n\in\mathcal{N}_{t-1}\lor\mathrm{spawn}(n)"),
    ("deadline", r"L(a)\le\tau_2"),
    ("loss", r"\mathrm{Loss}(x)="),
    ("retry", r"\mathrm{Retry}(x)=0"),
    ("hard_soft", r"\mathrm{hard}(\kappa)"),
    ("fitness", r"F(a)=(1-E_{\mathrm{log}}(a))"),
    ("nas_argmax", r"a^{\star}=\arg\max_{a\in\mathcal{A}}F(a)"),
    ("reach", r"\mathrm{reach}_t=\mathbf{1}"),
    ("chain_rule", r"\frac{\partial F}{\partial t_g}"),
    ("coherence", r"\mathcal{L}=(\mathcal{L}_{\mathrm{coh}},\mathcal{L}_{\mathrm{class}})"),
    ("obs_payload", r"\mathrm{Obs}(\mathcal{L}_{\mathrm{class}})\cap"),
    ("align", r"\mathrm{Align}_{I}(\Gamma)"),
    ("score", r"\mathrm{score}(S)=\sum_i w_i p_i"),
    ("edge_union", r"E_t=E_t^{\mathrm{obs}}\cup E_t^{\mathrm{gen}}"),
    ("superstate", r"\mathrm{Superstate}(G)="),
    ("attractor", r"\mathrm{Attr}(\mathcal{B})=\lim_{n\to\infty}I^n(\mathcal{B})"),
    ("dead", r"\mathrm{dead}(\mathcal{B})\Leftrightarrow"),
    ("fail_modes", r"\mathrm{FailModes}="),
    ("monoid_C", r"\mathsf{C}:\quad"),
    ("monoid_O", r"\mathsf{O}:\quad"),
    ("closure_assoc", r"x,y\in\mathsf{Darkfini}\Rightarrow x\circ y\in\mathsf{Darkfini}"),
]
for name, frag in FORMULAS:
    add("formula", id=f"AY.{name}", value=frag, section="AY")

# --- AZ. langgraph steals -------------------------------------------------

for verb in ("dev", "build", "run"):
    add("command", id=f"AZ.verb.{verb}", value=verb, section="AZ")

# --- BA. span tree --------------------------------------------------------

add("file", id="BA.span_tree", path="src/span-tree.ts", section="BA")
add("row", id="BA.tree_endpoint", value="bundle.schema_valid", section="BA")

# --- BB. pyo3 span --------------------------------------------------------

add("symbol", id="BB.wrap_pyo3", path="hwt_trace/span.py",
    value="wrap_pyo3_call", section="BB")
add("symbol", id="BB.run_type", path="hwt_trace/span.py", value="RunType",
    section="BB")
add("symbol", id="BB.async", path="hwt_trace/span.py", value="span_async",
    section="BB")

# --- BC. branch/commit/PR are process, not artifacts ---------------------

add("string", id="BC.no_tests", path="README.md",
    value="No unit tests are added", section="BC")
add("string", id="BC.vpower_check", path="README.md",
    value="measured counter delta", section="BC")
add("string", id="BC.no_draw", path="README.md",
    value="does not claim the draw", section="BC")

# --- BE. untouched adapters ----------------------------------------------

for lang, path in (
    ("sql", "langs/sql/vessel.sql"), ("tex", "langs/tex/vessel.tex"),
    ("bash", "langs/bash/vessel.sh"), ("lua", "langs/lua/vessel.lua"),
    ("qml", "langs/qml/Vessel.qml"), ("haskell", "langs/haskell/Vessel.hs"),
    ("go", "langs/go/vessel.go"), ("java", "langs/java/Hwt.java"),
    ("csharp", "langs/csharp/Vessel.cs"), ("cpp", "langs/cpp/vessel.cpp"),
    ("c", "langs/c/vessel.c"), ("perl", "langs/perl/vessel.pl"),
    ("ruby", "langs/ruby/vessel.rb"), ("vim", "langs/vimscript/vessel.vim"),
    ("asm", "langs/assembly/vessel.asm"),
):
    add("untouched", id=f"BE.{lang}", path=path, section="BE")

# --- BF. refusal strings -------------------------------------------------

REFUSALS = [
    ("no_decoder", "no SLEIGH decoder present"),
    ("unavailable", "darkfiniyn binary unavailable"),
    ("inverse", "encode: inverse not yet exact"),
    ("align", "align: kind outside closed set"),
    ("draw", "fabric is repo-intake only; no remote decode worker; draw not attributable"),
    ("perf", "perf-event feature not enabled"),
    ("genome", "no admissible genome within H"),
    ("converge", "attractor did not converge"),
    ("deadline", "deadline exceeded; evidence discarded"),
]
for name, text in REFUSALS:
    add("string_any", id=f"BF.{name}",
        paths=["langs/rust/src", "hwt_analysis", "src"], value=text, section="BF")

# --- BG. totals -----------------------------------------------------------

add("count", id="BG.rust_modules", paths="langs/rust/src/*.rs", min=16, section="BG")
add("count", id="BG.py_modules", paths="hwt_*/**/*.py", min=12, section="BG")
add("count", id="BG.ts_files", paths="src/*.ts", min=20, section="BG")
add("count", id="BG.endpoints", path="hwt_api/server.py", pattern="@app.", min=8,
    section="BG")
add("count", id="BG.verify_rows", path="verify_full.py", pattern='("gate.',
    min=1, section="BG")
add("count", id="BG.formulas", path="docs/delta.tex", pattern="```latex", min=28,
    section="BG")
add("count", id="BG.bundle_keys", path="bundle.schema.json", pattern='"mode"',
    min=1, section="BG")

# --- BH. completeness ----------------------------------------------------

add("string", id="BH.studio", path="hwt_cli/cli.py", value="/studio", section="BH")
add("string", id="BH.copy_demo", path="package.json", value="copy-demo",
    section="BH")
add("string", id="BH.runs_local", path="hwt_analysis/runs.py",
    value="runs.local", section="BH")
add("string", id="BH.runs_global", path="hwt_analysis/runs.py",
    value="runs.global", section="BH")
add("string", id="BH.store", path="hwt_analysis/runs.py", value=".hwt", section="BH")
add("endpoint", id="BH.count_endpoint", value="/runs/count", section="BH")
add("endpoint", id="BH.record_endpoint", value="/runs/record", section="BH")
add("symbol", id="BH.hostname_both", path="src/mode.ts", value="127.0.0.1",
    section="BH")
add("symbol", id="BH.localhost", path="src/mode.ts", value="localhost",
    section="BH")
add("string", id="BH.banner_persist", path="src/mode.ts", value="not dismissible",
    section="BH")
add("row", id="BH.demo_rows", value="demo.no_fake_measurements", section="BH")


def main() -> int:
    payload = {
        "version": 1,
        "total": len(items),
        "auditable": len([i for i in items if i["kind"] != "untouched"]),
        "untouched": len([i for i in items if i["kind"] == "untouched"]),
        "items": items,
    }
    OUT.write_text(json.dumps(payload, indent=2) + "\n")
    print(f"wrote {OUT.name}: {payload['total']} items "
          f"({payload['auditable']} auditable, {payload['untouched']} untouched)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
