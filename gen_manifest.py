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

for dep in ("serde", "serde_json", "pyo3", "libsla", "sleigh-config"):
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

for mod in ("mod", "decode", "lift", "encode", "pcode", "twin"):
    add("file", id=f"B.sleigh.{mod}", path=f"langs/rust/src/sleigh/{mod}.rs",
        section="B")

# --- C. Rust modified files ------------------------------------------------

for sym in ("gate_rows", "run_with_deadline", "SleighAdapter", "misses"):
    add("symbol", id=f"C.vessel.{sym}", path="langs/rust/src/vessel.rs",
        value=sym, section="C")

add("string", id="C.hos.hard", path="langs/rust/src/hos.rs",
    value="hard `tau_2`", section="C")

for mod in ("gate", "npc", "deadline", "align", "nas", "bundle", "vpower",
            "detect", "reconstruct", "attractor", "monoid", "refuse", "support"):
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

# Detection is read from the bundle, never executed. The original item pinned
# `detectFromBundle` in `darkfini-detect.ts`, which was dead code — tree-shaken
# out of every build — so the claim rested on a file no visitor ever loaded.
# `detect-panel.ts` is the real reader, and this pins the property there.
add("string", id="AU.detect_no_exec", path="src/detect-panel.ts",
    value="export interface DetectQuarter", section="AU")
add("absent", id="AU.detect_no_shell", path="src/detect-panel.ts",
    pattern="child_process", section="AU")
add("absent", id="AU.detect_no_exec_call", path="src/detect-panel.ts",
    pattern="exec(", section="AU")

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

# --- BI..BZ. signature audits ---------------------------------------------
#
# A `signature` item is a stronger check than a `symbol` item: it requires the
# exact declaration line, so a function that exists but changed its parameters
# fails. These are generated from the real declarations in the tree, which is
# what makes them cheap to add and hard to fake.

MODULE_SIGS = {
    "gate": [
        "pub fn adm(row: &GateRow) -> bool",
        "pub fn evidence_level(row: &GateRow) -> u8",
        "pub fn rumor(rows: &[GateRow], claim: &str) -> bool",
        "pub fn check_rows(rows: &[GateRow]) -> Vec<String>",
        "pub fn table_admissible(rows: &[GateRow]) -> bool",
    ],
    "npc": [
        "pub fn check_monotonic(prev: &NpcSet, cur: &NpcSet) -> Vec<String>",
        "pub fn check_spawn(prev: &NpcSet, cur: &NpcSet) -> Vec<String>",
        "pub fn check_retire(prev: &NpcSet, cur: &NpcSet) -> Vec<String>",
    ],
    "deadline": [
        "pub fn miss(&self, elapsed_ms: f64) -> bool",
        "pub fn retry(&self, elapsed_ms: f64) -> bool",
        "pub fn loss(&self, elapsed_ms: f64) -> Option<f64>",
    ],
    "align": [
        "pub fn align_i(nodes: &[Node], edges: &[Edge]) -> bool",
        "pub fn align_reason(nodes: &[Node], edges: &[Edge]) -> Option<String>",
    ],
    "nas": [
        "pub fn fitness(outcome: &Outcome, c: &Constraints) -> f64",
        "pub fn admissible(genome: &Genome, outcome: &Outcome, c: &Constraints) -> bool",
    ],
    "reconstruct": [
        "pub fn union_edges(observed: &[Edge], generated: &[Edge]) -> Vec<Edge>",
        "pub fn e_gen_from_choice(witnesses: &[ChoiceWitness]) -> Vec<Edge>",
        "pub fn superstate(graph: &Graph) -> Vec<Superstate>",
    ],
    "attractor": [
        "pub fn iterate_I(x: f64, factor: f64) -> f64",
        "pub fn is_dead(activity: f64, boundary_empty: bool) -> bool",
    ],
    "monoid": [
        "pub fn closure_check(x: &Chain) -> bool",
        "pub fn compose_assoc(x: &Chain, y: &Chain, z: &Chain) -> bool",
        "pub fn aggregate_C(constituents: &[f64]) -> f64",
        "pub fn opacity_O(fixers: &[&str]) -> bool",
    ],
    "refuse": [
        "pub fn unbound(symbols: &[Symbol]) -> Vec<String>",
        "pub fn adopt(symbols: &[Symbol], reported: &[String]) -> bool",
    ],
    "vpower": [
        "pub fn honest(report: &VPowerReport) -> bool",
    ],
}
SIG_SECTION = {
    "gate": "D", "npc": "E", "deadline": "F", "align": "G", "nas": "H",
    "bundle": "I", "vpower": "J", "detect": "K", "reconstruct": "L",
    "attractor": "M", "monoid": "N", "refuse": "O",
}
for mod, sigs in MODULE_SIGS.items():
    for sig in sigs:
        name = sig.split("fn ")[1].split("(")[0]
        add("signature", id=f"BI.{mod}.{name}", path=f"langs/rust/src/{mod}.rs",
            value=sig, section=SIG_SECTION[mod])

PYO3_SIGS = [
    "pub fn py_adm(",
    "pub fn py_E(",
    "pub fn py_rumor(",
    "pub fn py_fitness(",
    "pub fn py_admissible(",
    "pub fn py_run_with_deadline(",
    "pub fn py_bundle_serialize(",
    "pub fn py_vpower_run(",
    "pub fn py_sleigh_decode(",
    "pub fn py_sleigh_lift(",
    "pub fn py_sleigh_encode(",
    "pub fn py_run_detect(",
    "pub fn py_union_edges(",
    "pub fn py_superstate(",
    "pub fn py_attractor(",
    "pub fn py_closure_check(",
    "pub fn py_compose_assoc(",
    "pub fn py_adopt(",
    "pub fn py_unbound(",
]
for sig in PYO3_SIGS:
    name = sig.split("fn ")[1].split("(")[0]
    add("signature", id=f"BJ.{name}", path="langs/rust/src/poc.rs", value=sig,
        section="P")
    add("string", id=f"BJ.reg.{name}", path="langs/rust/src/poc.rs",
        value=f"wrap_pyfunction!({name}", section="P")

SLEIGH_SIGS = [
    ("langs/rust/src/sleigh/decode.rs", "pub fn decode_ops(bytes: &[u8], address: u64)"),
    ("langs/rust/src/sleigh/decode.rs", "pub fn decode(bytes: &[u8], address: u64)"),
    ("langs/rust/src/sleigh/decode.rs", "pub fn probe() -> bool"),
    ("langs/rust/src/sleigh/lift.rs", "pub fn lift(insn: &Instruction)"),
    ("langs/rust/src/sleigh/lift.rs", "pub fn translates_edge(insn: &Instruction)"),
    ("langs/rust/src/sleigh/encode.rs", "pub fn encode_instruction(insn: &Instruction)"),
    ("langs/rust/src/sleigh/encode.rs", "pub fn round_trips(insn: &Instruction)"),
    ("langs/rust/src/sleigh/encode.rs", "pub fn encode(ops: &[PcodeOp])"),
]
for path, sig in SLEIGH_SIGS:
    name = sig.split("fn ")[1].split("(")[0]
    add("signature", id=f"BK.{name}", path=path, value=sig, section="Q")

for sig in (
    "pub fn gate_rows(&self) -> &[GateRow]",
    "pub fn push_gate_row(&mut self, row: GateRow)",
    "pub fn run_with_deadline(",
):
    name = sig.split("fn ")[1].split("(")[0]
    add("signature", id=f"BL.{name}", path="langs/rust/src/vessel.rs", value=sig,
        section="S")

# Endpoint handlers: the route and its function must both exist.
ENDPOINT_SIGS = [
    ("def graph() -> dict[str, Any]:", "/graph"),
    ("def runs() -> dict[str, Any]:", "/runs"),
    ("def run_detail(run_id: str)", "/runs/{run_id}"),
    ("def run_tree(run_id: str)", "/runs/{run_id}/tree"),
    ("def state(run_id: str)", "/state/{run_id}"),
    ("def resume(run_id: str)", "/runs/{run_id}/resume"),
    ("def runs_count() -> dict[str, Any]:", "/runs/count"),
    ("def record_run(", "/runs/record"),
]
for sig, route in ENDPOINT_SIGS:
    name = sig.split("def ")[1].split("(")[0]
    add("signature", id=f"BM.{name}", path="hwt_api/server.py", value=sig,
        section="W")

# Span helpers, which carry the trace contract.
for sig in (
    "def wrap_pyo3_call(name: str, fn: Callable) -> Callable",
    "def collected() -> list[dict[str, Any]]",
    "def get_current_parent() -> str | None",
):
    name = sig.split("def ")[1].split("(")[0]
    add("signature", id=f"BN.{name}", path="hwt_trace/span.py", value=sig,
        section="X")

# Each verify row must have a handler, not just a name in the list.
VERIFY_HANDLERS = [
    "row_gate_all", "row_no_rumor", "row_no_retry", "row_miss_excluded",
    "row_npc_monotonic", "row_npc_retire", "row_nas", "row_align",
    "row_coherence", "row_schema", "row_vpower_honest",
    "row_draw_not_claimed", "row_demo_no_fake", "row_demo_refusals",
    "row_demo_banner", "row_demo_isolation", "row_loopback",
    "row_detect_score", "row_detect_class", "row_detect_refusal",
    "row_reconstruct_gen", "row_reconstruct_super", "row_attractor",
    "row_attractor_dead", "row_no_zero_weight", "row_refusal_unbound",
    "row_monoid_assoc", "row_monoid_closure", "row_sleigh_decode",
    "row_sleigh_encode", "row_deploy_bundle", "row_deploy_loopback",
]
for fn in VERIFY_HANDLERS:
    add("symbol", id=f"BO.{fn}", path="verify_full.py", value=f"def {fn}",
        section="AC")

# The runs store: every public entry point.
for sig in (
    "def runs_dir() -> Path",
    "def record(rec: RunRecord) -> Path",
    "def load_all() -> list[RunRecord]",
    "def new_id() -> str",
    "def rows(surface: str = \"local-dev\") -> list[dict[str, Any]]",
    "def summary(surface: str = \"local-dev\") -> dict[str, Any]",
):
    name = sig.split("def ")[1].split("(")[0]
    add("signature", id=f"BP.{name}", path="hwt_analysis/runs.py", value=sig,
        section="BH")

# The TS panels: each must export its renderer.
TS_RENDERERS = [
    ("gate", "export function renderGateTable"),
    ("span-tree", "export function renderSpanTree"),
    ("checkpoint", "export function renderCheckpoints"),
    ("interrupt", "export function renderInterrupt"),
    ("npc-panel", "export function renderNpcPanel"),
    ("vpower-panel", "export function renderVpowerPanel"),
    ("sleigh-panel", "export function renderSleighPanel"),
    ("detect-panel", "export function renderDetectPanel"),
    ("reconstruct-panel", "export function renderReconstructPanel"),
    ("attractor-panel", "export function renderAttractorPanel"),
    ("refusal-panel", "export function renderRefusalPanel"),
    ("monoid-panel", "export function renderMonoidPanel"),
    ("runs-panel", "export function renderRunsPanel"),
]
for f, sig in TS_RENDERERS:
    add("signature", id=f"BQ.{f}", path=f"src/{f}.ts", value=sig, section="AT")

# The counter contract: local measured, global refused.
add("string", id="BR.local_claim", path="hwt_analysis/runs.py",
    value='"runs.local"', section="BH")
add("string", id="BR.global_claim", path="hwt_analysis/runs.py",
    value='"runs.global"', section="BH")
add("string", id="BR.static_refusal", path="hwt_analysis/runs.py",
    value="static hosting cannot write its own counter", section="BH")
add("string", id="BR.export", path="src/runs-panel.ts", value="hwt-runs-export.json",
    section="BH")
add("string", id="BR.storage_key", path="src/runs-panel.ts", value="hwt.runs.local",
    section="BH")

# The demo bundle must carry the counter rows too.
add("string", id="BS.demo_local", path="docs/assets/demo-bundle.json",
    value='"runs.local"', section="AX")
add("string", id="BS.demo_global", path="docs/assets/demo-bundle.json",
    value='"runs.global"', section="AX")

# The manifest gate itself.
add("file", id="BT.manifest", path="MANIFEST.json", section="BC")
add("file", id="BT.gen", path="gen_manifest.py", section="BC")
add("file", id="BT.verify", path="verify_manifest.py", section="BC")
add("symbol", id="BT.check_signature", path="verify_manifest.py",
    value="check_signature", section="BC")
add("string", id="BT.untouched", path="verify_manifest.py", value="check_untouched",
    section="BC")

# --- CA. the twin channel -------------------------------------------------
#
# The decoder and encoder as one object. These items prove the pair exists, is
# registered, and is exposed to the web build.
add("file", id="CA.twin", path="langs/rust/src/sleigh/twin.rs", section="CA")
for sym in ("pub fn decode", "pub fn encode", "pub fn round_trip",
            "pub fn round_trip_reverse", "pub fn forms", "pub struct Instruction",
            "pub enum Form", "pub const REGISTERS", "TWIN_NO_PARSE",
            "TWIN_NO_ENCODE"):
    add("symbol", id=f"CA.{sym.split()[-1]}", path="langs/rust/src/sleigh/twin.rs",
        value=sym.replace("pub fn ", "").replace("pub const ", "").replace("pub struct ", "").replace("pub enum ", ""),
        section="CA")

for sig in (
    "pub fn decode(bytes: &[u8], address: u64) -> Result<Instruction, String>",
    "pub fn encode(insn: &Instruction) -> Result<Vec<u8>, String>",
    "pub fn round_trip(bytes: &[u8], address: u64) -> Result<Instruction, String>",
    "pub fn round_trip_reverse(insn: &Instruction) -> Result<Instruction, String>",
):
    name = sig.split("fn ")[1].split("(")[0]
    add("signature", id=f"CA.sig.{name}", path="langs/rust/src/sleigh/twin.rs",
        value=sig, section="CA")

add("string", id="CA.registered", path="langs/rust/src/sleigh/mod.rs",
    value="pub mod twin;", section="CA")

for fn in ("py_twin_decode", "py_twin_encode", "py_twin_round_trip", "py_twin_forms"):
    add("symbol", id=f"CA.{fn}", path="langs/rust/src/poc.rs", value=fn, section="CA")
    add("string", id=f"CA.reg.{fn}", path="langs/rust/src/poc.rs",
        value=f"wrap_pyfunction!({fn}", section="CA")

# The web surface for the channel.
add("file", id="CA.panel", path="src/twin-panel.ts", section="CA")
add("signature", id="CA.render", path="src/twin-panel.ts",
    value="export function renderTwinPanel", section="CA")
add("symbol", id="CA.wired", path="src/main.ts", value="renderTwinPanel", section="CA")
# The page and the CLI must agree on the service port. They did not once: the
# page probed 8930-8933 and `hwt dev` bound 2024, so live mode was unreachable
# and nothing caught it because each side was internally consistent.
add("string", id="CA.port_cli", path="hwt_cli/cli.py", value="DEFAULT_PORT = 2024",
    section="CA")
# One list drives both discovery and the fetch. There were two, so breaking the
# probe list left live mode working and a mutation test passed when it should not.
add("string", id="CB3.ports", path="src/mode.ts",
    value="export const SERVICE_PORTS = [2024", section="CB3")
add("string", id="CB3.loopback", path="src/mode.ts",
    value="SERVICE_PORTS[0]", section="CB3")
add("file", id="CB3.live_check", path="live_check.py", section="CB3")
add("string", id="CB3.live_gate", path="verify_full.py", value="web.live_mode",
    section="CB3")
add("endpoint", id="CB3.status", value="/status", section="CB3")
add("endpoint", id="CB3.bundle", value="/bundle", section="CB3")
add("string", id="CB3.cors", path="hwt_api/server.py", value="allow_origin_regex",
    section="CB3")

# --- CB4. the state inspector ---------------------------------------------
#
# `renderCheckpoints` fired `onSelect` into an empty callback, so scrubbing the
# timeline changed the label and nothing else while `/state/{run_id}` sat unused.
add("file", id="CB4.inspector", path="src/state-inspector.ts", section="CB4")
add("string", id="CB4.fetch", path="src/state-inspector.ts",
    value="export async function fetchState", section="CB4")
add("string", id="CB4.wire", path="src/main.ts", value="fetchState(LOOPBACK",
    section="CB4")
add("string", id="CB4.check", path="live_check.py", value="files_seen", section="CB4")

# --- CB5. resume reports its outcome ---------------------------------------
#
# The handler discarded `{resumed, note}` with `.catch(() => {})`, so a refused
# resume and a successful one looked the same to a reader.
add("string", id="CB5.status", path="src/main.ts", value="resume-status",
    section="CB5")
add("string", id="CB5.result", path="src/main.ts", value="result.resumed",
    section="CB5")
add("string", id="CB5.check", path="browser_check.py",
    value="resume reports outcome", section="CB5")

# --- CB6. constructed proofs ----------------------------------------------
#
# The TS twin's constructors were exported and never called, so
# `decode(encode(i)) == i` was proven only for instructions that came out of a
# decode. The Rust twin's reverse test constructs them; the TS side now does too.
add("string", id="CB6.constructors", path="src/twin.ts", value="constructed · ",
    section="CB6")
add("string", id="CB6.count", path="browser_check.py", value="closed >= 9",
    section="CB6")
add("string", id="CA.demo", path="public/assets/demo-bundle.json",
    value='"twin"', section="CA")

# --- CB. browser compatibility -------------------------------------------
#
# The page must render on any browser. These items pin the build target, the
# harness that proves it, and the marker it reads.
#
# The target is `es2020`, not `es2019`: Vite emits `import.meta` and dynamic
# `import()` for Babylon's lazy chunks, and both are ES2020 grammar. The earlier
# `es2019` value did not remove them; it only made the config's claim false, and
# `scripts/parse_gate.mjs` caught that by failing on the entry chunk.
add("file", id="CB.harness", path="browser_check.py", section="CB")
add("string", id="CB.target", path="vite.config.ts", value='target: "es2020"',
    section="CB")
add("string", id="CB.base", path="browser_check.py", value="BASE_NAME", section="CB")
add("string", id="CB.symlink", path="browser_check.py", value="symlink_to",
    section="CB")
add("string", id="CB.marker_load", path="src/main.ts", value="dataset.bundleLoad",
    section="CB")
add("string", id="CB.marker_panels", path="src/main.ts", value="dataset.panels",
    section="CB")
add("string", id="CB.base_url", path="src/mode.ts", value="BASE_URL", section="CB")
for needle in ("panels mounted", "bundle loaded", "run counter rendered",
               "demo banner rendered", "no console errors"):
    add("string", id=f"CB.check.{needle.replace(' ', '_')}", path="browser_check.py",
        value=needle, section="CB")

# The parse gate: a real parser proving the shipped chunks load on old engines.
add("file", id="CB.parse_gate", path="scripts/parse_gate.mjs", section="CB")
add("string", id="CB.parse_floor", path="scripts/parse_gate.mjs", value="const ECMA = 2020",
    section="CB")
for c in ("??=", "||=", "&&="):
    add("string", id=f"CB.ban.{c.replace('?', 'q').replace('|', 'p').replace('&', 'a')}",
        path="scripts/parse_gate.mjs", value=f'["{c}"', section="CB")

# A second engine, measured through its own driver rather than inferred.
add("string", id="CB.gecko", path="browser_check.py", value="geckodriver",
    section="CB")
add("string", id="CB.gecko_check", path="browser_check.py", value="second engine (gecko)",
    section="CB")
add("string", id="CB.persist", path="browser_check.py", value="run counter persists",
    section="CB")

# The vessel is optional. A machine without WebGL — a VM, a kiosk, a browser with
# it disabled — must still get the panels, because the panels are the artifact
# and the vessel is a view of it. Creating the renderer unguarded took the whole
# page down on this VM, which is exactly the "renders on any browser" failure
# this section exists to prevent.
add("string", id="CB.webgl_guard", path="src/main.ts", value="dataset.vessel = \"unavailable\"",
    section="CB")
add("string", id="CB.webgl_optional", path="src/main.ts", value="let renderer: VesselRenderer | null",
    section="CB")
add("string", id="CB.webgl_loop", path="src/main.ts", value="if (renderer) {",
    section="CB")
# Software rasterization, so a machine with no video card still gets a real
# WebGL 2.0 context. `--disable-gpu` removed WebGL entirely, which made the
# vessel vanish while every content check passed.
add("string", id="CB.swiftshader", path="browser_check.py",
    value="--use-angle=swiftshader", section="CB")
add("string", id="CB.vessel_started", path="browser_check.py",
    value="vessel renderer started", section="CB")

# --- CB2. the twin runs in the page --------------------------------------
#
# "The decoder is a twin channel to the encoder, built into helloworldtree"
# means the *browser* has the channel, not a table describing it. These items
# pin the TS twin, its parity harness, and the proof that the page executes it.
add("file", id="CB2.twin_ts", path="src/twin.ts", section="CB2")
add("file", id="CB2.parity", path="twin_parity.py", section="CB2")
add("file", id="CB2.probe", path="scripts/twin_probe.mjs", section="CB2")
for sym in ("export function decode", "export function encode",
            "export function roundTrip", "export function roundTripReverse",
            "export function proveForms", "export const REGISTERS"):
    add("string", id=f"CB2.sym.{sym.split()[-1]}", path="src/twin.ts", value=sym,
        section="CB2")
for s in ("TWIN_NO_PARSE", "TWIN_NO_ENCODE"):
    add("string", id=f"CB2.mark.{s.lower()}", path="src/twin.ts", value=s,
        section="CB2")
for s in ("dataset.forward", "dataset.reverse"):
    add("string", id=f"CB2.attr.{s.split('.')[1]}", path="src/twin-panel.ts",
        value=s, section="CB2")
add("string", id="CB2.panel_runs", path="src/twin-panel.ts", value="proveForms()",
    section="CB2")
add("string", id="CB2.check_ran", path="browser_check.py", value="twin ran in the page",
    section="CB2")
add("string", id="CB2.check_closure", path="browser_check.py", value="twin reported closure",
    section="CB2")
# The parity harness must prove both directions, not just one. `roundTripReverse`
# is the reverse channel, and pinning it here keeps a future edit from quietly
# checking only the forward direction.
add("string", id="CB2.parity_reverse", path="src/twin.ts",
    value="export function roundTripReverse", section="CB2")
add("string", id="CB2.parity_compare", path="twin_parity.py", value="def rust_side",
    section="CB2")
add("string", id="CB2.parity_ts", path="twin_parity.py", value="def ts_side",
    section="CB2")

# --- CC. live presets ----------------------------------------------------
#
# `omarchy-fit`, not `omarchy-fit-delta`: the latter never existed on GitHub and
# every preset feed answered 404 until `bake_presets.py` surfaced it by failing
# to find a local checkout for that remote.
for repo in ("STATUS-Z/helloworldtree", "STATUS-Z/omarchy-fit",
             "STATUS-Z/darkfiniyn", "morluto/rea"):
    add("string", id=f"CC.{repo.replace('/', '.')}", path="src/remote-feed.ts",
        value=repo, section="CC")
    add("string", id=f"CC.btn.{repo.replace('/', '.')}", path="index.html",
        value=repo, section="CC")

# The baked path index. The page can read any file it knows the path of and
# cannot discover paths without the API, so the paths are baked at build time
# from the local checkouts and the bytes still come from the network.
add("file", id="CC.bake", path="bake_presets.py", section="CC")
add("string", id="CC.bake_out", path="bake_presets.py", value="preset-index.json",
    section="CC")
add("string", id="CC.index_load", path="src/remote-feed.ts", value="loadPresetIndex",
    section="CC")
add("string", id="CC.index_use", path="src/remote-feed.ts", value="baked index",
    section="CC")

# The tarball fallback, and the reason it exists rather than being assumed:
# codeload sends `access-control-allow-origin: render.githubusercontent.com`, so
# a page cannot read it. Kept as a last resort that fails honestly.
add("file", id="CC.tarball", path="src/tarball.ts", section="CC")
add("string", id="CC.tar_gz", path="src/tarball.ts", value="DecompressionStream",
    section="CC")
add("string", id="CC.tar_ceil", path="src/remote-feed.ts", value="ARCHIVE_CEILING",
    section="CC")

# Presets must not block the page. Eagerly awaiting four repository feeds ahead of
# every event listener left the intake box and the chips with no handlers for
# minutes, and backgrounding them starved the main thread instead. They are now
# fetched on demand, one per click.
add("string", id="CC.on_demand", path="src/main.ts", value="presets · feed a repository",
    section="CC")
add("string", id="CC.feed_preset", path="src/main.ts", value="const feedPreset",
    section="CC")
add("string", id="CC.status_owner", path="src/main.ts", value="userOwnsStatus",
    section="CC")

# --- CD. the counter as training data ------------------------------------
add("string", id="CD.export", path="hwt_analysis/runs.py", value="runs-export.json",
    section="CD")
add("string", id="CD.hosted", path="hwt_analysis/runs.py", value="hosted_runs",
    section="CD")
add("string", id="CD.merged", path="hwt_analysis/runs.py", value="runs.global.source",
    section="CD")
add("string", id="CD.manual", path="hwt_analysis/runs.py", value="manual export",
    section="CD")
add("string", id="CD.panel_export", path="src/runs-panel.ts",
    value="hwt-runs-export.json", section="CD")
add("symbol", id="CD.summary", path="hwt_analysis/runs.py", value="def summary",
    section="CD")
add("endpoint", id="CD.count", value="/runs/count", section="CD")
add("endpoint", id="CD.record", value="/runs/record", section="CD")

# --- CE. release ---------------------------------------------------------
add("file", id="CE.changelog", path="CHANGELOG.md", section="CE")
add("string", id="CE.version", path="pyproject.toml", value="version = \"1.0.14\"",
    section="CE")
add("string", id="CE.stable", path="README.md", value="Stable", section="CE")

# --- BU. Support surface ---------------------------------------------------
#
# The REA-derived relation: a provider boundary, a selection rule, and a named
# refusal. Every provider is compiled in — no process, no socket, no download —
# so availability is a compile-time fact rather than an environment probe.
add("file", id="BU.support_schema", path="support.schema.json", section="BU")
add("file", id="BU.support_json", path="support.json", section="BU")
add("file", id="BU.support_mod", path="langs/rust/src/support/mod.rs", section="BU")
add("file", id="BU.support_row", path="langs/rust/src/support/row.rs", section="BU")
add("file", id="BU.support_providers", path="langs/rust/src/support/providers.rs",
    section="BU")
add("symbol", id="BU.support_quarter", path="langs/rust/src/support/mod.rs",
    value="pub fn quarter(paths: &[String]) -> Quarter", section="BU")
add("symbol", id="BU.support_adm", path="langs/rust/src/support/row.rs",
    value="pub fn adm_support(row: &GateRow) -> bool", section="BU")
add("signature", id="BU.py_support_quarter", path="langs/rust/src/poc.rs",
    value="pub fn py_support_quarter(paths: Vec<String>) -> PyObject", section="BU")
add("signature", id="BU.bundle_support", path="langs/rust/src/bundle.rs",
    value="pub support: SupportQuarter", section="BU")
add("string", id="BU.schema_ref", path="bundle.schema.json",
    value='"support": { "$ref": "#/$defs/support" }', section="BU")
add("string", id="BU.bundle_key", path="hwt_analysis/bundle_build.py",
    value='"support": support_q', section="BU")

# The provider boundary itself: the trait, the resolution rule, and the five
# refusal names a caller can receive instead of a fabricated measurement.
for sym in ("pub trait Provider", "pub fn resolve", "support.provider_not_compiled",
            "support.provider_unavailable", "support.selection_required",
            "support.parse_refused"):
    add("string", id=f"BU.sym.{sym.split()[-1].replace('.', '_')}",
        path="langs/rust/src/support/providers.rs", value=sym, section="BU")

# The admission invariant, as data: a row is admissible only when measured with a
# nonnegative value, or refused with a nonempty reason.
add("string", id="BU.math.admit", path="support.schema.json", value="admit_support",
    section="BU")
add("string", id="BU.math.coverage", path="support.schema.json", value="coverage",
    section="BU")

# Every provider must be compiled in and none may reach the network or spawn a
# process. These are the structural guarantees that make the surface self-hosted.
add("absent", id="BU.no_http", path="langs/rust/src/support/providers.rs",
    pattern="reqwest", section="BU")
add("absent", id="BU.no_subprocess", path="langs/rust/src/support/providers.rs",
    pattern="Command::new", section="BU")
add("absent", id="BU.no_socket", path="langs/rust/src/support/providers.rs",
    pattern="TcpStream", section="BU")

# The registry's shape, pinned so a target cannot silently lose its provider.
add("string", id="BU.registry.families", path="support.json", value='"families"',
    section="BU")
add("string", id="BU.registry.providers", path="support.json", value='"providers"',
    section="BU")
add("string", id="BU.registry.targets", path="support.json", value='"targets"',
    section="BU")
add("string", id="BU.registry.arch", path="support.json", value='"architectures"',
    section="BU")

# --- BV. the attestation contract ------------------------------------------
#
# A target may not promise more than its provider does. 70 of 89 targets route to
# hwt-static, whose whole analysis is "the head is non-empty", and before this
# rule they claimed extraction that nothing in the binary performs.
add("string", id="BV.attest_field", path="support.json", value='"attestation"',
    section="BV")
add("string", id="BV.attest_fn", path="langs/rust/src/support/mod.rs",
    value="pub fn returns_consistent", section="BV")
add("string", id="BV.attest_row", path="langs/rust/src/support/mod.rs",
    value="support.registry.returns_consistent", section="BV")
add("string", id="BV.attest_math", path="support.schema.json",
    value="returns_consistent", section="BV")
# One field doing two jobs could only be overclaimed or vacuous. `returns` is now
# exactly what the provider establishes (schema-enforced equality); `catalogue`
# is what a deep engine would give, labelled and never counted.
add("string", id="BV.catalogue", path="support.json", value='"catalogue"',
    section="BV")
add("string", id="BV.catalogue_panel", path="src/support-panel.ts",
    value="support__catalogue", section="BV")
add("string", id="BV.equality", path="langs/rust/src/support/mod.rs",
    value="target.returns == spec.attestation", section="BV")

# --- BW. the preset feed ---------------------------------------------------
#
# The presets are the one interaction that does real work, and the path that
# broke twice. `preset_check.py` clicks a button and waits for `live ·`.
add("file", id="BW.preset_check", path="preset_check.py", section="BW")
add("string", id="BW.preset_gate", path="verify_full.py", value="web.preset_feed",
    section="BW")
add("string", id="BW.linux_preset", path="src/remote-feed.ts", value="torvalds/linux",
    section="BW")
add("string", id="BW.api_bake", path="bake_presets.py", value="def api_files",
    section="BW")

# --- BX. build hygiene -----------------------------------------------------
#
# 441 of 498 chunks in docs/assets were orphaned builds that got committed and
# served. The prune runs after every build so the next one cannot inherit them.
add("file", id="BX.prune", path="scripts/prune_chunks.mjs", section="BX")
add("string", id="BX.prune_build", path="package.json", value="prune_chunks.mjs",
    section="BX")

# --- BY. the support panel ------------------------------------------------
#
# The quarter shipped present-in-the-bundle and unrendered, which no bundle
# check catches. The panel and the check that asserts it are the evidence that
# the feature is visible to a visitor.
add("file", id="BY.support_panel", path="src/support-panel.ts", section="BY")
add("string", id="BY.panel_mount", path="src/main.ts",
    value="renderSupportPanel", section="BY")
add("string", id="BY.panel_check", path="browser_check.py",
    value="support surface rendered", section="BY")
add("string", id="BY.demo_quarter", path="docs/assets/demo-bundle.json",
    value='"support"', section="BY")

# --- BZ. the demo bundle's one derived section ----------------------------
#
# The bundle is a curated artifact; its `support` quarter is derived from
# support.json and the Rust surface. Hand-maintaining it guaranteed drift, and
# rewriting every `returns` plus adding `catalogue` both required hand edits.
add("file", id="BZ.sync", path="sync_demo_support.py", section="BZ")
add("string", id="BZ.sync_build", path="package.json", value="sync_demo_support.py",
    section="BZ")
# The twin quarter is derived too. A hand-maintained copy drifts the moment a
# form is added, and nothing else compares the two.
add("string", id="BZ.twin_sync", path="sync_demo_support.py",
    value="def twin_quarter", section="BZ")
add("string", id="BZ.limits_math", path="support.schema.json",
    value="limits_consistent", section="BZ")

# The provider dependencies, so a build cannot quietly drop one.
for dep in ("object", "zip", "tar", "flate2", "gimli", "wasmparser"):
    add("string", id=f"A.dep.{dep}", path="langs/rust/Cargo.toml", value=dep,
        section="A")
for feat in ("support-object", "support-archive", "support-gimli", "support-wasm",
             "support-sleigh"):
    add("string", id=f"A.feature.{feat}", path="langs/rust/Cargo.toml",
        value=f"{feat} =", section="A")


def main() -> int:
    payload = {
        "version": 2,
        "total": len(items),
        "auditable": len([i for i in items if i["kind"] != "untouched"]),
        "untouched": len([i for i in items if i["kind"] == "untouched"]),
        "sections": len({i["section"] for i in items}),
        "items": items,
    }
    OUT.write_text(json.dumps(payload, indent=2) + "\n")
    print(f"wrote {OUT.name}: {payload['total']} items "
          f"({payload['auditable']} auditable, {payload['untouched']} untouched)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
