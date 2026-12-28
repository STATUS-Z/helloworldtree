//! Support rows: a measured route depth or a named refusal.
//!
//! The admission predicate is deliberately the same shape as `gate::adm`, with a
//! value floor added: a measured row must carry a nonnegative number, and a
//! refusal must carry a nonempty reason. A demo row is never admissible — a
//! support claim that cannot be reproduced is not support.

use super::Target;
use crate::gate::{Evidence, GateRow};

/// True when the row may be admitted to the gate.
pub fn adm_support(row: &GateRow) -> bool {
    match row.evidence {
        Evidence::Measured => row.value.unwrap_or(-1.0) >= 0.0,
        Evidence::Refusal => row
            .reason
            .as_deref()
            .map(|r| !r.trim().is_empty())
            .unwrap_or(false),
        Evidence::Demo => false,
    }
}

/// One target's route row.
///
/// The provider decides the evidence: a provider that can serve the target
/// returns a measured row at the target's declared depth, and one that cannot
/// returns a refusal naming the reason. A provider that returns nothing at all is
/// itself a refusal — an empty result is not a measurement of zero.
pub fn route_row(target: &Target, path: &str, head: &[u8]) -> GateRow {
    let claim = format!("support.route.{}", target.id);
    match super::providers::resolve(target) {
        Ok(provider) => {
            let mut rows = provider.analyze(target, path, head);
            rows.sort_by(|a, b| a.claim.cmp(&b.claim));
            rows.into_iter().next().unwrap_or_else(|| {
                GateRow::refused(
                    claim,
                    format!(
                        "support.parse_refused: {} provider {} returned no row",
                        target.id,
                        provider.id()
                    ),
                )
            })
        }
        Err(reason) => GateRow::refused(claim, reason),
    }
}
