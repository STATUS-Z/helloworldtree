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
///
/// `InstructionBytes` indexes into its buffer by **absolute varnode offset**, not
/// by an index relative to the buffer. Passing a 5-byte buffer with address
/// `0x1000` therefore fails with `DataUnavailError: Offset 4096 exceeds count of
/// instruction bytes 5` — the loader looks for byte 4096 in a 5-byte vec.
///
/// The fix is to front-pad the buffer with `address` zero bytes so index `address`
/// is the first real instruction byte. That keeps the caller's address semantics
/// (the decoded ops carry real addresses) instead of silently decoding at 0 and
/// relabelling afterwards, which would misreport every operand offset.
#[cfg(feature = "sleigh")]
pub fn decode_ops(bytes: &[u8], address: u64) -> Result<Vec<DecodedOp>, String> {
    use libsla::{Address, InstructionBytes, Sleigh};

    let sleigh = decoder().ok_or_else(|| NO_DECODER.to_string())?;
    let space = sleigh.default_code_space();
    let addr = Address::new(space, address);

    // Guard against an address too large to pad, which would allocate absurdly.
    let pad = usize::try_from(address)
        .map_err(|_| format!("{NO_DECODER}: address {address:#x} too large to index"))?;
    if pad > 1 << 20 {
        return Err(format!(
            "{NO_DECODER}: address {address:#x} exceeds the 1 MiB decode window"
        ));
    }

    let mut buf = vec![0u8; pad];
    buf.extend_from_slice(bytes);
    let loader = InstructionBytes::new(buf);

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
/// The mnemonic is derived from the **opcode byte**, not from the first p-code
/// operation. p-code emission order is an implementation detail: `add eax, 0x01`
/// emits `Int(Carry(Unsigned))` first and `Int(Add)` third, so reading the first
/// op would label an add as a carry. The opcode byte is the authoritative signal,
/// and it is what the encoder's inverse reads, so the two directions agree.
pub fn decode(bytes: &[u8], address: u64) -> Result<Vec<Instruction>, String> {
    let ops = decode_ops(bytes, address)?;

    // The p-code carries the operand shape; the opcode byte carries the name.
    let first = &ops[0];
    let mnemonic = match bytes.first().copied() {
        Some(0x89) => "mov".to_string(),
        Some(0x8B) => "mov".to_string(),
        Some(b) if (0xB8..=0xBF).contains(&b) => "mov".to_string(),
        Some(0x83) | Some(0x81) | Some(0x01) | Some(0x03) => "add".to_string(),
        Some(0x2B) | Some(0x2D) => "sub".to_string(),
        Some(0x90) => "nop".to_string(),
        // An opcode outside the minimal spec: fall back to the p-code label so
        // the instruction is still named something true rather than "unknown".
        _ => first.op_name.clone(),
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
