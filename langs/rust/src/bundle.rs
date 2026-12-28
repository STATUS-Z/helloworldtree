//! The persistent bundle: `B*_t`.
//!
//! ```latex
//! \mathcal{B}_t      = (G_t,\; C_t,\; P_t,\; F_t)
//! G_t                = (V_t,\; E_t,\; A_t,\; T_t)
//! \mathcal{B}^{\star}_t = (G_t,\; C_t,\; P_t,\; F_t,\;
//!                           \mathcal{N}_t,\; \mathcal{T}_t,\;
//!                           \mathcal{R}_t,\; \mathcal{M}_t,\; \Pi_t)
//!
//! \mathcal{N}_t = \{ n_i \}
//! n_i           = (\mathrm{id}_i,\; \mu_i,\; \pi_i,\; \omega_i,\; \tau_i)
//! \mathcal{T}_t = (\mathcal{F}_t,\; \rho_t,\; \Lambda_t,\; \mathrm{reach}_t)
//! \mathcal{R}_t = (\mathrm{provider}_t,\; \rho_t^{\mathrm{res}},\;
//!                   \kappa_t^{\mathrm{res}},\; \mathrm{scope}_t)
//! \mathcal{M}_t = (\mathrm{ipc}_t,\; \mathrm{mpki}_t,\; \mathrm{bw}_t,\; \mathrm{cycles}_t)
//! \Pi_t         = (\text{induction},\; \text{NAS step},\;
//!                   \text{transport step},\; \text{draw decision})
//! ```
//!
//! Every leaf is a gate row or a measured scalar. The bundle is what
//! `verify_full.py` reads and what the frontend renders — `RunReport` stays for
//! compatibility but is no longer the artifact.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::gate::{table_admissible, GateRow};
use crate::npc::NpcSet;

/// `G_t = (V_t, E_t, A_t, T_t)` — the graph quarter.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct GraphQuarter {
    /// `V_t` — nodes, as rows so each is checkable.
    pub v: Vec<GateRow>,
    /// `E_t` — edges.
    pub e: Vec<GateRow>,
    /// `A_t` — adapters that ran.
    pub a: Vec<GateRow>,
    /// `T_t` — transport: the repo-intake path that already exists.
    pub t: Vec<GateRow>,
}

/// `C_t` — coherence. The split's two layers.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct CoherenceQuarter {
    pub l_coh: Vec<GateRow>,
    pub l_class: Vec<GateRow>,
}

/// `P_t` — the alignment panel.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AlignQuarter {
    pub rows: Vec<GateRow>,
}

/// `F_t` — the fitness/NAS record.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct FitnessQuarter {
    pub rows: Vec<GateRow>,
}

/// `T_t` — trace: the span tree and its reachability.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct TraceQuarter {
    pub spans: Vec<SpanRecord>,
    pub reach: Vec<GateRow>,
}

/// One span, mirroring the Python `@span` shape so the tree serializes once.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct SpanRecord {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub run_type: String,
    pub start_ms: f64,
    pub end_ms: Option<f64>,
    pub error: Option<String>,
}

/// `R_t` — resources. `provider` is `None` because there is no remote capacity
/// beyond repo intake, and the refusal says so.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct ResourceQuarter {
    pub provider: Option<String>,
    pub rows: Vec<GateRow>,
}

/// `M_t` — the v-power meters.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct MeterQuarter {
    pub counters: Option<Counters>,
    /// False unless a real delta was measured. The monitor never claims the draw.
    pub draw_claimed: bool,
    pub rows: Vec<GateRow>,
}

/// The raw hardware counters. `None` in `MeterQuarter` when unavailable.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub struct Counters {
    pub ipc: f64,
    pub mpki: f64,
    pub bw_gbps: f64,
    pub cycles: u64,
}

/// `Pi_t` — the induction profile, NAS step, transport step, draw decision.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct PiQuarter {
    pub induction: Vec<GateRow>,
    pub nas_step: Vec<GateRow>,
    pub transport_step: Vec<GateRow>,
    pub draw_decision: Vec<GateRow>,
}

/// `detect` — the detection quarter.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct DetectQuarter {
    pub score: Option<f64>,
    pub class: Option<String>,
    pub predicates: BTreeMap<String, f64>,
    pub weights: BTreeMap<String, f64>,
    pub root: Option<String>,
    pub gate_row: Option<GateRow>,
}

/// `reconstruct` — observed edges, generated edges, and the quotient.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct ReconstructQuarter {
    pub e_obs: Vec<GateRow>,
    pub e_gen: Vec<GateRow>,
    pub superstates: Vec<GateRow>,
}

/// `attractor` — the fixed point and the dead-vessel predicate.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AttractorQuarter {
    pub iterates: Vec<GateRow>,
    pub fixed_point: Vec<GateRow>,
    pub converged: Vec<GateRow>,
    pub dead: Vec<GateRow>,
    pub activity: Vec<GateRow>,
}

/// `refusal` — fail modes and unbound symbols.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct RefusalQuarter {
    pub fail_modes: Vec<GateRow>,
    pub unbound: Vec<GateRow>,
}

/// `monoid` — closure, associativity, and the two content operators.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct MonoidQuarter {
    pub closure_ok: Vec<GateRow>,
    pub assoc_ok: Vec<GateRow>,
    pub c_aggregate: Vec<GateRow>,
    pub o_opacity: Vec<GateRow>,
}

/// `support` — the REA-derived support surface.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct SupportQuarter {
    pub rows: Vec<GateRow>,
    pub coverage: Vec<GateRow>,
    pub registry: Vec<GateRow>,
}

/// `B*_t`.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Bundle {
    pub schema: u32,
    /// `"live"` or `"demo"`. A live bundle never contains `Demo` rows; a demo
    /// bundle never contains `Measured` rows.
    pub mode: String,
    pub g: GraphQuarter,
    pub c: CoherenceQuarter,
    pub p: AlignQuarter,
    pub f: FitnessQuarter,
    pub n: NpcSetRecord,
    pub t: TraceQuarter,
    pub r: ResourceQuarter,
    pub m: MeterQuarter,
    pub pi: PiQuarter,
    pub detect: DetectQuarter,
    pub reconstruct: ReconstructQuarter,
    pub attractor: AttractorQuarter,
    pub refusal: RefusalQuarter,
    pub monoid: MonoidQuarter,
    /// The Sem layer's rows: decode and encode, measured or refused.
    #[serde(default)]
    pub sem: Vec<GateRow>,
    /// The run counter: `runs.local` measured, `runs.global` refused.
    #[serde(default)]
    pub runs: Vec<GateRow>,
    /// Checkpoint positions for the timeline.
    #[serde(default)]
    pub checkpoints: Vec<serde_json::Value>,
    /// Deadline-miss interrupts.
    #[serde(default)]
    pub interrupts: Vec<serde_json::Value>,
    /// The persistent banner, when the bundle is a demo.
    #[serde(default)]
    pub banner: Option<String>,
    /// Which surface produced the bundle.
    #[serde(default)]
    pub vessel: Option<String>,
    /// When it was generated.
    #[serde(default)]
    pub generated_at: Option<String>,
    /// The support surface: one route row per detected target.
    #[serde(default)]
    pub support: SupportQuarter,
}

/// The serializable form of `NpcSet`.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct NpcSetRecord {
    pub npcs: Vec<NpcRecord>,
    pub retired: Vec<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct NpcRecord {
    pub id: String,
    pub mu: Vec<String>,
    pub pi: u32,
    pub omega: String,
    pub tau: u32,
}

impl From<&NpcSet> for NpcSetRecord {
    fn from(set: &NpcSet) -> Self {
        Self {
            npcs: set
                .npcs
                .iter()
                .map(|n| {
                    let mut mu: Vec<String> = n.mu.iter().cloned().collect();
                    mu.sort();
                    NpcRecord {
                        id: n.id.clone(),
                        mu,
                        pi: n.pi,
                        omega: n.omega.as_str().to_string(),
                        tau: n.tau,
                    }
                })
                .collect(),
            retired: set.retired.clone(),
        }
    }
}

impl Bundle {
    pub fn new(mode: impl Into<String>) -> Self {
        Self {
            schema: 1,
            mode: mode.into(),
            ..Default::default()
        }
    }

    /// Every row in the bundle, flattened, for admission checking.
    pub fn all_rows(&self) -> Vec<&GateRow> {
        let mut rows: Vec<&GateRow> = Vec::new();
        rows.extend(&self.g.v);
        rows.extend(&self.g.e);
        rows.extend(&self.g.a);
        rows.extend(&self.g.t);
        rows.extend(&self.c.l_coh);
        rows.extend(&self.c.l_class);
        rows.extend(&self.p.rows);
        rows.extend(&self.f.rows);
        rows.extend(&self.t.reach);
        rows.extend(&self.r.rows);
        rows.extend(&self.m.rows);
        rows.extend(&self.pi.induction);
        rows.extend(&self.pi.nas_step);
        rows.extend(&self.pi.transport_step);
        rows.extend(&self.pi.draw_decision);
        if let Some(r) = &self.detect.gate_row {
            rows.push(r);
        }
        rows.extend(&self.reconstruct.e_obs);
        rows.extend(&self.reconstruct.e_gen);
        rows.extend(&self.reconstruct.superstates);
        rows.extend(&self.attractor.iterates);
        rows.extend(&self.attractor.fixed_point);
        rows.extend(&self.attractor.converged);
        rows.extend(&self.attractor.dead);
        rows.extend(&self.attractor.activity);
        rows.extend(&self.refusal.fail_modes);
        rows.extend(&self.refusal.unbound);
        rows.extend(&self.monoid.closure_ok);
        rows.extend(&self.monoid.assoc_ok);
        rows.extend(&self.monoid.c_aggregate);
        rows.extend(&self.monoid.o_opacity);
        rows.extend(&self.sem);
        rows.extend(&self.runs);
        rows.extend(&self.support.rows);
        rows.extend(&self.support.coverage);
        rows.extend(&self.support.registry);
        rows
    }

    /// The whole table is admissible when every row is measured or refused.
    /// A demo bundle is expected to fail this — that is the point.
    pub fn admissible(&self) -> bool {
        let owned: Vec<GateRow> = self.all_rows().into_iter().cloned().collect();
        table_admissible(&owned)
    }

    /// The three-evidence invariant: a live bundle carries no demo rows, and a
    /// demo bundle carries no measured rows.
    pub fn mode_is_pure(&self) -> bool {
        use crate::gate::Evidence;
        match self.mode.as_str() {
            "live" => !self.all_rows().iter().any(|r| r.evidence == Evidence::Demo),
            "demo" => !self.all_rows().iter().any(|r| r.evidence == Evidence::Measured),
            _ => false,
        }
    }

    pub fn to_json(&self) -> Result<String, serde_json::Error> {
        serde_json::to_string_pretty(self)
    }

    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gate::GateRow;

    #[test]
    fn live_bundle_rejects_demo_rows() {
        let mut b = Bundle::new("live");
        b.g.v.push(GateRow::measured("nodes", 3.0));
        assert!(b.mode_is_pure());

        b.g.v.push(GateRow::demo("nodes", 3.0));
        assert!(!b.mode_is_pure());
    }

    #[test]
    fn demo_bundle_rejects_measured_rows() {
        let mut b = Bundle::new("demo");
        b.g.v.push(GateRow::demo("nodes", 3.0));
        assert!(b.mode_is_pure());

        b.g.v.push(GateRow::measured("nodes", 3.0));
        assert!(!b.mode_is_pure());
    }

    #[test]
    fn demo_bundle_is_not_admissible() {
        let mut b = Bundle::new("demo");
        b.g.v.push(GateRow::demo("nodes", 3.0));
        assert!(!b.admissible());
    }

    #[test]
    fn live_bundle_with_measured_and_refused_is_admissible() {
        let mut b = Bundle::new("live");
        b.g.v.push(GateRow::measured("nodes", 3.0));
        b.m.rows.push(GateRow::refused("vpower.draw", "no remote capacity"));
        assert!(b.admissible());
        assert!(b.mode_is_pure());
    }

    #[test]
    fn bundle_round_trips_through_json() {
        let mut b = Bundle::new("live");
        b.g.v.push(GateRow::measured("nodes", 3.0));
        let s = b.to_json().unwrap();
        let back = Bundle::from_json(&s).unwrap();
        assert_eq!(back.mode, "live");
        assert_eq!(back.all_rows().len(), 1);
    }
}
