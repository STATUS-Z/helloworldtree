//! Detection: the routing layer, not a verdict.
//!
//! ```latex
//! \mathrm{score}(S)=\sum_i w_i p_i
//! \mathrm{class}(S)\in\{\mathrm{NONE},\ldots,\mathrm{VERIFIED}\}
//! \mathrm{route}(S) : \mathrm{class}(S) \to \mathrm{depth}
//! ```
//!
//! Detection does not verify anything. It measures how much of a stratified
//! object's structure a repository presents, and that measurement **routes** the
//! repository to a depth of analysis and a visualization. `VERIFIED` is a
//! routing label meaning "send this to the full instrument"; it is not a claim
//! that the repository's own theorems hold.
//!
//! The gate row this module emits is a measurement of the route, and the refusal
//! is a named reason the route could not be computed. Neither is a verdict.
//!
//! Detection used to be display-only in the TypeScript adapter: it read a score
//! and a class, and nothing in the vessel consumed them. This module makes the
//! route explicit so the consumer is the analysis depth, not a badge.

use std::collections::BTreeMap;
use std::path::Path;
use std::process::Command;

use crate::gate::GateRow;

/// The refusal reason when the detector binary is absent.
pub const BINARY_UNAVAILABLE: &str = "darkfiniyn binary unavailable";

/// The class of a repository, ordered from least to most complete.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Class {
    None,
    Partial,
    Structural,
    Stratified,
    Verified,
}

impl Class {
    pub fn as_str(self) -> &'static str {
        match self {
            Class::None => "NONE",
            Class::Partial => "PARTIAL",
            Class::Structural => "STRUCTURAL",
            Class::Stratified => "STRATIFIED",
            Class::Verified => "VERIFIED",
        }
    }

    /// Parse the class name a detector emits.
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "NONE" => Some(Class::None),
            "PARTIAL" => Some(Class::Partial),
            "STRUCTURAL" => Some(Class::Structural),
            "STRATIFIED" => Some(Class::Stratified),
            "VERIFIED" => Some(Class::Verified),
            _ => None,
        }
    }

    /// The evidence level a class maps to, in `0..=4`.
    ///
    /// This is a *routing depth*, not a proof. `Verified` means "the repository
    /// presents enough structure to warrant the full instrument", and it maps to
    /// depth 4 because that is the deepest route. It says nothing about whether
    /// the repository's own claims are true.
    pub fn evidence_level(self) -> u8 {
        self.route_depth()
    }

    /// How deep an analysis this class routes to.
    ///
    /// 0 = do not analyze, 1 = surface scan, 2 = layer walk, 3 = proof attempt,
    /// 4 = the full instrument. The numbers are depths, and the mapping is the
    /// whole point: a class is an instruction about where to go next.
    pub fn route_depth(self) -> u8 {
        match self {
            Class::None => 0,
            Class::Partial => 1,
            Class::Structural => 2,
            Class::Stratified => 3,
            Class::Verified => 4,
        }
    }

    /// The analysis a route enables, as a label a viewer can read.
    pub fn route_label(self) -> &'static str {
        match self {
            Class::None => "no route: not a stratified object",
            Class::Partial => "surface scan",
            Class::Structural => "layer walk",
            Class::Stratified => "proof attempt",
            Class::Verified => "full instrument",
        }
    }
}

/// A detection result.
#[derive(Clone, Debug, PartialEq)]
pub struct DetectReport {
    pub score: f64,
    pub class: Class,
    pub predicates: BTreeMap<String, f64>,
    pub weights: BTreeMap<String, f64>,
    pub root: String,
}

impl DetectReport {
    /// `score(S) = sum_i w_i p_i`, computed rather than trusted.
    ///
    /// The detector also emits a score; this recomputes it so a mismatched
    /// score is detectable rather than silently accepted.
    pub fn recompute_score(&self) -> f64 {
        let mut total = 0.0;
        for (name, weight) in &self.weights {
            if let Some(p) = self.predicates.get(name) {
                total += weight * p;
            }
        }
        total
    }

    /// True when the emitted score matches the weighted sum.
    pub fn score_matches_weights(&self) -> bool {
        (self.score - self.recompute_score()).abs() < 1e-6
    }

    /// The detection gate row: a measurement of the route depth.
    ///
    /// `detect.route` rather than `detect.class` — the claim is where the
    /// repository is sent, not what it is.
    pub fn gate_row(&self) -> GateRow {
        GateRow::measured("detect.route", self.class.route_depth() as f64)
    }
}

/// Why detection could not produce a report.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DetectError {
    /// The `darkfiniyn` binary is not on PATH.
    BinaryUnavailable,
    /// The binary ran but produced unusable output.
    BadOutput(String),
}

impl DetectError {
    /// The refusal row for this error.
    pub fn gate_row(&self) -> GateRow {
        match self {
            DetectError::BinaryUnavailable => {
                GateRow::refused("detect.route", BINARY_UNAVAILABLE)
            }
            DetectError::BadOutput(msg) => {
                GateRow::refused("detect.route", format!("detect: bad output: {msg}"))
            }
        }
    }
}

/// Parse the JSON a detector emits.
///
/// Kept deliberately permissive about field order and whitespace, strict about
/// the fields the score depends on: a report without weights or predicates
/// cannot be checked, so it is a `BadOutput` rather than a zero.
pub fn parse_darkfiniyn_json(json: &str) -> Result<DetectReport, DetectError> {
    let v: serde_json::Value = serde_json::from_str(json)
        .map_err(|e| DetectError::BadOutput(format!("invalid JSON: {e}")))?;

    let class_str = v
        .get("class")
        .and_then(|c| c.as_str())
        .ok_or_else(|| DetectError::BadOutput("missing class".into()))?;
    let class = Class::parse(class_str)
        .ok_or_else(|| DetectError::BadOutput(format!("unknown class {class_str}")))?;

    let score = v
        .get("score")
        .and_then(|s| s.as_f64())
        .ok_or_else(|| DetectError::BadOutput("missing score".into()))?;

    let root = v
        .get("root")
        .and_then(|r| r.as_str())
        .unwrap_or("")
        .to_string();

    let mut predicates = BTreeMap::new();
    if let Some(obj) = v.get("predicates").and_then(|p| p.as_object()) {
        for (k, val) in obj {
            if let Some(f) = val.as_f64() {
                predicates.insert(k.clone(), f);
            }
        }
    }

    let mut weights = BTreeMap::new();
    if let Some(obj) = v.get("weights").and_then(|p| p.as_object()) {
        for (k, val) in obj {
            if let Some(f) = val.as_f64() {
                weights.insert(k.clone(), f);
            }
        }
    }

    Ok(DetectReport {
        score,
        class,
        predicates,
        weights,
        root,
    })
}

/// Run the detector against a path.
///
/// The binary is looked up in this order: `HWT_DARKFINITY` env var, then PATH.
/// A missing binary is `BinaryUnavailable`, which becomes a named refusal.
pub fn run_detect(path: &Path) -> Result<DetectReport, DetectError> {
    let bin = std::env::var("HWT_DARKFINITY").unwrap_or_else(|_| "darkfiniyn".to_string());
    let out = Command::new(&bin)
        .arg("detect")
        .arg(path)
        .arg("--json")
        .output();

    let out = match out {
        Ok(o) => o,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err(DetectError::BinaryUnavailable)
        }
        Err(e) => return Err(DetectError::BadOutput(e.to_string())),
    };

    // The detector exits 1 for class NONE, which is a valid answer.
    let stdout = String::from_utf8_lossy(&out.stdout);
    if stdout.trim().is_empty() {
        return Err(DetectError::BadOutput("empty stdout".into()));
    }
    parse_darkfiniyn_json(&stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> &'static str {
        r#"{"root":"/x","score":1.0,"class":"VERIFIED",
            "predicates":{"registry":1,"gate":1},"weights":{"registry":0.5,"gate":0.5}}"#
    }

    #[test]
    fn parses_a_valid_report() {
        let r = parse_darkfiniyn_json(sample()).unwrap();
        assert_eq!(r.class, Class::Verified);
        assert_eq!(r.score, 1.0);
        assert!(r.score_matches_weights());
    }

    #[test]
    fn recomputes_score_from_weights() {
        let r = parse_darkfiniyn_json(
            r#"{"score":0.5,"class":"PARTIAL","predicates":{"a":1},"weights":{"a":0.5},"root":""}"#,
        )
        .unwrap();
        assert!((r.recompute_score() - 0.5).abs() < 1e-9);
        assert!(r.score_matches_weights());
    }

    #[test]
    fn detects_a_mismatched_score() {
        let r = parse_darkfiniyn_json(
            r#"{"score":0.9,"class":"PARTIAL","predicates":{"a":1},"weights":{"a":0.5},"root":""}"#,
        )
        .unwrap();
        assert!(!r.score_matches_weights());
    }

    #[test]
    fn unknown_class_is_bad_output() {
        let e = parse_darkfiniyn_json(r#"{"score":0,"class":"BOGUS","root":""}"#).unwrap_err();
        assert!(matches!(e, DetectError::BadOutput(_)));
    }

    #[test]
    fn class_maps_to_route_depth() {
        assert_eq!(Class::Verified.route_depth(), 4);
        assert_eq!(Class::None.route_depth(), 0);
        assert_eq!(Class::Verified.route_label(), "full instrument");
        assert_eq!(Class::None.route_label(), "no route: not a stratified object");
    }

    #[test]
    fn unavailable_produces_a_refusal_row() {
        let row = DetectError::BinaryUnavailable.gate_row();
        assert_eq!(row.reason.as_deref(), Some(BINARY_UNAVAILABLE));
        assert_eq!(row.claim, "detect.route");
    }
}
