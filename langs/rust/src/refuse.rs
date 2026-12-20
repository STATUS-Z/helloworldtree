//! Refusal of silence: a named fail mode is better than a blank panel.
//!
//! ```latex
//! \mathrm{FailModes}=
//! \{\mathrm{deadline\_refused},\mathrm{power\_unmeasured},
//! \mathrm{transport\_unreachable},\mathrm{no\_admissible\_genome},
//! \mathrm{perf\_unavailable}\}
//! ```
//!
//! The rule this module enforces: a surface that cannot be measured must say
//! which failure it hit. `adopt(S)` is true only when every symbol is either
//! bound to a measurement or reported as unbound — never silently omitted.

use crate::gate::GateRow;

/// The five fail modes. Each names a specific missing analog, so a viewer knows
/// what would have to exist for the measurement to be possible.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FailMode {
    DeadlineRefused,
    PowerUnmeasured,
    TransportUnreachable,
    NoAdmissibleGenome,
    PerfUnavailable,
}

impl FailMode {
    pub fn as_str(self) -> &'static str {
        match self {
            FailMode::DeadlineRefused => "deadline_refused",
            FailMode::PowerUnmeasured => "power_unmeasured",
            FailMode::TransportUnreachable => "transport_unreachable",
            FailMode::NoAdmissibleGenome => "no_admissible_genome",
            FailMode::PerfUnavailable => "perf_unavailable",
        }
    }

    /// The reason string for this mode.
    pub fn reason(self) -> &'static str {
        match self {
            FailMode::DeadlineRefused => "deadline exceeded; evidence discarded",
            FailMode::PowerUnmeasured => {
                "fabric is repo-intake only; no remote decode worker; draw not attributable"
            }
            FailMode::TransportUnreachable => "transport unreachable",
            FailMode::NoAdmissibleGenome => "no admissible genome within H",
            FailMode::PerfUnavailable => "perf-event feature not enabled",
        }
    }

    /// All five, in the order the spec lists them.
    pub fn all() -> [FailMode; 5] {
        [
            FailMode::DeadlineRefused,
            FailMode::PowerUnmeasured,
            FailMode::TransportUnreachable,
            FailMode::NoAdmissibleGenome,
            FailMode::PerfUnavailable,
        ]
    }

    /// The refusal row for this mode.
    pub fn gate_row(self, claim: &str) -> GateRow {
        GateRow::refused(claim, self.reason())
    }
}

/// A symbol and whether it is bound to a measurement.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Symbol {
    pub name: String,
    pub bound: bool,
}

/// `unbound(S)`: the symbols with no measurement.
pub fn unbound(symbols: &[Symbol]) -> Vec<String> {
    symbols
        .iter()
        .filter(|s| !s.bound)
        .map(|s| s.name.clone())
        .collect()
}

/// `adopt(S) = 1`: every symbol is bound, or reported as unbound.
///
/// The disjunction is the point. A symbol that is not bound and not reported is
/// silence, and silence is the failure this module exists to prevent.
pub fn adopt(symbols: &[Symbol], reported: &[String]) -> bool {
    symbols
        .iter()
        .all(|s| s.bound || reported.iter().any(|r| r == &s.name))
}

/// The refusal-panel rows: one per fail mode actually hit.
pub fn panel_rows(hit: &[FailMode]) -> Vec<GateRow> {
    hit.iter()
        .map(|m| m.gate_row(&format!("refusal.{}", m.as_str())))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn five_fail_modes() {
        assert_eq!(FailMode::all().len(), 5);
    }

    #[test]
    fn every_mode_has_a_specific_reason() {
        for m in FailMode::all() {
            assert!(!m.reason().is_empty());
        }
        assert!(FailMode::PowerUnmeasured.reason().contains("draw not attributable"));
    }

    #[test]
    fn unbound_lists_the_unmeasured() {
        let syms = vec![
            Symbol { name: "a".into(), bound: true },
            Symbol { name: "b".into(), bound: false },
        ];
        assert_eq!(unbound(&syms), vec!["b".to_string()]);
    }

    #[test]
    fn adopt_requires_bound_or_reported() {
        let syms = vec![
            Symbol { name: "a".into(), bound: true },
            Symbol { name: "b".into(), bound: false },
        ];
        // b is unbound and unreported: not adoptable.
        assert!(!adopt(&syms, &[]));
        // b is unbound but reported: adoptable.
        assert!(adopt(&syms, &["b".to_string()]));
    }

    #[test]
    fn panel_rows_are_refusals() {
        let rows = panel_rows(&[FailMode::PerfUnavailable]);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].reason.as_deref(), Some("perf-event feature not enabled"));
    }
}
