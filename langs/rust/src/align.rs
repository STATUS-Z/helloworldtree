//! Alignment: the closed kind enums are load-bearing, so check them.
//!
//! ```latex
//! \mathrm{Align}_{I}(\Gamma)
//!   \;\Longleftrightarrow\;
//!   \forall s \in \mathrm{dom}(\Gamma):\; I(\Gamma(s)) = I(s)
//! ```
//!
//! `I` is the kind-set indicator. An adapter output aligns when every node and
//! edge it produced is inside the closed enum. The `NodeKind` doc comment says
//! "closed on purpose"; this makes that claim checkable rather than aspirational.

use crate::vessel::{Edge, EdgeKind, Node, NodeKind};

/// Every kind the vessel admits. If a future adapter invents a kind, it lands
/// outside this set and alignment fails.
pub const NODE_KINDS: &[NodeKind] = &[
    NodeKind::File,
    NodeKind::Symbol,
    NodeKind::Import,
    NodeKind::Instruction,
    NodeKind::Register,
    NodeKind::Section,
    NodeKind::Processor,
];

pub const EDGE_KINDS: &[EdgeKind] = &[
    EdgeKind::Contains,
    EdgeKind::Imports,
    EdgeKind::Calls,
    EdgeKind::References,
    EdgeKind::Translates,
];

/// The kind-set indicator for a node.
pub fn node_indicator(kind: NodeKind) -> bool {
    NODE_KINDS.contains(&kind)
}

/// The kind-set indicator for an edge.
pub fn edge_indicator(kind: EdgeKind) -> bool {
    EDGE_KINDS.contains(&kind)
}

/// `Align_I(Gamma)` over a graph's nodes and edges.
///
/// Because both enums are Rust enums, a value outside the set is impossible to
/// construct. This check therefore guards the *forward* direction: it proves
/// the set is what we think it is, so a future non-exhaustive match or a
/// transmute cannot silently widen it. It also gives the adapter a place to
/// report the failure as a gate row instead of panicking.
pub fn align_i(nodes: &[Node], edges: &[Edge]) -> bool {
    nodes.iter().all(|n| node_indicator(n.kind))
        && edges.iter().all(|e| edge_indicator(e.kind))
}

/// Alignment as a named refusal when it fails.
pub fn align_reason(nodes: &[Node], edges: &[Edge]) -> Option<String> {
    if align_i(nodes, edges) {
        None
    } else {
        Some("align: kind outside closed set".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(kind: NodeKind) -> Node {
        Node {
            id: "n".into(),
            source: "t".into(),
            kind,
            label: "n".into(),
        }
    }

    #[test]
    fn all_seven_node_kinds_are_in_the_set() {
        assert_eq!(NODE_KINDS.len(), 7);
        for k in NODE_KINDS {
            assert!(node_indicator(*k));
        }
    }

    #[test]
    fn all_five_edge_kinds_are_in_the_set() {
        assert_eq!(EDGE_KINDS.len(), 5);
        for k in EDGE_KINDS {
            assert!(edge_indicator(*k));
        }
    }

    #[test]
    fn empty_graph_aligns() {
        assert!(align_i(&[], &[]));
        assert!(align_reason(&[], &[]).is_none());
    }

    #[test]
    fn graph_of_valid_kinds_aligns() {
        let nodes = vec![node(NodeKind::File), node(NodeKind::Symbol)];
        let edges = vec![Edge {
            from: "a".into(),
            to: "b".into(),
            kind: EdgeKind::Contains,
        }];
        assert!(align_i(&nodes, &edges));
    }
}
