//! The monoid: closure, associativity, and the two Darkfini operators that
//! carry content.
//!
//! ```latex
//! \mathsf{C}:\quad
//! \Gamma(\mathcal{C}_{i_1},\dots,\mathcal{C}_{i_n})
//! =\sum_k\mathcal{C}_{i_k}
//!
//! \mathsf{O}:\quad
//! \mathrm{NoCloning}(\psi)=1
//! \Rightarrow
//! \forall\mathcal{O}:\mathcal{O}(\psi)=\psi
//! \Rightarrow\mathcal{O}=\mathbb{I}
//!
//! x,y\in\mathsf{Darkfini}\Rightarrow x\circ y\in\mathsf{Darkfini}
//! \text{compose\_assoc: }(x\circ y)\circ z=x\circ(y\circ z)
//! ```
//!
//! A chain is a sequence of the seven operators. Composition is concatenation.
//! Because that is a free monoid, closure and associativity are structural —
//! and the point of checking them is that a future change to composition cannot
//! silently break either.

/// The seven operators.
pub const OPERATORS: [&str; 7] = ["T", "N", "C", "O", "E", "I", "X"];

/// A Darkfini chain: a finite sequence over the seven operators.
pub type Chain = Vec<String>;

/// The `Darkfini` seven-tuple.
pub fn darkfini() -> [&'static str; 7] {
    OPERATORS
}

/// Composition is concatenation.
pub fn compose(x: &Chain, y: &Chain) -> Chain {
    let mut out = x.clone();
    out.extend(y.iter().cloned());
    out
}

/// Closure: the composite is a chain over the same seven operators.
pub fn closure_check(x: &Chain) -> bool {
    x.iter().all(|op| OPERATORS.contains(&op.as_str()))
}

/// Associativity: `(x . y) . z == x . (y . z)`.
pub fn compose_assoc(x: &Chain, y: &Chain, z: &Chain) -> bool {
    compose(&compose(x, y), z) == compose(x, &compose(y, z))
}

/// `Gamma`: aggregation sums the constituents.
///
/// Additive, order-insensitive, and total: the three properties `C` claims.
pub fn aggregate_C(constituents: &[f64]) -> f64 {
    constituents.iter().sum()
}

/// `NoCloning(psi) = 1 => forall O: O(psi) = psi => O = I`.
///
/// Modeled as: a state admits opacity when the only operator in the supplied
/// set that fixes it is the identity. `fixers` are the operators that fix the
/// state; the predicate holds when that set is empty or contains only `"I"`.
pub fn opacity_O(fixers: &[&str]) -> bool {
    fixers.iter().all(|op| *op == "I")
}

/// A whole monoid check, for the bundle.
#[derive(Clone, Debug, PartialEq)]
pub struct MonoidCheck {
    pub closure_ok: bool,
    pub assoc_ok: bool,
    pub c_aggregate: f64,
    pub o_opacity: bool,
}

impl MonoidCheck {
    /// Run every check on representative chains.
    pub fn run() -> Self {
        let x: Chain = vec!["T".into(), "N".into()];
        let y: Chain = vec!["C".into()];
        let z: Chain = vec!["X".into()];

        Self {
            closure_ok: closure_check(&compose(&x, &y)) && closure_check(&compose(&y, &z)),
            assoc_ok: compose_assoc(&x, &y, &z),
            c_aggregate: aggregate_C(&[1.0, 2.0, 3.0]),
            o_opacity: opacity_O(&["I"]),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chain(ops: &[&str]) -> Chain {
        ops.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn closure_holds_for_the_seven() {
        assert!(closure_check(&chain(&["T", "N", "C", "O", "E", "I", "X"])));
    }

    #[test]
    fn closure_rejects_an_unknown_operator() {
        assert!(!closure_check(&chain(&["T", "Q"])));
    }

    #[test]
    fn composition_is_associative() {
        let x = chain(&["T"]);
        let y = chain(&["N", "C"]);
        let z = chain(&["X"]);
        assert!(compose_assoc(&x, &y, &z));
    }

    #[test]
    fn composition_concatenates() {
        assert_eq!(compose(&chain(&["T"]), &chain(&["N"])), chain(&["T", "N"]));
    }

    #[test]
    fn aggregation_is_additive() {
        assert_eq!(aggregate_C(&[1.0, 2.0, 3.0]), 6.0);
        assert_eq!(aggregate_C(&[]), 0.0);
    }

    #[test]
    fn opacity_holds_when_only_identity_fixes() {
        assert!(opacity_O(&["I"]));
        assert!(opacity_O(&[]));
        assert!(!opacity_O(&["I", "O"]));
    }

    #[test]
    fn full_check_passes() {
        let c = MonoidCheck::run();
        assert!(c.closure_ok);
        assert!(c.assoc_ok);
        assert_eq!(c.c_aggregate, 6.0);
        assert!(c.o_opacity);
    }
}
