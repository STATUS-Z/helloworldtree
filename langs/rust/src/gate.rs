//! The gate: every claim is a row, and a row is admissible only when measured
//! or explicitly refused.
//!
//! ```latex
//! E(c) = 4 \;\Longleftrightarrow\; R(\pi_c) = 1 \;\land\;
//!   \exists r \in H:\; r.n = c \;\land\; r.v \neq \bot \;\land\; r.proof \neq \bot
//!
//! \mathrm{rumor}(c) = 1 \;\Longrightarrow\; \mathrm{adm}(c) = 0
//! E(c) < 4            \;\Longrightarrow\; \mathrm{adm}(c) = 0
//! R(\pi_c) = 0        \;\Longrightarrow\; \mathrm{adm}(c) = 0
//! \beta(c) = \bot     \;\Longrightarrow\; \mathrm{adm}(c) = 0
//!
//! \mathrm{adm}(c) = \mathbf{1}\!\left[
//!   E(c) = 4 \;\land\; R(\pi_c) = 1 \;\land\;
//!   \exists r \in H:\; r.n = c \;\land\; r.v \neq \bot
//! \right]
//!
//! H = \{ (n_k, v_k, e_k) \}_{k=1}^{m}, \qquad
//! \forall k:\; (v_k \neq \bot) \;\lor\; (e_k \neq \bot)
//! ```

/// How a row's evidence was obtained.
///
/// The three states are disjoint populations:
/// - `Measured` — a real measurement on this machine, this run.
/// - `Refusal` — a named reason the measurement could not be taken.
/// - `Demo` — a design-preview example. Never admissible, never a measurement.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Evidence {
    Measured,
    Refusal,
    Demo,
}

impl Evidence {
    pub fn as_str(self) -> &'static str {
        match self {
            Evidence::Measured => "measured",
            Evidence::Refusal => "refusal",
            Evidence::Demo => "demo",
        }
    }
}

/// One claim about the vessel.
///
/// `value` is `Option<f64>` because a refusal has no value — `None` is the
/// bottom of the spec, not zero. A refusal that reported `0.0` would be a
/// fabricated measurement.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct GateRow {
    pub claim: String,
    pub value: Option<f64>,
    pub evidence: Evidence,
    pub reason: Option<String>,
}

impl GateRow {
    pub fn measured(claim: impl Into<String>, value: f64) -> Self {
        Self {
            claim: claim.into(),
            value: Some(value),
            evidence: Evidence::Measured,
            reason: None,
        }
    }

    pub fn refused(claim: impl Into<String>, reason: impl Into<String>) -> Self {
        Self {
            claim: claim.into(),
            value: None,
            evidence: Evidence::Refusal,
            reason: Some(reason.into()),
        }
    }

    pub fn demo(claim: impl Into<String>, value: f64) -> Self {
        Self {
            claim: claim.into(),
            value: Some(value),
            evidence: Evidence::Demo,
            reason: None,
        }
    }
}

/// The evidence level of a row, in `{0,1,2,3,4}`.
///
/// Only a measured row can reach 4. A demo row is capped at 3 because it has a
/// value but no run behind it. A refusal is 0: it carries no measurement, only
/// a named reason, which is why `adm` must accept it on the reason rather than
/// the value.
pub fn evidence_level(row: &GateRow) -> u8 {
    match row.evidence {
        Evidence::Measured if row.value.is_some() => 4,
        Evidence::Demo if row.value.is_some() => 3,
        Evidence::Refusal => 0,
        _ => 0,
    }
}

/// A claim is rumor when no row names it, or when its row carries neither a
/// value nor a reason.
pub fn rumor(rows: &[GateRow], claim: &str) -> bool {
    match rows.iter().find(|r| r.claim == claim) {
        None => true,
        Some(r) => r.value.is_none() && r.reason.is_none(),
    }
}

/// Admission.
///
/// A row is admissible when it is measured or explicitly refused. A demo row is
/// never admissible: it is a design preview, not evidence.
pub fn adm(row: &GateRow) -> bool {
    match row.evidence {
        Evidence::Measured => row.value.is_some(),
        Evidence::Refusal => row.reason.as_deref().is_some_and(|r| !r.is_empty()),
        Evidence::Demo => false,
    }
}

/// Check a whole table. Returns the claims that are inadmissible, so a caller
/// can report *which* rows failed rather than only that something did.
pub fn check_rows(rows: &[GateRow]) -> Vec<String> {
    let mut bad = Vec::new();
    for r in rows {
        if !adm(r) {
            bad.push(r.claim.clone());
        }
    }
    bad
}

/// `H` is well-formed when every row is measured or refused.
pub fn table_admissible(rows: &[GateRow]) -> bool {
    rows.iter().all(adm)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measured_row_is_admissible() {
        let r = GateRow::measured("gate.nodes", 12.0);
        assert!(adm(&r));
        assert_eq!(evidence_level(&r), 4);
    }

    #[test]
    fn refusal_with_reason_is_admissible() {
        let r = GateRow::refused("vpower.draw", "no remote capacity");
        assert!(adm(&r));
        assert_eq!(evidence_level(&r), 0);
    }

    #[test]
    fn refusal_without_reason_is_not_admissible() {
        let r = GateRow::refused("vpower.draw", "");
        assert!(!adm(&r));
    }

    #[test]
    fn demo_row_is_never_admissible() {
        let r = GateRow::demo("gate.nodes", 12.0);
        assert!(!adm(&r));
        assert_eq!(evidence_level(&r), 3);
    }

    #[test]
    fn rumor_when_no_row_names_the_claim() {
        let rows = vec![GateRow::measured("a", 1.0)];
        assert!(rumor(&rows, "b"));
        assert!(!rumor(&rows, "a"));
    }

    #[test]
    fn rumor_when_row_has_neither_value_nor_reason() {
        let rows = vec![GateRow {
            claim: "a".into(),
            value: None,
            evidence: Evidence::Refusal,
            reason: None,
        }];
        assert!(rumor(&rows, "a"));
    }

    #[test]
    fn check_rows_names_the_bad_ones() {
        let rows = vec![
            GateRow::measured("ok", 1.0),
            GateRow::demo("demo", 2.0),
        ];
        assert_eq!(check_rows(&rows), vec!["demo".to_string()]);
        assert!(!table_admissible(&rows));
    }
}
