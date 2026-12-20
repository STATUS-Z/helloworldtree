//! NAS: search over the adapter genome.
//!
//! ```latex
//! F(a) = (1 - E_{\mathrm{log}}(a))
//!        + \lambda \left[ 1 - \frac{L(a)}{\tau_2} \right]_{+}
//!
//! a^{\star} = \arg\max_{a \in \mathcal{A}} F(a)
//!   \quad \text{s.t.}\quad
//!   \mathrm{size}(a) \le H,\;
//!   \mathrm{acc}(a) \ge \mathrm{acc}_0,\;
//!   L(a) \le \tau_2
//! ```
//!
//! No search loop lives here. This module is the *evaluator*: given a genome and
//! a measured outcome, it returns fitness and admissibility. The driver is
//! Python, because the corpus and the run live there.

/// One point in the search space.
///
/// `active` is the adapter ids enabled by this genome; `priorities` orders them;
/// `granularity` is lines-per-slice; `slice_ms` is the extraction budget.
#[derive(Clone, Debug, PartialEq)]
pub struct Genome {
    pub active: Vec<String>,
    pub priorities: Vec<u32>,
    pub granularity: u32,
    pub slice_ms: u32,
}

impl Genome {
    /// The size constraint's left-hand side: the HOS envelope.
    pub fn size(&self) -> u32 {
        self.active.len() as u32
    }
}

/// A measured outcome for one genome.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Outcome {
    /// Extraction error, already in [0, 1]. `E_log` in the spec.
    pub e_log: f64,
    /// Latency in milliseconds.
    pub latency_ms: f64,
    /// Claimed / (claimed + unclaimed), in [0, 1].
    pub accuracy: f64,
}

/// The constraints a genome must satisfy to be admissible.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Constraints {
    /// `H`, the HOS envelope on genome size.
    pub h: u32,
    /// `acc_0`, the minimum acceptable accuracy.
    pub acc_0: f64,
    /// `tau_2`, the deadline.
    pub tau_2_ms: u32,
    /// `lambda`, the latency weight.
    pub lambda: f64,
}

impl Default for Constraints {
    fn default() -> Self {
        Self {
            h: 48,
            acc_0: 0.5,
            tau_2_ms: 12,
            lambda: 1.0,
        }
    }
}

/// `F(a)`. The `[1 - L/tau_2]_+` term is clamped at zero, so a genome past the
/// deadline gets no latency credit — but admissibility, not fitness, is what
/// excludes it.
pub fn fitness(outcome: &Outcome, c: &Constraints) -> f64 {
    let base = 1.0 - outcome.e_log.clamp(0.0, 1.0);
    let latency_term = (1.0 - outcome.latency_ms / c.tau_2_ms as f64).max(0.0);
    base + c.lambda * latency_term
}

/// The three constraints, as one predicate.
pub fn admissible(genome: &Genome, outcome: &Outcome, c: &Constraints) -> bool {
    genome.size() <= c.h
        && outcome.accuracy >= c.acc_0
        && outcome.latency_ms <= c.tau_2_ms as f64
}

/// Which constraint failed, for a named refusal.
pub fn inadmissible_reason(genome: &Genome, outcome: &Outcome, c: &Constraints) -> Option<String> {
    if genome.size() > c.h {
        return Some(format!(
            "nas: genome size {} exceeds H={}",
            genome.size(),
            c.h
        ));
    }
    if outcome.accuracy < c.acc_0 {
        return Some(format!(
            "nas: accuracy {:.3} below acc_0={:.3}",
            outcome.accuracy, c.acc_0
        ));
    }
    if outcome.latency_ms > c.tau_2_ms as f64 {
        return Some(format!(
            "nas: latency {:.1}ms exceeds tau_2={}ms",
            outcome.latency_ms, c.tau_2_ms
        ));
    }
    None
}

/// Pick the best admissible genome. `candidates` pairs each genome with its
/// measured outcome; anything inadmissible is dropped before the argmax.
pub fn best(candidates: &[(Genome, Outcome)], c: &Constraints) -> Option<(Genome, f64)> {
    candidates
        .iter()
        .filter(|(g, o)| admissible(g, o, c))
        .map(|(g, o)| (g.clone(), fitness(o, c)))
        .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn genome(n: usize) -> Genome {
        Genome {
            active: (0..n).map(|i| format!("a{i}")).collect(),
            priorities: (0..n as u32).collect(),
            granularity: 100,
            slice_ms: 12,
        }
    }

    fn outcome(latency: f64, acc: f64) -> Outcome {
        Outcome {
            e_log: 0.1,
            latency_ms: latency,
            accuracy: acc,
        }
    }

    #[test]
    fn fitness_rewards_low_latency() {
        let c = Constraints::default();
        let fast = fitness(&outcome(1.0, 0.9), &c);
        let slow = fitness(&outcome(11.0, 0.9), &c);
        assert!(fast > slow);
    }

    #[test]
    fn fitness_clamps_latency_term_at_zero() {
        let c = Constraints::default();
        // Past the deadline the latency term is 0, not negative.
        let f = fitness(&outcome(100.0, 0.9), &c);
        assert!((f - 0.9).abs() < 1e-9);
    }

    #[test]
    fn oversize_genome_is_inadmissible() {
        let c = Constraints::default();
        let g = genome(60);
        assert!(!admissible(&g, &outcome(1.0, 0.9), &c));
        assert!(inadmissible_reason(&g, &outcome(1.0, 0.9), &c)
            .unwrap()
            .contains("genome size"));
    }

    #[test]
    fn low_accuracy_is_inadmissible() {
        let c = Constraints::default();
        assert!(!admissible(&genome(3), &outcome(1.0, 0.2), &c));
    }

    #[test]
    fn past_deadline_is_inadmissible() {
        let c = Constraints::default();
        assert!(!admissible(&genome(3), &outcome(50.0, 0.9), &c));
    }

    #[test]
    fn best_skips_inadmissible() {
        let c = Constraints::default();
        let candidates = vec![
            (genome(3), outcome(1.0, 0.9)),
            (genome(60), outcome(1.0, 0.99)), // better fitness, inadmissible
        ];
        let (g, _) = best(&candidates, &c).unwrap();
        assert_eq!(g.size(), 3);
    }

    #[test]
    fn best_is_none_when_nothing_is_admissible() {
        let c = Constraints::default();
        let candidates = vec![(genome(60), outcome(1.0, 0.9))];
        assert!(best(&candidates, &c).is_none());
    }
}
