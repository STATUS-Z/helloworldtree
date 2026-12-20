//! Reconstruction: observed edges, generated edges, and the superstate quotient.
//!
//! ```latex
//! E_t=E_t^{\mathrm{obs}}\cup E_t^{\mathrm{gen}}
//! E_t^{\mathrm{gen}}=\{(u,v):\alpha_u\text{ chose }\alpha_v\}
//!
//! \mathrm{Superstate}(G)=
//! \bigl\{\{x,y\}\subseteq V_t:
//! |N^{-}(x)\cap N^{-}(y)|=1
//! \land |N^{+}(x)\cap N^{+}(y)|=1
//! \bigr\}
//! ```
//!
//! The README defined the superstate; nothing computed it. This module does.

use std::collections::{BTreeSet, HashMap, HashSet};

use crate::vessel::{Edge, EdgeKind, Graph, Node};

/// A witnessed choice: `alpha_u` chose `alpha_v`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChoiceWitness {
    pub from: String,
    pub to: String,
}

/// `E_t = E_obs union E_gen`, deduplicated on `(from, to, kind)`.
pub fn union_edges(observed: &[Edge], generated: &[Edge]) -> Vec<Edge> {
    let mut seen: HashSet<(String, String, EdgeKind)> = HashSet::new();
    let mut out = Vec::new();
    for e in observed.iter().chain(generated.iter()) {
        let key = (e.from.clone(), e.to.clone(), e.kind);
        if seen.insert(key) {
            out.push(e.clone());
        }
    }
    out
}

/// `E_gen` from the choices agents made.
pub fn e_gen_from_choice(witnesses: &[ChoiceWitness]) -> Vec<Edge> {
    witnesses
        .iter()
        .map(|w| Edge {
            from: w.from.clone(),
            to: w.to.clone(),
            kind: EdgeKind::References,
        })
        .collect()
}

/// A quotient class: two or more nodes sharing exactly one predecessor and
/// exactly one successor.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Superstate {
    pub id: String,
    pub members: Vec<String>,
    pub common_pred: String,
    pub common_succ: String,
}

/// The predecessor set of every node.
fn predecessors(edges: &[Edge]) -> HashMap<String, BTreeSet<String>> {
    let mut map: HashMap<String, BTreeSet<String>> = HashMap::new();
    for e in edges {
        map.entry(e.to.clone()).or_default().insert(e.from.clone());
    }
    map
}

/// The successor set of every node.
fn successors(edges: &[Edge]) -> HashMap<String, BTreeSet<String>> {
    let mut map: HashMap<String, BTreeSet<String>> = HashMap::new();
    for e in edges {
        map.entry(e.from.clone()).or_default().insert(e.to.clone());
    }
    map
}

/// `Superstate(G)`: pairs whose predecessor and successor sets each intersect
/// in exactly one node.
///
/// The two "exactly one" conditions are what make the quotient meaningful: a
/// pair sharing no predecessor is unrelated, and a pair sharing many is a hub,
/// not a superstate.
pub fn superstate(graph: &Graph) -> Vec<Superstate> {
    let nodes: Vec<Node> = graph.nodes().cloned().collect();
    let edges = graph.edges();
    let preds = predecessors(edges);
    let succs = successors(edges);

    let empty: BTreeSet<String> = BTreeSet::new();
    let mut out = Vec::new();
    let mut used: HashSet<String> = HashSet::new();

    for i in 0..nodes.len() {
        for j in (i + 1)..nodes.len() {
            let x = &nodes[i].id;
            let y = &nodes[j].id;
            if used.contains(x) || used.contains(y) {
                continue;
            }
            let px = preds.get(x).unwrap_or(&empty);
            let py = preds.get(y).unwrap_or(&empty);
            let sx = succs.get(x).unwrap_or(&empty);
            let sy = succs.get(y).unwrap_or(&empty);

            let common_pred: Vec<&String> = px.intersection(py).collect();
            let common_succ: Vec<&String> = sx.intersection(sy).collect();

            if common_pred.len() == 1 && common_succ.len() == 1 {
                let members = vec![x.clone(), y.clone()];
                let id = format!("super:{}", members.join("+"));
                for m in &members {
                    used.insert(m.clone());
                }
                out.push(Superstate {
                    id,
                    members,
                    common_pred: common_pred[0].clone(),
                    common_succ: common_succ[0].clone(),
                });
            }
        }
    }
    out
}

/// The invariant, stated as a predicate over one candidate pair.
///
/// Exposed so a caller can check a proposed superstate without recomputing the
/// whole quotient.
pub fn is_superstate_pair(
    x: &str,
    y: &str,
    edges: &[Edge],
) -> bool {
    let preds = predecessors(edges);
    let succs = successors(edges);
    let empty: BTreeSet<String> = BTreeSet::new();
    let common_pred = preds.get(x).unwrap_or(&empty).intersection(preds.get(y).unwrap_or(&empty)).count();
    let common_succ = succs.get(x).unwrap_or(&empty).intersection(succs.get(y).unwrap_or(&empty)).count();
    common_pred == 1 && common_succ == 1
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vessel::{EdgeKind, Graph, Node, NodeKind};

    fn node(g: &mut Graph, id: &str) {
        g.insert_node(Node {
            id: id.into(),
            source: "t".into(),
            kind: NodeKind::Symbol,
            label: id.into(),
        });
    }

    fn edge(g: &mut Graph, a: &str, b: &str) {
        g.insert_edge(Edge {
            from: a.into(),
            to: b.into(),
            kind: EdgeKind::References,
        });
    }

    #[test]
    fn union_deduplicates() {
        let a = Edge { from: "a".into(), to: "b".into(), kind: EdgeKind::Calls };
        let b = Edge { from: "a".into(), to: "b".into(), kind: EdgeKind::Calls };
        let c = Edge { from: "b".into(), to: "c".into(), kind: EdgeKind::Calls };
        assert_eq!(union_edges(&[a], &[b, c]).len(), 2);
    }

    #[test]
    fn generated_edges_come_from_choice() {
        let w = vec![ChoiceWitness { from: "u".into(), to: "v".into() }];
        let e = e_gen_from_choice(&w);
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].from, "u");
    }

    #[test]
    fn shared_single_pred_and_succ_is_a_superstate() {
        // p -> x, p -> y, x -> s, y -> s
        let mut g = Graph::new();
        for id in ["p", "x", "y", "s"] {
            node(&mut g, id);
        }
        edge(&mut g, "p", "x");
        edge(&mut g, "p", "y");
        edge(&mut g, "x", "s");
        edge(&mut g, "y", "s");
        let ss = superstate(&g);
        assert_eq!(ss.len(), 1);
        assert_eq!(ss[0].common_pred, "p");
        assert_eq!(ss[0].common_succ, "s");
    }

    #[test]
    fn no_superstate_when_preds_differ() {
        let mut g = Graph::new();
        for id in ["p", "q", "x", "y", "s"] {
            node(&mut g, id);
        }
        edge(&mut g, "p", "x");
        edge(&mut g, "q", "y");
        edge(&mut g, "x", "s");
        edge(&mut g, "y", "s");
        assert!(superstate(&g).is_empty());
        assert!(!is_superstate_pair("x", "y", g.edges()));
    }

    #[test]
    fn pair_predicate_matches_the_quotient() {
        let mut g = Graph::new();
        for id in ["p", "x", "y", "s"] {
            node(&mut g, id);
        }
        edge(&mut g, "p", "x");
        edge(&mut g, "p", "y");
        edge(&mut g, "x", "s");
        edge(&mut g, "y", "s");
        assert!(is_superstate_pair("x", "y", g.edges()));
    }
}
