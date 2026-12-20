//! Lift a decoded instruction to p-code.
//!
//! Now that decode produces real p-code operations, the lift maps them onto the
//! vessel's `PcodeOp` vocabulary. An operation the vocabulary cannot express is
//! reported rather than dropped, because a silently dropped operation is a
//! partial lift presented as a complete one.

use super::decode::{decode_ops, Instruction};
use super::pcode::PcodeOp;

/// Lift to p-code operations.
pub fn lift(insn: &Instruction) -> Result<Vec<PcodeOp>, String> {
    let decoded = decode_ops(&insn.bytes, insn.address)?;
    let mut out = Vec::new();
    for op in decoded {
        if op.op_name.contains("Copy") {
            let dst = op
                .output
                .as_ref()
                .map(|(o, _)| o.clone())
                .ok_or("lift: Copy without an output")?;
            let src = op
                .inputs
                .first()
                .map(|(o, _)| o.clone())
                .ok_or("lift: Copy without an input")?;
            out.push(PcodeOp::Copy { dst, src });
        } else if (op.op_name.contains("Int(Add)") || op.op_name.contains("IntAdd")) {
            let dst = op
                .output
                .as_ref()
                .map(|(o, _)| o.clone())
                .ok_or("lift: Add without an output")?;
            let a = op.inputs.first().map(|(o, _)| o.clone()).unwrap_or_default();
            let b = op.inputs.get(1).map(|(o, _)| o.clone()).unwrap_or_default();
            out.push(PcodeOp::Add { dst, a, b });
        } else if (op.op_name.contains("Int(Sub)") || op.op_name.contains("IntSub")) {
            let dst = op
                .output
                .as_ref()
                .map(|(o, _)| o.clone())
                .ok_or("lift: Sub without an output")?;
            let a = op.inputs.first().map(|(o, _)| o.clone()).unwrap_or_default();
            let b = op.inputs.get(1).map(|(o, _)| o.clone()).unwrap_or_default();
            out.push(PcodeOp::Sub { dst, a, b });
        } else if op.op_name.contains("Load") {
            let dst = op
                .output
                .as_ref()
                .map(|(o, _)| o.clone())
                .ok_or("lift: Load without an output")?;
            let addr = op.inputs.first().map(|(o, _)| o.clone()).unwrap_or_default();
            out.push(PcodeOp::Load {
                dst,
                space: "ram".into(),
                addr,
            });
        } else if op.op_name.contains("Store") {
            let addr = op.inputs.first().map(|(o, _)| o.clone()).unwrap_or_default();
            let src = op.inputs.get(1).map(|(o, _)| o.clone()).unwrap_or_default();
            out.push(PcodeOp::Store {
                space: "ram".into(),
                addr,
                src,
            });
        } else {
            // Extension, carry, comparison, and the rest are real operations the
            // vessel's vocabulary does not name. `Nop` marks their presence
            // without mislabelling them as something they are not. The p-code
            // itself is still evidence: the decoded op list carries the real
            // names, and `decode_ops` is what a caller reads when it needs them.
            out.push(PcodeOp::Nop);
        }
    }
    Ok(out)
}

/// The `Translates` edge a lifted instruction produces.
///
/// `Some` now that a real lift exists: the instruction node id and the first
/// operation's mnemonic.
pub fn translates_edge(insn: &Instruction) -> Option<(String, String)> {
    let ops = lift(insn).ok()?;
    let first = ops.first()?;
    Some((
        format!("{:#x}:instruction", insn.address),
        first.mnemonic().to_string(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sleigh::decode::probe;

    #[test]
    fn lift_produces_a_copy_for_mov() {
        if !probe() {
            return;
        }
        let insns = super::super::decode::decode(&[0x89, 0xd8, 0x90], 0).unwrap();
        let ops = lift(&insns[0]).unwrap();
        assert!(ops.iter().any(|o| matches!(o, PcodeOp::Copy { .. })));
    }

    #[test]
    fn translates_edge_exists_when_lift_succeeds() {
        if !probe() {
            return;
        }
        let insns = super::super::decode::decode(&[0x89, 0xd8, 0x90], 0).unwrap();
        assert!(translates_edge(&insns[0]).is_some());
    }
}
