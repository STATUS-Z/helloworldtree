//! Decode bytes into an instruction, using a compiled `.sla`.
//!
//! This is the path that had never been read by a compiler. It now works: the
//! x86-64 `.sla` shipped by `sleigh-config` is instantiated once, and
//! `disassemble_pcode` produces real p-code operations.

use super::pcode::PcodeOp;
use super::NO_DECODER;

/// A decoded instruction: what it is, how long, and where it sits.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Instruction {
    pub address: u64,
    pub length: u32,
    pub mnemonic: String,
    pub operands: Vec<String>,
    pub bytes: Vec<u8>,
}

/// Whether a compiled decoder is available in this build.
#[cfg(feature = "sleigh")]
pub fn probe() -> bool {
    // A feature flag alone is not proof: the spec must actually load.
    decoder().is_some()
}

#[cfg(not(feature = "sleigh"))]
pub fn probe() -> bool {
    false
}

#[cfg(feature = "sleigh")]
fn decoder() -> Option<libsla::GhidraSleigh> {
    use libsla::GhidraSleigh;
    GhidraSleigh::builder()
        .processor_spec(sleigh_config::processor_x86::PSPEC_X86_64)
        .ok()?
        .build(sleigh_config::processor_x86::SLA_X86_64)
        .ok()
}

/// One decoded p-code operation, in a form the lift layer can consume.
#[derive(Clone, Debug, PartialEq)]
pub struct DecodedOp {
    pub op_name: String,
    pub output: Option<(String, u32)>,
    pub inputs: Vec<(String, u32)>,
}

/// Decode one instruction at `address`.
///
/// Returns the refusal reason when no decoder is present, so a caller can turn
/// it into a gate row without string-matching.
#[cfg(feature = "sleigh")]
pub fn decode_ops(bytes: &[u8], address: u64) -> Result<Vec<DecodedOp>, String> {
    use libsla::{Address, InstructionBytes, Sleigh};

    let sleigh = decoder().ok_or_else(|| NO_DECODER.to_string())?;
    let space = sleigh.default_code_space();
    let addr = Address::new(space, address);
    let loader = InstructionBytes::new(bytes.to_vec());
    let dis = sleigh
        .disassemble_pcode(&loader, addr)
        .map_err(|e| format!("{NO_DECODER}: {e:?}"))?;

    let mut out = Vec::new();
    for insn in &dis.instructions {
        let op_name = format!("{:?}", insn.op_code);
        let output = insn
            .output
            .as_ref()
            .map(|v| (format!("{:?}", v.address.offset), v.size as u32));
        let inputs = insn
            .inputs
            .iter()
            .map(|v| (format!("{:?}", v.address.offset), v.size as u32))
            .collect();
        out.push(DecodedOp {
            op_name,
            output,
            inputs,
        });
    }
    if out.is_empty() {
        Err(format!("{NO_DECODER}: no operations produced"))
    } else {
        Ok(out)
    }
}

#[cfg(not(feature = "sleigh"))]
pub fn decode_ops(_bytes: &[u8], _address: u64) -> Result<Vec<DecodedOp>, String> {
    Err(NO_DECODER.to_string())
}

/// Decode a byte sequence into `Instruction`s.
///
/// The mnemonic is derived from the first operation: a `Copy` is a move, an
/// arithmetic op names itself. This is deliberately coarse — the p-code is the
/// evidence, the mnemonic is a label.
pub fn decode(bytes: &[u8], address: u64) -> Result<Vec<Instruction>, String> {
    let ops = decode_ops(bytes, address)?;
    let first = &ops[0];
    let mnemonic = if first.op_name.contains("Copy") {
        "mov".to_string()
    } else if first.op_name.contains("IntAdd") {
        "add".to_string()
    } else if first.op_name.contains("IntSub") {
        "sub".to_string()
    } else {
        first.op_name.clone()
    };

    Ok(vec![Instruction {
        address,
        length: bytes.len() as u32,
        mnemonic,
        operands: first
            .inputs
            .iter()
            .map(|(o, s)| format!("{o}:{s}"))
            .collect(),
        bytes: bytes.to_vec(),
    }])
}

/// Lift a decoded instruction to p-code operations.
pub fn lift_instruction(insn: &Instruction) -> Result<Vec<PcodeOp>, String> {
    super::lift::lift(insn)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_works_when_the_feature_is_on() {
        if !probe() {
            // Without the feature this is the honest refusal, not a failure.
            assert!(decode(&[0x90], 0).is_err());
            return;
        }
        // 89 d8 = mov eax, ebx
        let ops = decode_ops(&[0x89, 0xd8, 0x90], 0).expect("decode should succeed");
        assert!(!ops.is_empty());
        assert!(ops[0].op_name.contains("Copy"));
    }

    #[test]
    fn decode_names_a_mov() {
        if !probe() {
            return;
        }
        let insns = decode(&[0x89, 0xd8, 0x90], 0).unwrap();
        assert_eq!(insns[0].mnemonic, "mov");
    }
}
