//! The hard deadline for the extraction layer.
//!
//! ```latex
//! L(a) \le \tau_2
//!
//! \mathrm{Loss}(x) = \begin{cases}
//!   \bot, & L(x) > \tau_2 \\
//!   0,    & \text{otherwise}
//! \end{cases}
//!
//! \mathrm{Retry}(x) = 0 \quad \text{for every } x \text{ past } \tau_2
//! \mathrm{miss}(x) \;\Longrightarrow\; x \notin \mathcal{B}_{t+1}
//!
//! \mathrm{hard}(\kappa) \;\Longleftrightarrow\; \neg\kappa \Rightarrow \mathrm{Loss} = \bot
//! \mathrm{soft}(\kappa) \;\Longleftrightarrow\; \neg\kappa \Rightarrow \mathrm{Penalty} > 0
//! ```
//!
//! `slice_ms` used to be a yield hint that nothing checked. This module makes it
//! the vessel's native deadline: a file whose extraction exceeds `tau_2` is a
//! miss, is excluded from the next bundle, and is never retried.

/// The vessel's deadline, in milliseconds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Deadline {
    pub tau_2_ms: u32,
}

impl Deadline {
    pub fn new(tau_2_ms: u32) -> Self {
        Self {
            tau_2_ms: tau_2_ms.max(1),
        }
    }

    /// Default from the HOS job cap's `slice_ms`, so the two never disagree
    /// unless a caller overrides deliberately.
    pub fn from_slice_ms(slice_ms: u32) -> Self {
        Self::new(slice_ms)
    }

    /// `miss(x)`: the extraction took longer than the deadline.
    pub fn miss(&self, elapsed_ms: f64) -> bool {
        elapsed_ms > self.tau_2_ms as f64
    }

    /// `Retry(x) = 0` past `tau_2`. There is no retry budget: a miss is final.
    pub fn retry(&self, elapsed_ms: f64) -> bool {
        !self.miss(elapsed_ms)
    }

    /// `Loss(x)`: bottom past the deadline, zero otherwise. `None` is bottom.
    pub fn loss(&self, elapsed_ms: f64) -> Option<f64> {
        if self.miss(elapsed_ms) {
            None
        } else {
            Some(0.0)
        }
    }
}

impl Default for Deadline {
    fn default() -> Self {
        Self::new(12)
    }
}

/// One file's outcome under the deadline.
#[derive(Clone, Debug, PartialEq)]
pub struct FileOutcome {
    pub name: String,
    pub elapsed_ms: f64,
    pub missed: bool,
}

/// Apply the deadline to a set of outcomes, returning the misses.
///
/// The caller excludes the returned names from the next bundle. That is the
/// whole contract: no retry, no partial credit.
pub fn misses(outcomes: &[FileOutcome]) -> Vec<String> {
    outcomes
        .iter()
        .filter(|o| o.missed)
        .map(|o| o.name.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn within_deadline_is_not_a_miss() {
        let d = Deadline::new(12);
        assert!(!d.miss(11.9));
        assert!(d.retry(11.9));
        assert_eq!(d.loss(11.9), Some(0.0));
    }

    #[test]
    fn past_deadline_is_a_miss_with_no_retry() {
        let d = Deadline::new(12);
        assert!(d.miss(12.1));
        assert!(!d.retry(12.1));
        assert_eq!(d.loss(12.1), None);
    }

    #[test]
    fn exactly_at_deadline_is_not_a_miss() {
        let d = Deadline::new(12);
        assert!(!d.miss(12.0));
    }

    #[test]
    fn zero_deadline_is_clamped_to_one() {
        let d = Deadline::new(0);
        assert_eq!(d.tau_2_ms, 1);
    }

    #[test]
    fn misses_are_collected_by_name() {
        let outcomes = vec![
            FileOutcome { name: "a".into(), elapsed_ms: 5.0, missed: false },
            FileOutcome { name: "b".into(), elapsed_ms: 40.0, missed: true },
        ];
        assert_eq!(misses(&outcomes), vec!["b".to_string()]);
    }
}
