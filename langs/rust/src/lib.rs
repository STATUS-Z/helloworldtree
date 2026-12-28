//! Hello World Tree — Rust crate.
//!
//! HOS here is **logic only**: JobCap / HostConstraints / admit / plan.
//! No FLWR, bloom, or `hos.exe` — those stay in flwr-os-workspace.
//!
//! Beyond the stage-one skeleton this crate carries the enforced vessel:
//! a gate, detection, reconstruction, an attractor, a monoid check, refusal
//! modes, NPC memory, a hard deadline, NAS, alignment, the `B*_t` bundle,
//! a v-power monitor, and the SLEIGH path.

pub mod align;
pub mod attractor;
pub mod bundle;
pub mod deadline;
pub mod detect;
pub mod gate;
pub mod hos;
pub mod monoid;
pub mod nas;
pub mod npc;
pub mod reconstruct;
pub mod refuse;
pub mod support;
pub mod vessel;
pub mod vpower;

#[cfg(feature = "sleigh")]
pub mod sleigh;

#[cfg(feature = "python")]
pub mod poc;

pub use align::{align_i, align_reason, EDGE_KINDS, NODE_KINDS};
pub use attractor::{attractor, is_dead, AttractorResult, NO_CONVERGENCE};
pub use bundle::{
    AlignQuarter, AttractorQuarter, Bundle, CoherenceQuarter, Counters, DetectQuarter,
    FitnessQuarter, GraphQuarter, MeterQuarter, MonoidQuarter, NpcRecord, NpcSetRecord,
    PiQuarter, ReconstructQuarter, RefusalQuarter, ResourceQuarter, SpanRecord, TraceQuarter,
};
pub use deadline::{misses, Deadline, FileOutcome};
pub use detect::{
    parse_darkfiniyn_json, run_detect, Class, DetectError, DetectReport, BINARY_UNAVAILABLE,
};
pub use gate::{
    adm, check_rows, evidence_level, rumor, table_admissible, Evidence, GateRow,
};
pub use hos::{
    admit_blob, admit_count, default_hd520, plan_slices, HostConstraints, IoPrio, JobCap, MemPrio,
    SlicePlan,
};
pub use monoid::{
    aggregate_C, closure_check, compose, compose_assoc, darkfini, opacity_O, Chain, MonoidCheck,
    OPERATORS,
};
pub use support::{
    detect as support_detect, quarter as support_quarter, registry as support_registry,
    Quarter as SupportQuarter, Registry as SupportRegistry, Target as SupportTarget,
};
pub use nas::{
    admissible, best, fitness, inadmissible_reason, Constraints, Genome, Outcome,
};
pub use npc::{
    check_monotonic, check_retire, check_spawn, Npc, NpcSet, Omega,
};
pub use reconstruct::{
    e_gen_from_choice, is_superstate_pair, superstate, union_edges, ChoiceWitness, Superstate,
};
pub use refuse::{adopt, panel_rows, unbound, FailMode, Symbol};
pub use vessel::{
    Adapter, AdapterRegistry, Edge, EdgeKind, Graph, Node, NodeKind, RunReport, SleighAdapter,
};
pub use vpower::{honest, run as vpower_run, VPowerReport, DRAW_REFUSAL};
