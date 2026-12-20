//! Hello World Tree — Rust adapter / vessel graph.
//!
//! Rust is the durable half of the non-web toolchain. Where Python analyses in-flight, Rust builds the
//! vessel that survives being put down and picked up again: the process holds the registry, the
//! registry holds the adapters, and the graph is a value that can be serialised and re-read.
//!
//! The vessel also carries the enforced layers: every node and edge may hold a
//! gate row, the registry enforces a hard `tau_2` deadline, alignment is checked
//! at the end of a run, and the NPC set records per-adapter memory.

use std::collections::{HashMap, HashSet};
use std::time::Instant;

use crate::align::align_reason;
use crate::deadline::{misses, Deadline, FileOutcome};
use crate::gate::GateRow;
use crate::hos::{admit_blob, admit_count, JobCap};
use crate::npc::{Npc, NpcSet};


/// One discovered fact about an artifact.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Node {
    pub id: String,
    pub source: String,
    pub kind: NodeKind,
    pub label: String,
}

/// What kind of thing a node is. Closed on purpose — an open string set is how a graph stops being
/// queryable.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum NodeKind {
    File,
    Symbol,
    Import,
    Instruction,
    Register,
    Section,
    Processor,
}

impl NodeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            NodeKind::File => "file",
            NodeKind::Symbol => "symbol",
            NodeKind::Import => "import",
            NodeKind::Instruction => "instruction",
            NodeKind::Register => "register",
            NodeKind::Section => "section",
            NodeKind::Processor => "processor",
        }
    }
}

/// A relation between two nodes.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Edge {
    pub from: String,
    pub to: String,
    pub kind: EdgeKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum EdgeKind {
    Contains,
    Imports,
    Calls,
    References,
    Translates,
}

impl EdgeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            EdgeKind::Contains => "contains",
            EdgeKind::Imports => "imports",
            EdgeKind::Calls => "calls",
            EdgeKind::References => "references",
            EdgeKind::Translates => "translates",
        }
    }
}

/// The vessel. Fully-formed structure, no data.
#[derive(Default, Debug)]
pub struct Graph {
    nodes: HashMap<String, Node>,
    edges: Vec<Edge>,
    seen: HashSet<(String, String, EdgeKind)>,
    /// Insertion order, so serialisation is deterministic and a diff of two runs is meaningful.
    order: Vec<String>,
    /// Gate rows attached to nodes and edges. A row is what makes a node a claim.
    gate: Vec<GateRow>,
}

impl Graph {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn insert_node(&mut self, node: Node) {
        if self.nodes.contains_key(&node.id) {
            return;
        }
        self.order.push(node.id.clone());
        self.nodes.insert(node.id.clone(), node);
    }

    pub fn insert_edge(&mut self, edge: Edge) {
        let key = (edge.from.clone(), edge.to.clone(), edge.kind);
        if self.seen.insert(key) {
            self.edges.push(edge);
        }
    }

    /// Attach a gate row. Rows are kept in insertion order so the bundle is
    /// deterministic.
    pub fn push_gate_row(&mut self, row: GateRow) {
        self.gate.push(row);
    }

    pub fn gate_rows(&self) -> &[GateRow] {
        &self.gate
    }

    pub fn node_count(&self) -> usize {
        self.nodes.len()
    }

    pub fn edge_count(&self) -> usize {
        self.edges.len()
    }

    pub fn nodes(&self) -> impl Iterator<Item = &Node> {
        self.order.iter().filter_map(move |id| self.nodes.get(id))
    }

    pub fn edges(&self) -> &[Edge] {
        &self.edges
    }

    /// Neighbours of a node, undirected. Used by the layout to decide what pulls on what.
    pub fn neighbours(&self, id: &str) -> Vec<&str> {
        let mut out = Vec::new();
        for e in &self.edges {
            if e.from == id {
                out.push(e.to.as_str());
            } else if e.to == id {
                out.push(e.from.as_str());
            }
        }
        out
    }
}

/// What an adapter must implement to contribute to the vessel.
pub trait Adapter: Send + Sync {
    fn id(&self) -> &'static str;
    fn extensions(&self) -> &'static [&'static str];
    /// Cheap pre-check, used before any real work. Returning false is free; returning true then
    /// failing is not.
    fn probe(&self, filename: &str, head: &str) -> bool;
    fn extract(&self, filename: &str, source: &str, graph: &mut Graph);
}

/// Holds every adapter and picks the most specific one for a file.
#[derive(Default)]
pub struct AdapterRegistry {
    adapters: Vec<Box<dyn Adapter>>,
}

impl AdapterRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registration order is precedence order. A precise adapter must be registered before a general
    /// one, which is the same rule a decompiler follows when it prefers an exact processor definition
    /// over an architecture guess.
    pub fn register(&mut self, adapter: Box<dyn Adapter>) {
        self.adapters.push(adapter);
    }

    pub fn resolve(&self, filename: &str, head: &str) -> Option<&dyn Adapter> {
        let lower = filename.to_ascii_lowercase();
        for a in &self.adapters {
            let ext_match = a.extensions().iter().any(|e| lower.ends_with(e));
            if ext_match || a.probe(filename, head) {
                return Some(a.as_ref());
            }
        }
        None
    }

    /// Run every adapter over every file. Unknown files still produce a file node, so the vessel
    /// records what it saw even when it could not read it.
    pub fn run(&self, files: &[(String, String)]) -> RunReport {
        let started = Instant::now();
        let mut graph = Graph::new();
        let mut claimed = 0usize;
        let mut unclaimed = Vec::new();

        for (name, source) in files {
            let head: String = source.chars().take(512).collect();
            match self.resolve(name, &head) {
                Some(adapter) => {
                    adapter.extract(name, source, &mut graph);
                    claimed += 1;
                }
                None => {
                    unclaimed.push(name.clone());
                    graph.insert_node(Node {
                        id: format!("{name}:file"),
                        source: "registry".into(),
                        kind: NodeKind::File,
                        label: name.clone(),
                    });
                }
            }
        }

        RunReport {
            graph,
            claimed,
            unclaimed,
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
            misses: Vec::new(),
            npcs: NpcSet::new(),
        }
    }

    /// Run every adapter over every file under a hard deadline.
    ///
    /// This is the enforced path: a file whose extraction exceeds `tau_2` is a
    /// miss, is excluded from the next bundle, and is never retried. Alignment
    /// is checked at the end and reported as a gate row rather than a panic.
    pub fn run_with_deadline(
        &self,
        files: &[(String, String)],
        tau_2: Deadline,
    ) -> RunReport {
        let started = Instant::now();
        let mut graph = Graph::new();
        let mut claimed = 0usize;
        let mut unclaimed = Vec::new();
        let mut outcomes: Vec<FileOutcome> = Vec::new();
        let mut npcs = NpcSet::new();

        for (name, source) in files {
            let head: String = source.chars().take(512).collect();
            let file_started = Instant::now();
            match self.resolve(name, &head) {
                Some(adapter) => {
                    let adapter_id = adapter.id();
                    if npcs.get(adapter_id).is_none() {
                        npcs.spawn(Npc::new(adapter_id, 10, tau_2.tau_2_ms));
                    }
                    adapter.extract(name, source, &mut graph);
                    let elapsed = file_started.elapsed().as_secs_f64() * 1000.0;
                    let missed = tau_2.miss(elapsed);
                    if let Some(npc) = npcs.get_mut(adapter_id) {
                        npc.remember(name.clone());
                    }
                    if missed {
                        // A miss is excluded from the next bundle: the file is
                        // counted as unclaimed so coverage does not overstate.
                        unclaimed.push(name.clone());
                    } else {
                        claimed += 1;
                    }
                    outcomes.push(FileOutcome {
                        name: name.clone(),
                        elapsed_ms: elapsed,
                        missed,
                    });
                }
                None => {
                    unclaimed.push(name.clone());
                    graph.insert_node(Node {
                        id: format!("{name}:file"),
                        source: "registry".into(),
                        kind: NodeKind::File,
                        label: name.clone(),
                    });
                }
            }
        }

        // Alignment is checked once, on the finished graph.
        let node_list: Vec<Node> = graph.nodes().cloned().collect();
        let edge_list = graph.edges().to_vec();
        let mut align_rows = Vec::new();
        match align_reason(&node_list, &edge_list) {
            None => align_rows.push(GateRow::measured("align.kind_closure", 1.0)),
            Some(reason) => align_rows.push(GateRow::refused("align.kind_closure", reason)),
        }
        for row in align_rows {
            graph.push_gate_row(row);
        }

        let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
        graph.push_gate_row(GateRow::measured("registry.claimed", claimed as f64));
        graph.push_gate_row(GateRow::measured(
            "registry.unclaimed",
            unclaimed.len() as f64,
        ));
        graph.push_gate_row(GateRow::measured("registry.elapsed_ms", elapsed_ms));
        graph.push_gate_row(GateRow::measured("deadline.tau_2_ms", tau_2.tau_2_ms as f64));

        RunReport {
            graph,
            claimed,
            unclaimed,
            elapsed_ms,
            misses: misses(&outcomes),
            npcs,
        }
    }

    /// HOS-capped run: skip oversize blobs, stop at `max_files`. Sync work respects slice budgets
    /// as soft checkpoints (no OS affinity in wasm / Pages).
    pub fn run_capped(&self, files: &[(String, String)], cap: &JobCap) -> RunReport {
        let started = Instant::now();
        let mut graph = Graph::new();
        let mut claimed = 0usize;
        let mut unclaimed = Vec::new();
        let limit = admit_count(cap, files.len());
        let mut slice_mark = Instant::now();

        for (name, source) in files.iter().take(limit) {
            let bytes = source.len() as u64;
            if !admit_blob(cap, bytes.max(1)) {
                unclaimed.push(name.clone());
                continue;
            }
            let head: String = source.chars().take(512).collect();
            match self.resolve(name, &head) {
                Some(adapter) => {
                    adapter.extract(name, source, &mut graph);
                    claimed += 1;
                }
                None => {
                    unclaimed.push(name.clone());
                    graph.insert_node(Node {
                        id: format!("{name}:file"),
                        source: "registry".into(),
                        kind: NodeKind::File,
                        label: name.clone(),
                    });
                }
            }
            if slice_mark.elapsed().as_millis() as u32 >= cap.slice_ms {
                // Soft yield point for native hosts; wasm callers still get the same cut.
                slice_mark = Instant::now();
            }
        }

        RunReport {
            graph,
            claimed,
            unclaimed,
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
            misses: Vec::new(),
            npcs: NpcSet::new(),
        }
    }
}

/// Everything one run produced. Kept as a struct so the caller can report on coverage, which is the
/// number that tells you whether the registry is any good.
#[derive(Debug)]
pub struct RunReport {
    pub graph: Graph,
    pub claimed: usize,
    pub unclaimed: Vec<String>,
    pub elapsed_ms: f64,
    /// Files whose extraction exceeded `tau_2`. Excluded from the next bundle,
    /// never retried.
    pub misses: Vec<String>,
    /// The NPC set this run produced, carrying per-adapter memory forward.
    pub npcs: NpcSet,
}

impl RunReport {
    pub fn summary(&self) -> String {
        format!(
            "{} nodes, {} edges, {} claimed, {} unclaimed, {:.2}ms",
            self.graph.node_count(),
            self.graph.edge_count(),
            self.claimed,
            self.unclaimed.len(),
            self.elapsed_ms
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hos::default_hd520;

    struct FakeAdapter;

    impl Adapter for FakeAdapter {
        fn id(&self) -> &'static str {
            "fake"
        }
        fn extensions(&self) -> &'static [&'static str] {
            &[".fake"]
        }
        fn probe(&self, _filename: &str, _head: &str) -> bool {
            false
        }
        fn extract(&self, filename: &str, _source: &str, graph: &mut Graph) {
            graph.insert_node(Node {
                id: format!("{filename}:file"),
                source: "fake".into(),
                kind: NodeKind::File,
                label: filename.into(),
            });
        }
    }

    #[test]
    fn registry_claims_by_extension() {
        let mut reg = AdapterRegistry::new();
        reg.register(Box::new(FakeAdapter));
        assert!(reg.resolve("a.fake", "").is_some());
        assert!(reg.resolve("a.other", "").is_none());
    }

    #[test]
    fn unknown_files_still_produce_a_node() {
        let reg = AdapterRegistry::new();
        let report = reg.run(&[("mystery.bin".to_string(), "???".to_string())]);
        assert_eq!(report.graph.node_count(), 1);
        assert_eq!(report.unclaimed.len(), 1);
    }

    #[test]
    fn duplicate_edges_collapse() {
        let mut g = Graph::new();
        g.insert_node(Node {
            id: "a".into(),
            source: "t".into(),
            kind: NodeKind::File,
            label: "a".into(),
        });
        g.insert_node(Node {
            id: "b".into(),
            source: "t".into(),
            kind: NodeKind::Symbol,
            label: "b".into(),
        });
        for _ in 0..3 {
            g.insert_edge(Edge {
                from: "a".into(),
                to: "b".into(),
                kind: EdgeKind::Contains,
            });
        }
        assert_eq!(g.edge_count(), 1);
    }

    #[test]
    fn neighbours_are_undirected() {
        let mut g = Graph::new();
        g.insert_node(Node {
            id: "a".into(),
            source: "t".into(),
            kind: NodeKind::File,
            label: "a".into(),
        });
        g.insert_node(Node {
            id: "b".into(),
            source: "t".into(),
            kind: NodeKind::Symbol,
            label: "b".into(),
        });
        g.insert_edge(Edge {
            from: "a".into(),
            to: "b".into(),
            kind: EdgeKind::Contains,
        });
        assert_eq!(g.neighbours("a"), vec!["b"]);
        assert_eq!(g.neighbours("b"), vec!["a"]);
    }

    #[test]
    fn run_capped_stops_at_max_files() {
        let reg = AdapterRegistry::new();
        let files: Vec<(String, String)> = (0..60)
            .map(|i| (format!("f{i}.bin"), "x".into()))
            .collect();
        let cap = default_hd520().job;
        let report = reg.run_capped(&files, &cap);
        assert_eq!(report.graph.node_count(), cap.max_files as usize);
    }
}

/// Claims binary artifacts and runs the SLEIGH decode path.
///
/// A file that cannot be decoded is a miss, not a crash: the adapter records a
/// refusal row and returns. This is the only adapter that can produce
/// `Instruction`, `Register`, and `Processor` nodes, and it produces them only
/// when a real decode succeeds.
pub struct SleighAdapter {
    /// Bytes to probe. Real use supplies the file's head.
    pub max_bytes: usize,
}

impl Default for SleighAdapter {
    fn default() -> Self {
        Self { max_bytes: 64 }
    }
}

impl Adapter for SleighAdapter {
    fn id(&self) -> &'static str {
        "sleigh"
    }

    fn extensions(&self) -> &'static [&'static str] {
        &[".bin", ".o", ".elf"]
    }

    fn probe(&self, filename: &str, _head: &str) -> bool {
        let lower = filename.to_ascii_lowercase();
        self.extensions().iter().any(|e| lower.ends_with(e))
    }

    fn extract(&self, filename: &str, source: &str, graph: &mut Graph) {
        let file_id = format!("{filename}:file");
        graph.insert_node(Node {
            id: file_id.clone(),
            source: "sleigh".into(),
            kind: NodeKind::File,
            label: filename.to_string(),
        });

        // A text source is not a binary; refuse rather than pretend.
        let bytes: Vec<u8> = source.bytes().take(self.max_bytes).collect();
        if bytes.is_empty() {
            graph.push_gate_row(GateRow::refused(
                &format!("{filename}:decode"),
                "no SLEIGH decoder present",
            ));
            return;
        }

        #[cfg(feature = "sleigh")]
        {
            match crate::sleigh::decode::decode(&bytes, 0) {
                Ok(insns) => {
                    for insn in &insns {
                        let id = format!("{:#x}:instruction", insn.address);
                        graph.insert_node(Node {
                            id: id.clone(),
                            source: "sleigh".into(),
                            kind: NodeKind::Instruction,
                            label: insn.mnemonic.clone(),
                        });
                        graph.insert_edge(Edge {
                            from: file_id.clone(),
                            to: id,
                            kind: EdgeKind::Contains,
                        });
                        // The Translates edge exists only when a lift does.
                        if let Some((from, to)) =
                            crate::sleigh::lift::translates_edge(insn)
                        {
                            graph.insert_edge(Edge {
                                from,
                                to,
                                kind: EdgeKind::Translates,
                            });
                        }
                    }
                    graph.push_gate_row(GateRow::measured(
                        &format!("{filename}:decode"),
                        insns.len() as f64,
                    ));
                }
                Err(reason) => {
                    graph.push_gate_row(GateRow::refused(
                        &format!("{filename}:decode"),
                        reason,
                    ));
                }
            }
        }
        #[cfg(not(feature = "sleigh"))]
        {
            let _ = &bytes;
            graph.push_gate_row(GateRow::refused(
                &format!("{filename}:decode"),
                "no SLEIGH decoder present",
            ));
        }
    }
}
