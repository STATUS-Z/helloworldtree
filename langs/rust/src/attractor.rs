//! The attractor: iterate the induction operator to a fixed point, or refuse.
//!
//! ```latex
//! \mathrm{Attr}(\mathcal{B})=\lim_{n\to\infty}I^n(\mathcal{B})
//! \mathrm{dead}(\mathcal{B})\Leftrightarrow
//! \partial S=\emptyset\land\mathrm{activity}(\mathcal{B})=0
//! ```
//!
//! A vessel that never settles is not a vessel — it is an unbounded loop. The
//! module therefore refuses with `"attractor did not converge"` rather than
//! returning the last iterate as if it were a limit.

use crate::gate::GateRow;

/// The refusal reason when iteration does not settle.
pub const NO_CONVERGENCE: &str = "attractor did not converge";

/// The result of iterating.
#[derive(Clone, Debug, PartialEq)]
pub struct AttractorResult {
    pub iterates: u32,
    pub fixed_point: Option<f64>,
    pub converged: bool,
    pub dead: bool,
    pub activity: f64,
}

impl AttractorResult {
    /// The gate row: measured when converged, refused when not.
    pub fn gate_row(&self) -> GateRow {
        if self.converged {
            GateRow::measured(
                "attractor.iterates",
                self.iterates as f64,
            )
        } else {
            GateRow::refused("attractor.iterates", NO_CONVERGENCE)
        }
    }
}

/// One application of the induction operator, abstractly.
///
/// `I(x)` here is the vessel's own measure: how much unclaimed surface remains.
/// A real vessel supplies its own; this signature is what the driver calls.
pub fn iterate_I(x: f64, factor: f64) -> f64 {
    x * factor
}

/// `dead(B)`: the boundary is empty and nothing is moving.
pub fn is_dead(activity: f64, boundary_empty: bool) -> bool {
    boundary_empty && activity == 0.0
}

/// Iterate to a fixed point.
///
/// `factor` below 1 contracts, so the sequence settles. `factor` at or above 1
/// does not, and the function reports that honestly rather than looping.
pub fn attractor(initial: f64, factor: f64, max_iterates: u32, epsilon: f64) -> AttractorResult {
    let mut x = initial;
    let mut iterates = 0;

    // A non-contracting map has no finite limit unless it is already fixed.
    if factor >= 1.0 && (initial - iterate_I(initial, factor)).abs() > epsilon {
        return AttractorResult {
            iterates: max_iterates,
            fixed_point: None,
            converged: false,
            dead: false,
            activity: initial.abs(),
        };
    }

    while iterates < max_iterates {
        let next = iterate_I(x, factor);
        iterates += 1;
        if (next - x).abs() <= epsilon {
            return AttractorResult {
                iterates,
                fixed_point: Some(next),
                converged: true,
                dead: is_dead(next.abs(), next.abs() <= epsilon),
                activity: next.abs(),
            };
        }
        x = next;
    }

    AttractorResult {
        iterates: max_iterates,
        fixed_point: None,
        converged: false,
        dead: false,
        activity: x.abs(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contracting_map_converges() {
        let r = attractor(1.0, 0.5, 100, 1e-6);
        assert!(r.converged);
        assert!(r.fixed_point.unwrap().abs() < 1e-3);
        assert!(r.gate_row().value.is_some());
    }

    #[test]
    fn expanding_map_refuses() {
        let r = attractor(1.0, 2.0, 100, 1e-6);
        assert!(!r.converged);
        assert!(r.fixed_point.is_none());
        assert_eq!(r.gate_row().reason.as_deref(), Some(NO_CONVERGENCE));
    }

    #[test]
    fn already_fixed_returns_immediately() {
        let r = attractor(0.0, 2.0, 10, 1e-9);
        assert!(r.converged);
        assert_eq!(r.iterates, 1);
    }

    #[test]
    fn dead_requires_empty_boundary_and_zero_activity() {
        assert!(is_dead(0.0, true));
        assert!(!is_dead(0.0, false));
        assert!(!is_dead(1.0, true));
    }

    #[test]
    fn converged_to_zero_is_dead() {
        let r = attractor(1.0, 0.5, 200, 1e-9);
        assert!(r.converged);
        assert!(r.dead);
    }
}
