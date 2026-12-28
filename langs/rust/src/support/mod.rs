//! Support surface: REA's three-tier relation expressed in HWT gate rows.
//!
//! A support row is admissible only when it is measured with a route depth, or
//! refused with a non-empty reason. There is no third option: a provider that
//! cannot reach a target's declared depth says so by name rather than returning
//! a fabricated measurement.
//!
//! The registry is data (`support.json`), read once with `include_str!`. The
//! providers are code (`providers.rs`), compiled into the binary. Nothing here
//! starts a process, opens a socket, or reaches the network — the whole point of
//! the REA-derived contract is that the provider boundary is a function, not an
//! external tool.

pub mod providers;
pub mod row;

use crate::gate::GateRow;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The canonical registry, compiled in so a deployment cannot ship a different one.
///
/// `CARGO_MANIFEST_DIR` is `langs/rust`, so the registry at the repository root is
/// three levels up. A relative `include_str!` path is resolved against the file
/// doing the including, which would put it inside `src/support/`.
const REGISTRY_JSON: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../support.json"
));

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Registry {
    pub schema: u32,
    pub generated: String,
    pub families: Vec<String>,
    pub providers: BTreeMap<String, ProviderSpec>,
    pub targets: Vec<Target>,
    pub architectures: BTreeMap<String, Vec<String>>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProviderSpec {
    pub kind: String,
    pub compiled: bool,
    #[serde(default, rename = "crate")]
    pub crate_name: String,
    #[serde(default)]
    pub limits: String,
    /// What this provider can actually attest, in one sentence.
    ///
    /// A target's `returns` must end with this string. That is what keeps the
    /// registry from promising analysis the provider does not perform: 70 of the
    /// 89 targets route to `hwt-static`, whose whole analysis is "the head is
    /// non-empty", and before this field they claimed things like "tables,
    /// columns, indexes" that nothing in the binary produces.
    #[serde(default)]
    pub attestation: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Target {
    pub id: String,
    pub family: String,
    #[serde(default)]
    pub label: String,
    pub provider: String,
    pub route_depth: u8,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub magic_hex: Vec<String>,
    #[serde(default)]
    pub returns: String,
    /// What a deep engine would return. Informational: nothing in this binary
    /// produces it, and it is never counted as support. Kept separate from
    /// `returns` because one field doing both jobs could only be overclaimed or
    /// vacuous, and 70 targets' worth of "tables, columns, indexes" was the
    /// former.
    #[serde(default)]
    pub catalogue: String,
    #[serde(default)]
    pub limits: String,
}

/// Parse the compiled-in registry. Panics only if `support.json` is malformed,
/// which is a build-time error the manifest catches before release.
pub fn registry() -> Registry {
    serde_json::from_str(REGISTRY_JSON).expect("support.json is valid")
}

/// Decode a hex string, ignoring separators, into bytes.
fn unhex(s: &str) -> Vec<u8> {
    let clean: String = s.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    (0..clean.len())
        .step_by(2)
        .filter_map(|i| {
            clean
                .get(i..i + 2)
                .and_then(|pair| u8::from_str_radix(pair, 16).ok())
        })
        .collect()
}

/// Classify a path by extension first, then by magic.
///
/// Extension wins because a `.jar` is a ZIP that should be reported as a JAR,
/// not as a generic archive; magic is the fallback for files that arrive without
/// a useful name.
pub fn detect(path: &str, head: &[u8]) -> Option<Target> {
    let lower = path.to_ascii_lowercase();
    let reg = registry();

    for target in &reg.targets {
        if target
            .extensions
            .iter()
            .any(|e| lower.ends_with(&e.to_ascii_lowercase()))
        {
            return Some(target.clone());
        }
    }
    for target in &reg.targets {
        if target
            .magic_hex
            .iter()
            .any(|m| !m.is_empty() && head.starts_with(&unhex(m)))
        {
            return Some(target.clone());
        }
    }
    None
}

/// The support quarter: per-target route rows, coverage counters, registry facts.
#[derive(Clone, Debug, Default)]
pub struct Quarter {
    pub rows: Vec<GateRow>,
    pub coverage: Vec<GateRow>,
    pub registry: Vec<GateRow>,
}

impl Quarter {
    /// Every row, in the order the bundle serialises them.
    pub fn all_rows(&self) -> Vec<GateRow> {
        let mut out = self.rows.clone();
        out.extend(self.coverage.iter().cloned());
        out.extend(self.registry.iter().cloned());
        out
    }
}

/// Read up to `n` bytes from a path, or an empty vector when it cannot be read.
fn head_of(path: &str, n: usize) -> Vec<u8> {
    use std::io::Read;
    let mut buf = vec![0u8; n];
    match std::fs::File::open(path) {
        Ok(mut f) => match f.read(&mut buf) {
            Ok(read) => buf.truncate(read),
            Err(_) => buf.clear(),
        },
        Err(_) => buf.clear(),
    }
    buf
}

/// True when a target's `returns` is consistent with what its provider attests.
///
/// The registry is data, and data drifts: someone adds a target, writes a
/// generous `returns`, and nothing notices because the provider still returns
/// "measured". This makes the mismatch observable instead of aspirational.
pub fn returns_consistent(target: &Target, spec: &ProviderSpec) -> bool {
    !target.returns.is_empty()
        && !spec.attestation.is_empty()
        && target.returns == spec.attestation
}

/// Build the quarter for a set of paths.
///
/// One row per distinct target, so a corpus with four thousand `.c` files does
/// not produce four thousand identical route rows.
pub fn quarter(paths: &[String]) -> Quarter {
    let reg = registry();
    let mut rows = Vec::new();
    let mut seen = std::collections::BTreeSet::new();

    for path in paths {
        let head = head_of(path, 64);
        if let Some(target) = detect(path, &head) {
            if seen.insert(target.id.clone()) {
                rows.push(row::route_row(&target, path, &head));
            }
        }
    }

    rows.sort_by(|a, b| a.claim.cmp(&b.claim));

    let admitted = rows.iter().filter(|r| row::adm_support(r)).count();
    let refused = rows.len().saturating_sub(admitted);

    let coverage = vec![
        GateRow::measured("support.coverage.registry", reg.targets.len() as f64),
        GateRow::measured("support.coverage.detected", rows.len() as f64),
        GateRow::measured("support.coverage.admitted", admitted as f64),
        GateRow::measured("support.coverage.refused", refused as f64),
    ];

    let mut registry_rows = vec![
        GateRow::measured("support.registry.schema", reg.schema as f64),
        GateRow::measured("support.registry.targets", reg.targets.len() as f64),
        GateRow::measured("support.registry.families", reg.families.len() as f64),
        GateRow::measured("support.registry.providers", reg.providers.len() as f64),
    ];

    // Every target's `returns` must end with its provider's attestation. Counted
    // rather than asserted so the number is visible: a drop here means the
    // registry started promising more than the binary does.
    let consistent = reg
        .targets
        .iter()
        .filter(|t| {
            reg.providers
                .get(&t.provider)
                .map(|s| returns_consistent(t, s))
                .unwrap_or(false)
        })
        .count();
    registry_rows.push(GateRow::measured(
        "support.registry.returns_consistent",
        consistent as f64,
    ));
    registry_rows.push(GateRow::measured(
        "support.registry.returns_total",
        reg.targets.len() as f64,
    ));

    for (name, list) in &reg.architectures {
        registry_rows.push(GateRow::measured(
            format!("support.architectures.{name}"),
            list.len() as f64,
        ));
    }

    Quarter {
        rows,
        coverage,
        registry: registry_rows,
    }
}
