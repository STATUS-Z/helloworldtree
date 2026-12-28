//! The PyO3 surface.
//!
//! Python owns orchestration; Rust owns the durable logic. This module is the
//! boundary, and it is deliberately thin: each function wraps one Rust call and
//! takes or returns plain Python dicts and primitives. No logic lives here that
//! does not also live in the Rust modules, so there is exactly one
//! implementation of every rule.

use pyo3::prelude::*;
use pyo3::types::{PyDict, PyList};

use crate::align::align_reason;
use crate::bundle::Bundle;
use crate::deadline::Deadline;
use crate::gate::{adm, evidence_level, rumor, Evidence, GateRow};
use crate::nas::{admissible, fitness, Constraints, Genome, Outcome};
use crate::npc::{check_monotonic, Npc, NpcSet, Omega};
use crate::vpower;
use crate::vessel::{Edge, EdgeKind, Node, NodeKind};

/// Build a `GateRow` from primitives and return it as a dict.
#[pyfunction]
#[pyo3(signature = (claim, value=None, evidence="refusal", reason=None))]
pub fn py_gate_row(
    claim: String,
    value: Option<f64>,
    evidence: &str,
    reason: Option<String>,
) -> PyResult<PyObject> {
    let ev = match evidence {
        "measured" => Evidence::Measured,
        "refusal" => Evidence::Refusal,
        "demo" => Evidence::Demo,
        other => {
            return Err(pyo3::exceptions::PyValueError::new_err(format!(
                "unknown evidence: {other}"
            )))
        }
    };
    let row = GateRow {
        claim,
        value,
        evidence: ev,
        reason,
    };
    Ok(row_to_dict(&row))
}

fn row_to_dict(row: &GateRow) -> PyObject {
    Python::with_gil(|py| {
        let d = PyDict::new(py);
        let _ = d.set_item("claim", &row.claim);
        let _ = d.set_item("value", row.value);
        let _ = d.set_item("evidence", row.evidence.as_str());
        let _ = d.set_item("reason", &row.reason);
        d.into_any().unbind()
    })
}

fn dict_to_row(d: &Bound<'_, PyDict>) -> PyResult<GateRow> {
    let claim: String = d
        .get_item("claim")?
        .map(|v| v.extract())
        .transpose()?
        .unwrap_or_default();
    let value: Option<f64> = d.get_item("value")?.and_then(|v| v.extract().ok());
    let evs: String = d
        .get_item("evidence")?
        .map(|v| v.extract())
        .transpose()?
        .unwrap_or_else(|| "refusal".to_string());
    let reason: Option<String> = d.get_item("reason")?.and_then(|v| v.extract().ok());
    let evidence = match evs.as_str() {
        "measured" => Evidence::Measured,
        "demo" => Evidence::Demo,
        _ => Evidence::Refusal,
    };
    Ok(GateRow {
        claim,
        value,
        evidence,
        reason,
    })
}

/// `adm(c)`.
#[pyfunction]
pub fn py_adm(row: &Bound<'_, PyDict>) -> PyResult<bool> {
    Ok(adm(&dict_to_row(row)?))
}

/// `E(c)`.
#[pyfunction]
pub fn py_E(row: &Bound<'_, PyDict>) -> PyResult<u8> {
    Ok(evidence_level(&dict_to_row(row)?))
}

/// `rumor(c)` against a table.
#[pyfunction]
pub fn py_rumor(rows: Vec<Bound<'_, PyDict>>, claim: &str) -> PyResult<bool> {
    let parsed: PyResult<Vec<GateRow>> = rows.iter().map(dict_to_row).collect();
    Ok(rumor(&parsed?, claim))
}

/// `F(a)`.
#[pyfunction]
pub fn py_fitness(e_log: f64, latency_ms: f64, accuracy: f64, tau_2_ms: u32, lambda: f64) -> f64 {
    let c = Constraints {
        tau_2_ms,
        lambda,
        ..Default::default()
    };
    fitness(
        &Outcome {
            e_log,
            latency_ms,
            accuracy,
        },
        &c,
    )
}

/// The three NAS constraints.
#[pyfunction]
pub fn py_admissible(
    genome_size: u32,
    accuracy: f64,
    latency_ms: f64,
    h: u32,
    acc_0: f64,
    tau_2_ms: u32,
) -> bool {
    let g = Genome {
        active: (0..genome_size).map(|i| format!("a{i}")).collect(),
        priorities: vec![],
        granularity: 100,
        slice_ms: tau_2_ms,
    };
    let c = Constraints {
        h,
        acc_0,
        tau_2_ms,
        lambda: 1.0,
    };
    admissible(
        &g,
        &Outcome {
            e_log: 0.0,
            latency_ms,
            accuracy,
        },
        &c,
    )
}

/// Alignment over kind names supplied from Python.
#[pyfunction]
pub fn py_align(kinds: Vec<String>, edge_kinds: Vec<String>) -> Option<String> {
    let mut nodes = Vec::new();
    for (i, k) in kinds.iter().enumerate() {
        let kind = match k.as_str() {
            "file" => NodeKind::File,
            "symbol" => NodeKind::Symbol,
            "import" => NodeKind::Import,
            "instruction" => NodeKind::Instruction,
            "register" => NodeKind::Register,
            "section" => NodeKind::Section,
            "processor" => NodeKind::Processor,
            _ => return Some(format!("align: unknown node kind {k}")),
        };
        nodes.push(Node {
            id: format!("n{i}"),
            source: "py".into(),
            kind,
            label: format!("n{i}"),
        });
    }
    let mut edges = Vec::new();
    for (i, k) in edge_kinds.iter().enumerate() {
        let kind = match k.as_str() {
            "contains" => EdgeKind::Contains,
            "imports" => EdgeKind::Imports,
            "calls" => EdgeKind::Calls,
            "references" => EdgeKind::References,
            "translates" => EdgeKind::Translates,
            _ => return Some(format!("align: unknown edge kind {k}")),
        };
        edges.push(Edge {
            from: format!("n{i}"),
            to: format!("n{}", i + 1),
            kind,
        });
    }
    align_reason(&nodes, &edges)
}

/// Serialize a bundle from its JSON form.
#[pyfunction]
pub fn py_bundle_serialize(json: &str) -> PyResult<String> {
    let b: Bundle = Bundle::from_json(json)
        .map_err(|e| pyo3::exceptions::PyValueError::new_err(e.to_string()))?;
    b.to_json()
        .map_err(|e| pyo3::exceptions::PyValueError::new_err(e.to_string()))
}

/// Run the v-power monitor. Returns `(draw_claimed, rows)`.
#[pyfunction]
pub fn py_vpower_run() -> (bool, Vec<PyObject>) {
    let report = vpower::run(vpower::read_counters());
    (report.draw_claimed, report.rows.iter().map(row_to_dict).collect())
}

/// Whether a v-power report is honest: measured delta or named refusal.
#[pyfunction]
pub fn py_vpower_honest(draw_claimed: bool, rows: Vec<Bound<'_, PyDict>>) -> PyResult<bool> {
    let parsed: PyResult<Vec<GateRow>> = rows.iter().map(dict_to_row).collect();
    let report = vpower::VPowerReport {
        counters: None,
        draw_claimed,
        rows: parsed?,
    };
    Ok(vpower::honest(&report))
}

/// Decode bytes with SLEIGH. Returns the operation count, or `None` when the
/// decoder is absent — never a zero standing in for a measurement.
#[pyfunction]
pub fn py_sleigh_decode(bytes: Vec<u8>, address: u64) -> Option<u64> {
    #[cfg(feature = "sleigh")]
    {
        crate::sleigh::decode::decode_ops(&bytes, address)
            .ok()
            .map(|ops| ops.len() as u64)
    }
    #[cfg(not(feature = "sleigh"))]
    {
        let _ = (bytes, address);
        None
    }
}

/// Lift a decoded sequence to p-code mnemonics.
#[pyfunction]
pub fn py_sleigh_lift(bytes: Vec<u8>, address: u64) -> Option<Vec<String>> {
    #[cfg(feature = "sleigh")]
    {
        let insns = crate::sleigh::decode::decode(&bytes, address).ok()?;
        let ops = crate::sleigh::lift::lift(&insns[0]).ok()?;
        Some(ops.iter().map(|o| o.mnemonic().to_string()).collect())
    }
    #[cfg(not(feature = "sleigh"))]
    {
        let _ = (bytes, address);
        None
    }
}

/// Encode p-code back to bytes, or `None` when the inverse is not exact.
#[pyfunction]
pub fn py_sleigh_encode(bytes: Vec<u8>, address: u64) -> Option<Vec<u8>> {
    #[cfg(feature = "sleigh")]
    {
        // The canonical encoder, not the p-code path: p-code drops the encoding,
        // so `encode(&ops)` cannot invert a `mov`. `encode_instruction` re-emits
        // the canonical bytes for the forms the minimal spec covers.
        let insns = crate::sleigh::decode::decode(&bytes, address).ok()?;
        crate::sleigh::encode::encode_instruction(&insns[0]).ok()
    }
    #[cfg(not(feature = "sleigh"))]
    {
        let _ = (bytes, address);
        None
    }
}

/// NPC memory monotonicity check, over `[(id, [hashes])]` pairs.
#[pyfunction]
pub fn py_npc_monotonic(
    prev: Vec<(String, Vec<String>)>,
    cur: Vec<(String, Vec<String>)>,
) -> Vec<String> {
    let build = |pairs: Vec<(String, Vec<String>)>| {
        let mut set = NpcSet::new();
        for (id, hashes) in pairs {
            let mut n = Npc::new(id, 10, 12);
            for h in hashes {
                n.remember(h);
            }
            n.omega = Omega::Warm;
            set.spawn(n);
        }
        set
    };
    check_monotonic(&build(prev), &build(cur))
}

/// The deadline's miss predicate, exposed so Python and Rust agree.
#[pyfunction]
pub fn py_deadline_miss(elapsed_ms: f64, tau_2_ms: u32) -> bool {
    Deadline::new(tau_2_ms).miss(elapsed_ms)
}

/// Register the surface.
#[pymodule]
pub fn hwt_hos(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(py_gate_row, m)?)?;
    m.add_function(wrap_pyfunction!(py_adm, m)?)?;
    m.add_function(wrap_pyfunction!(py_E, m)?)?;
    m.add_function(wrap_pyfunction!(py_rumor, m)?)?;
    m.add_function(wrap_pyfunction!(py_fitness, m)?)?;
    m.add_function(wrap_pyfunction!(py_admissible, m)?)?;
    m.add_function(wrap_pyfunction!(py_align, m)?)?;
    m.add_function(wrap_pyfunction!(py_bundle_serialize, m)?)?;
    m.add_function(wrap_pyfunction!(py_vpower_run, m)?)?;
    m.add_function(wrap_pyfunction!(py_vpower_honest, m)?)?;
    m.add_function(wrap_pyfunction!(py_sleigh_decode, m)?)?;
    m.add_function(wrap_pyfunction!(py_sleigh_lift, m)?)?;
    m.add_function(wrap_pyfunction!(py_sleigh_encode, m)?)?;
    m.add_function(wrap_pyfunction!(py_npc_monotonic, m)?)?;
    m.add_function(wrap_pyfunction!(py_deadline_miss, m)?)?;
    m.add_function(wrap_pyfunction!(py_run_with_deadline, m)?)?;

    let d = PyDict::new(m.py());
    d.set_item("draw_refusal", vpower::DRAW_REFUSAL)?;
    #[cfg(feature = "sleigh")]
    d.set_item("no_decoder", crate::sleigh::NO_DECODER)?;
    #[cfg(not(feature = "sleigh"))]
    d.set_item("no_decoder", "no SLEIGH decoder present")?;
    m.add("constants", d)?;
    let _ = PyList::empty(m.py());
    register_later(m)?;
    register_twin(m)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// The six later modules, exposed to Python.
//
// Each of these exists so Python never reimplements a rule that lives in Rust.
// The reconstruction driver in particular must call `py_superstate` rather than
// computing the quotient itself.
// ---------------------------------------------------------------------------

/// Run detection against a path. Returns a dict, or a refusal row.
#[pyfunction]
pub fn py_run_detect(path: &str) -> PyObject {
    use std::path::Path;
    Python::with_gil(|py| {
        let d = PyDict::new(py);
        match crate::detect::run_detect(Path::new(path)) {
            Ok(r) => {
                let _ = d.set_item("ok", true);
                let _ = d.set_item("score", r.score);
                let _ = d.set_item("class", r.class.as_str());
                let _ = d.set_item("root", &r.root);
                let _ = d.set_item("score_matches_weights", r.score_matches_weights());
                let _ = d.set_item("gate_row", row_to_dict(&r.gate_row()));
            }
            Err(e) => {
                let _ = d.set_item("ok", false);
                let _ = d.set_item("gate_row", row_to_dict(&e.gate_row()));
            }
        }
        d.into_any().unbind()
    })
}

/// `E_t = E_obs union E_gen`. Takes `[(from, to)]` pairs for each side.
#[pyfunction]
pub fn py_union_edges(
    observed: Vec<(String, String)>,
    generated: Vec<(String, String)>,
) -> Vec<(String, String)> {
    use crate::vessel::{Edge, EdgeKind};
    let to_edges = |pairs: Vec<(String, String)>| -> Vec<Edge> {
        pairs
            .into_iter()
            .map(|(f, t)| Edge {
                from: f,
                to: t,
                kind: EdgeKind::References,
            })
            .collect()
    };
    crate::reconstruct::union_edges(&to_edges(observed), &to_edges(generated))
        .into_iter()
        .map(|e| (e.from, e.to))
        .collect()
}

/// `E_gen` from witnessed choices.
#[pyfunction]
pub fn py_egen(witnesses: Vec<(String, String)>) -> Vec<(String, String)> {
    let w: Vec<crate::reconstruct::ChoiceWitness> = witnesses
        .into_iter()
        .map(|(from, to)| crate::reconstruct::ChoiceWitness { from, to })
        .collect();
    crate::reconstruct::e_gen_from_choice(&w)
        .into_iter()
        .map(|e| (e.from, e.to))
        .collect()
}

/// `Superstate(G)` over `(nodes, edges)` supplied from Python.
#[pyfunction]
pub fn py_superstate(nodes: Vec<String>, edges: Vec<(String, String)>) -> Vec<(String, String, String)> {
    use crate::vessel::{Edge, EdgeKind, Graph, Node, NodeKind};
    let mut g = Graph::new();
    for id in nodes {
        g.insert_node(Node {
            id: id.clone(),
            source: "py".into(),
            kind: NodeKind::Symbol,
            label: id,
        });
    }
    for (from, to) in edges {
        g.insert_edge(Edge {
            from,
            to,
            kind: EdgeKind::References,
        });
    }
    crate::reconstruct::superstate(&g)
        .into_iter()
        .map(|s| (s.id, s.common_pred, s.common_succ))
        .collect()
}

/// The attractor. Returns `(iterates, converged, dead, activity)`.
#[pyfunction]
pub fn py_attractor(
    initial: f64,
    factor: f64,
    max_iterates: u32,
    epsilon: f64,
) -> (u32, bool, bool, f64) {
    let r = crate::attractor::attractor(initial, factor, max_iterates, epsilon);
    (r.iterates, r.converged, r.dead, r.activity)
}

/// `closure_check` over a chain.
#[pyfunction]
pub fn py_closure_check(chain: Vec<String>) -> bool {
    crate::monoid::closure_check(&chain)
}

/// `compose_assoc` over three chains.
#[pyfunction]
pub fn py_compose_assoc(x: Vec<String>, y: Vec<String>, z: Vec<String>) -> bool {
    crate::monoid::compose_assoc(&x, &y, &z)
}

/// The full monoid check, as a dict.
#[pyfunction]
pub fn py_monoid_check() -> PyObject {
    Python::with_gil(|py| {
        let c = crate::monoid::MonoidCheck::run();
        let d = PyDict::new(py);
        let _ = d.set_item("closure_ok", c.closure_ok);
        let _ = d.set_item("assoc_ok", c.assoc_ok);
        let _ = d.set_item("c_aggregate", c.c_aggregate);
        let _ = d.set_item("o_opacity", c.o_opacity);
        d.into_any().unbind()
    })
}

/// `adopt(S)`: every symbol bound or reported unbound.
#[pyfunction]
pub fn py_adopt(bound: Vec<(String, bool)>, reported: Vec<String>) -> bool {
    let syms: Vec<crate::refuse::Symbol> = bound
        .into_iter()
        .map(|(name, b)| crate::refuse::Symbol { name, bound: b })
        .collect();
    crate::refuse::adopt(&syms, &reported)
}

/// `unbound(S)`.
#[pyfunction]
pub fn py_unbound(bound: Vec<(String, bool)>) -> Vec<String> {
    let syms: Vec<crate::refuse::Symbol> = bound
        .into_iter()
        .map(|(name, b)| crate::refuse::Symbol { name, bound: b })
        .collect();
    crate::refuse::unbound(&syms)
}

/// The five fail modes with their exact reasons.
#[pyfunction]
pub fn py_fail_modes() -> Vec<(String, String)> {
    crate::refuse::FailMode::all()
        .iter()
        .map(|m| (m.as_str().to_string(), m.reason().to_string()))
        .collect()
}

/// Register the later surface.
pub fn register_later(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(py_run_detect, m)?)?;
    m.add_function(wrap_pyfunction!(py_union_edges, m)?)?;
    m.add_function(wrap_pyfunction!(py_egen, m)?)?;
    m.add_function(wrap_pyfunction!(py_superstate, m)?)?;
    m.add_function(wrap_pyfunction!(py_attractor, m)?)?;
    m.add_function(wrap_pyfunction!(py_closure_check, m)?)?;
    m.add_function(wrap_pyfunction!(py_compose_assoc, m)?)?;
    m.add_function(wrap_pyfunction!(py_monoid_check, m)?)?;
    m.add_function(wrap_pyfunction!(py_adopt, m)?)?;
    m.add_function(wrap_pyfunction!(py_unbound, m)?)?;
    m.add_function(wrap_pyfunction!(py_fail_modes, m)?)?;
    Ok(())
}

/// Run the registry over files under a hard deadline.
///
/// This is the enforced path the Python induction calls: a file past `tau_2` is
/// a miss, excluded from the next bundle, and never retried.
#[pyfunction]
pub fn py_run_with_deadline(
    files: Vec<(String, String)>,
    tau_2_ms: u32,
) -> PyObject {
    use crate::deadline::Deadline;
    use crate::vessel::AdapterRegistry;

    Python::with_gil(|py| {
        let registry = AdapterRegistry::new();
        let report = registry.run_with_deadline(&files, Deadline::new(tau_2_ms));

        let d = PyDict::new(py);
        let _ = d.set_item("claimed", report.claimed);
        let _ = d.set_item("unclaimed", report.unclaimed.clone());
        let _ = d.set_item("misses", report.misses.clone());
        let _ = d.set_item("elapsed_ms", report.elapsed_ms);
        let _ = d.set_item("nodes", report.graph.node_count());
        let _ = d.set_item("edges", report.graph.edge_count());

        let rows = PyList::empty(py);
        for r in report.graph.gate_rows() {
            let _ = rows.append(row_to_dict(r));
        }
        let _ = d.set_item("gate_rows", rows);

        d.into_any().unbind()
    })
}

// ---------------------------------------------------------------------------
// The twin channel.
//
// These are separate from the `libsla` path on purpose: the twin is closed over
// its own grammar, so a caller that wants a provable inverse uses these, and a
// caller that wants a wider decoder uses `py_sleigh_*`.
// ---------------------------------------------------------------------------

/// Decode with the twin. Returns a dict describing the instruction.
#[pyfunction]
pub fn py_twin_decode(bytes: Vec<u8>, address: u64) -> PyObject {
    Python::with_gil(|py| {
        let d = PyDict::new(py);
        match crate::sleigh::twin::decode(&bytes, address) {
            Ok(i) => {
                let _ = d.set_item("ok", true);
                let _ = d.set_item("form", format!("{:?}", i.form));
                let _ = d.set_item("length", i.length);
                let _ = d.set_item("mnemonic", i.mnemonic());
                let _ = d.set_item("operands", i.operands());
                let _ = d.set_item("disassembly", i.disassembly());
                let _ = d.set_item("dst", i.dst_name());
            }
            Err(e) => {
                let _ = d.set_item("ok", false);
                let _ = d.set_item("reason", e);
            }
        }
        d.into_any().unbind()
    })
}

/// Encode with the twin. Takes the fields `py_twin_decode` returns.
#[pyfunction]
#[pyo3(signature = (form, dst, src_or_imm=0, length=0, address=0))]
pub fn py_twin_encode(
    form: &str,
    dst: &str,
    src_or_imm: u32,
    length: u8,
    address: u64,
) -> Option<Vec<u8>> {
    use crate::sleigh::twin::{Form, Instruction, REGISTERS};

    let f = match form {
        "MovImm" => Form::MovImm,
        "MovReg" => Form::MovReg,
        "AddImm8" => Form::AddImm8,
        _ => return None,
    };
    let dst_idx = REGISTERS.iter().position(|r| *r == dst)? as u8;

    // The length is derived from the form when the caller does not supply one,
    // so the common path cannot disagree with itself.
    let len = if length == 0 {
        match f {
            Form::MovImm => 5,
            Form::MovReg => 2,
            Form::AddImm8 => 3,
        }
    } else {
        length
    };

    let insn = Instruction {
        form: f,
        address,
        length: len,
        dst: dst_idx,
        src_or_imm,
    };
    crate::sleigh::twin::encode(&insn).ok()
}

/// The channel check: `encode(decode(b)) == b`. Returns the disassembly on
/// success so a caller gets both the proof and the reading.
#[pyfunction]
pub fn py_twin_round_trip(bytes: Vec<u8>, address: u64) -> PyObject {
    Python::with_gil(|py| {
        let d = PyDict::new(py);
        match crate::sleigh::twin::round_trip(&bytes, address) {
            Ok(i) => {
                let _ = d.set_item("ok", true);
                let _ = d.set_item("disassembly", i.disassembly());
                let _ = d.set_item("bytes", bytes);
            }
            Err(e) => {
                let _ = d.set_item("ok", false);
                let _ = d.set_item("reason", e);
            }
        }
        d.into_any().unbind()
    })
}

/// The support quarter: REA target classes as HWT gate rows.
///
/// Rust classifies; Python only supplies paths. A path that cannot be read
/// produces an empty head, which the static provider turns into a named refusal
/// rather than a silent omission.
#[pyfunction]
pub fn py_support_quarter(paths: Vec<String>) -> PyObject {
    let q = crate::support::quarter(&paths);
    Python::with_gil(|py| {
        let d = PyDict::new(py);
        let rows = PyList::empty(py);
        for r in &q.rows {
            let _ = rows.append(row_to_dict(r));
        }
        let coverage = PyList::empty(py);
        for r in &q.coverage {
            let _ = coverage.append(row_to_dict(r));
        }
        let registry = PyList::empty(py);
        for r in &q.registry {
            let _ = registry.append(row_to_dict(r));
        }
        let _ = d.set_item("rows", rows);
        let _ = d.set_item("coverage", coverage);
        let _ = d.set_item("registry", registry);
        d.into_any().unbind()
    })
}

/// The compiled registry, so a caller can audit the target table without
/// re-parsing `support.json` in another language.
#[pyfunction]
pub fn py_support_registry() -> String {
    serde_json::to_string(&crate::support::registry()).unwrap_or_else(|_| "{}".to_string())
}

/// The twin's domain, as `(name, example bytes)` pairs.
#[pyfunction]
pub fn py_twin_forms() -> Vec<(String, Vec<u8>)> {    crate::sleigh::twin::forms()
        .iter()
        .map(|(n, b)| (n.to_string(), b.to_vec()))
        .collect()
}

/// Register the twin surface.
pub fn register_twin(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(py_twin_decode, m)?)?;
    m.add_function(wrap_pyfunction!(py_twin_encode, m)?)?;
    m.add_function(wrap_pyfunction!(py_twin_round_trip, m)?)?;
    m.add_function(wrap_pyfunction!(py_twin_forms, m)?)?;
    m.add_function(wrap_pyfunction!(py_support_quarter, m)?)?;
    m.add_function(wrap_pyfunction!(py_support_registry, m)?)?;
    Ok(())
}
