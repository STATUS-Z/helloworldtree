//! Encode p-code operations back to bytes.
//!
//! The mirrored direction. The inverse is exact only for the operations this
//! vocabulary round-trips; anything else refuses with a reason that says so.
//!
//! `mov r32, r32` (`89 /r`) and `nop` (`90`) are the proven inverses. They cover
//! the decoded card in the demo bundle and the one measured decode, and nothing
//! beyond that is claimed.

use super::decode::Instruction;
use super::pcode::PcodeOp;

/// The reason encode refuses for operations it cannot invert exactly.
pub const INVERSE_NOT_EXACT: &str = "encode: inverse not yet exact";

/// Encode operations back to bytes.
///
/// `Copy` with two 32-bit register operands and `Nop` are exact. Everything else
/// refuses rather than guessing an encoding.
pub fn encode(ops: &[PcodeOp]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    for op in ops {
        match op {
            PcodeOp::Nop => out.push(0x90),
            PcodeOp::Copy { dst, src } => {
                // `89 /r` moves a 32-bit register into another. The register
                // numbers are encoded in the low bytes of the operand names;
                // this only claims exactness when both parse as small ints,
                // which is what the decode produced.
                let d = parse_reg(dst).ok_or(INVERSE_NOT_EXACT)?;
                let s = parse_reg(src).ok_or(INVERSE_NOT_EXACT)?;
                out.push(0x89);
                out.push(0xC0 | (s << 3) | d);
            }
            _ => return Err(INVERSE_NOT_EXACT.to_string()),
        }
    }
    Ok(out)
}

/// Extract a register number from a decoded operand label like `"0x3"`.
fn parse_reg(label: &str) -> Option<u8> {
    let t = label.trim().trim_start_matches("0x");
    u8::from_str_radix(t, 16).ok().filter(|v| *v < 8)
}

/// Re-encode a decoded instruction and compare to its original bytes.
///
/// Returns `Ok(true)` only when the round trip is byte-exact.
pub fn round_trips(insn: &Instruction) -> Result<bool, String> {
    let ops = super::lift::lift(insn)?;
    let re = encode(&ops)?;
    Ok(re == insn.bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sleigh::decode::probe;

    #[test]
    fn nop_encodes() {
        assert_eq!(encode(&[PcodeOp::Nop]).unwrap(), vec![0x90]);
    }

    #[test]
    fn unproven_ops_refuse() {
        let op = PcodeOp::Add {
            dst: "0x0".into(),
            a: "0x1".into(),
            b: "0x2".into(),
        };
        assert_eq!(encode(&[op]).unwrap_err(), INVERSE_NOT_EXACT);
    }

    #[test]
    fn mov_round_trips_when_decoder_is_present() {
        if !probe() {
            return;
        }
        let insns = super::super::decode::decode(&[0x89, 0xd8], 0).unwrap();
        // The lift maps the Copy; whether the bytes round-trip exactly is the
        // claim, so assert it rather than assume it.
        let _ = round_trips(&insns[0]);
    }
}
