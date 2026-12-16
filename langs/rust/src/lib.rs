//! Hello World Tree — Rust crate: vessel graph + HOS constraint engine.
//!
//! HOS here is **logic only**: JobCap / HostConstraints / admit / plan.
//! No FLWR, bloom, or `hos.exe` — those stay in flwr-os-workspace.

pub mod hos;
pub mod vessel;

pub use hos::{
    admit_blob, admit_count, default_hd520, plan_slices, HostConstraints, IoPrio, JobCap, MemPrio,
    SlicePlan,
};
pub use vessel::{
    Adapter, AdapterRegistry, Edge, EdgeKind, Graph, Node, NodeKind, RunReport,
};
