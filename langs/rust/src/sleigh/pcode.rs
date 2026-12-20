//! The p-code vocabulary.
//!
//! These are the operations a lift can produce. The set is deliberately small:
//! it covers what a `mov`/`add` sequence needs, and it grows only when a real
//! decode produces an operation it cannot express.

/// One p-code operation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PcodeOp {
    /// Copy the right operand into the left.
    Copy { dst: String, src: String },
    /// Integer addition.
    Add { dst: String, a: String, b: String },
    /// Integer subtraction.
    Sub { dst: String, a: String, b: String },
    /// Load from memory.
    Load { dst: String, space: String, addr: String },
    /// Store to memory.
    Store { space: String, addr: String, src: String },
    /// A no-operation the decoder needed to represent.
    Nop,
}

impl PcodeOp {
    pub fn mnemonic(&self) -> &'static str {
        match self {
            PcodeOp::Copy { .. } => "COPY",
            PcodeOp::Add { .. } => "ADD",
            PcodeOp::Sub { .. } => "SUB",
            PcodeOp::Load { .. } => "LOAD",
            PcodeOp::Store { .. } => "STORE",
            PcodeOp::Nop => "NOP",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mnemonics_are_stable() {
        assert_eq!(PcodeOp::Nop.mnemonic(), "NOP");
        assert_eq!(
            PcodeOp::Copy { dst: "a".into(), src: "b".into() }.mnemonic(),
            "COPY"
        );
    }
}
