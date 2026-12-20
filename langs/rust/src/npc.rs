//! NPC memory: the first state the vessel holds across restarts.
//!
//! ```latex
//! \forall n \in \mathcal{N}_t:\quad
//!   n \in \mathcal{N}_{t-1} \;\lor\; \mathrm{spawn}(n)
//!
//! \mathrm{id}(\alpha_t) = \mathrm{id}(\alpha_{t-1})
//!   \;\Longrightarrow\; \mu(\alpha_t) \supseteq \mu(\alpha_{t-1})
//!
//! \alpha \notin \mathcal{A}_{t+1}
//!   \;\Longrightarrow\; \mathrm{retire}(\alpha) \in \Delta_t
//! ```
//!
//! `mu` is a content-hash keyed extraction cache. It is monotonic: the same
//! adapter id across runs never loses a hash. That is what makes a re-run
//! cheaper than the first run without making it wrong.

use std::collections::HashSet;

/// Warm means the adapter ran in the last cycle; cold means it is loaded but
/// idle. Retired is not a variant — a retired NPC leaves `N` entirely and is
/// recorded as a tombstone in the delta.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Omega {
    Warm,
    Cold,
}

impl Omega {
    pub fn as_str(self) -> &'static str {
        match self {
            Omega::Warm => "warm",
            Omega::Cold => "cold",
        }
    }
}

/// `n_i = (id_i, mu_i, pi_i, omega_i, tau_i)`.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Npc {
    pub id: String,
    /// Content hashes this adapter has already extracted.
    pub mu: HashSet<String>,
    /// Precedence; higher wins when two adapters claim the same file.
    pub pi: u32,
    pub omega: Omega,
    /// Per-adapter deadline in milliseconds.
    pub tau: u32,
}

impl Npc {
    pub fn new(id: impl Into<String>, pi: u32, tau: u32) -> Self {
        Self {
            id: id.into(),
            mu: HashSet::new(),
            pi,
            omega: Omega::Cold,
            tau,
        }
    }

    /// Record a content hash as extracted. Idempotent, which is what keeps
    /// `mu` a set rather than a log.
    pub fn remember(&mut self, hash: impl Into<String>) {
        self.mu.insert(hash.into());
    }

    pub fn knows(&self, hash: &str) -> bool {
        self.mu.contains(hash)
    }
}

/// The NPC set for one cycle, plus the tombstones this cycle produced.
#[derive(Default, Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct NpcSet {
    pub npcs: Vec<Npc>,
    pub retired: Vec<String>,
}

impl NpcSet {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn spawn(&mut self, npc: Npc) {
        if !self.npcs.iter().any(|n| n.id == npc.id) {
            self.npcs.push(npc);
        }
    }

    pub fn get(&self, id: &str) -> Option<&Npc> {
        self.npcs.iter().find(|n| n.id == id)
    }

    pub fn get_mut(&mut self, id: &str) -> Option<&mut Npc> {
        self.npcs.iter_mut().find(|n| n.id == id)
    }

    /// Retire an adapter: remove it from the active set and record the
    /// tombstone so the delta can report it.
    pub fn retire(&mut self, id: &str) {
        if let Some(pos) = self.npcs.iter().position(|n| n.id == id) {
            self.npcs.remove(pos);
            self.retired.push(id.to_string());
        }
    }

    /// Carry every NPC forward, keeping `mu` intact. Call this at the start of
    /// a cycle so `mu_t` starts as `mu_{t-1}` and can only grow.
    pub fn carry_forward(&mut self) {
        for n in &mut self.npcs {
            n.omega = Omega::Cold;
        }
    }
}

/// Verify monotonicity between two cycles.
///
/// Returns the adapter ids that *lost* hashes, which is the only way this
/// invariant can be violated.
pub fn check_monotonic(prev: &NpcSet, cur: &NpcSet) -> Vec<String> {
    let mut violations = Vec::new();
    for old in &prev.npcs {
        if let Some(new) = cur.get(&old.id) {
            if !old.mu.is_subset(&new.mu) {
                violations.push(old.id.clone());
            }
        }
    }
    violations
}

/// Verify that every NPC in `cur` either existed in `prev` or was spawned.
pub fn check_spawn(prev: &NpcSet, cur: &NpcSet) -> Vec<String> {
    let mut unexplained = Vec::new();
    for n in &cur.npcs {
        if prev.get(&n.id).is_none() {
            // A spawn is legal; what is illegal is an NPC that appears with a
            // non-empty mu, because that memory came from nowhere.
            if !n.mu.is_empty() {
                unexplained.push(n.id.clone());
            }
        }
    }
    unexplained
}

/// Verify that an adapter dropped from the active set left a tombstone.
pub fn check_retire(prev: &NpcSet, cur: &NpcSet) -> Vec<String> {
    let mut missing = Vec::new();
    for old in &prev.npcs {
        if cur.get(&old.id).is_none() && !cur.retired.contains(&old.id) {
            missing.push(old.id.clone());
        }
    }
    missing
}

#[cfg(test)]
mod tests {
    use super::*;

    fn npc(id: &str) -> Npc {
        Npc::new(id, 10, 12)
    }

    #[test]
    fn memory_is_monotonic_across_cycles() {
        let mut prev = NpcSet::new();
        let mut a = npc("py");
        a.remember("h1");
        prev.spawn(a);

        let mut cur = NpcSet::new();
        let mut a2 = npc("py");
        a2.remember("h1");
        a2.remember("h2");
        cur.spawn(a2);

        assert!(check_monotonic(&prev, &cur).is_empty());
    }

    #[test]
    fn losing_a_hash_is_a_violation() {
        let mut prev = NpcSet::new();
        let mut a = npc("py");
        a.remember("h1");
        a.remember("h2");
        prev.spawn(a);

        let mut cur = NpcSet::new();
        let mut a2 = npc("py");
        a2.remember("h1");
        cur.spawn(a2);

        assert_eq!(check_monotonic(&prev, &cur), vec!["py".to_string()]);
    }

    #[test]
    fn retire_leaves_a_tombstone() {
        // Retirement is an operation on a live set: the NPC must be present for
        // `retire` to record a tombstone, which mirrors reality — you retire an
        // adapter that ran, not one that never existed.
        let mut prev = NpcSet::new();
        prev.spawn(npc("py"));

        let mut cur = NpcSet::new();
        cur.spawn(npc("py"));
        cur.retire("py");

        assert_eq!(cur.retired, vec!["py".to_string()]);
        assert!(cur.get("py").is_none());
        assert!(check_retire(&prev, &cur).is_empty());
    }

    #[test]
    fn dropping_without_tombstone_is_reported() {
        let mut prev = NpcSet::new();
        prev.spawn(npc("py"));
        let cur = NpcSet::new();
        assert_eq!(check_retire(&prev, &cur), vec!["py".to_string()]);
    }

    #[test]
    fn spawn_with_empty_memory_is_fine() {
        let prev = NpcSet::new();
        let mut cur = NpcSet::new();
        cur.spawn(npc("ts"));
        assert!(check_spawn(&prev, &cur).is_empty());
    }

    #[test]
    fn spawn_with_memory_out_of_nowhere_is_reported() {
        let prev = NpcSet::new();
        let mut cur = NpcSet::new();
        let mut a = npc("ts");
        a.remember("h1");
        cur.spawn(a);
        assert_eq!(check_spawn(&prev, &cur), vec!["ts".to_string()]);
    }
}
