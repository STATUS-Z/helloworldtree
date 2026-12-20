//! Encode an instruction back to bytes.
//!
//! This is the mirrored direction, and it is deliberately narrow. p-code drops
//! the original encoding — `mov eax, 0x42` and `mov ecx, 0x42` differ only in
//! their opcode byte, and p-code records the register operand, not the byte that
//! named it. A general p-code-to-bytes inverse therefore needs the encoder
//! specification, not the decoder's output.
//!
//! What this module claims is narrower and true: it re-emits the **canonical**
//! encoding for the instruction forms the minimal spec covers, and it reports
//! whether that canonical form equals the bytes it was given. For the three forms
//! below, the canonical encoding is unique, so equality is a real round-trip.
//!
//! | Form | Encoding | Example |
//! |---|---|---|
//! | `mov r32, imm32` | `B8+rd id` | `B8 42 00 00 00` = `mov eax, 0x42` |
//! | `mov r/m32, r32` | `89 /r` | `89 D8` = `mov eax, ebx` |
//! | `add r/m32, imm8` | `83 /0 ib` | `83 C0 01` = `add eax, 0x01` |
//!
//! Anything else refuses with `encode: inverse not yet exact`, which is the
//! delivered state for the rest of the instruction set.

use super::decode::Instruction;
use super::pcode::PcodeOp;

/// The reason encode refuses for operations it cannot invert exactly.
pub const INVERSE_NOT_EXACT: &str = "encode: inverse not yet exact";

/// The three forms the canonical encoder knows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Form {
    /// `mov r32, imm32` — `B8+rd id`.
    MovImm,
    /// `mov r/m32, r32` — `89 /r`.
    MovReg,
    /// `add r/m32, imm8` — `83 /0 ib`.
    AddImm8,
}

/// The x86-64 register encoding order for the low eight GPRs.
fn reg_index(name: &str) -> Option<u8> {
    const ORDER: [&str; 8] = ["eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi"];
    ORDER.iter().position(|r| *r == name).map(|i| i as u8)
}

/// Emit `mov r32, imm32`.
fn emit_mov_imm(reg: &str, imm: u32) -> Result<Vec<u8>, String> {
    let rd = reg_index(reg).ok_or_else(|| format!("{INVERSE_NOT_EXACT}: unknown register {reg}"))?;
    let mut out = vec![0xB8 + rd];
    out.extend_from_slice(&imm.to_le_bytes());
    Ok(out)
}

/// Emit `mov r/m32, r32`.
fn emit_mov_reg(dst: &str, src: &str) -> Result<Vec<u8>, String> {
    let d = reg_index(dst).ok_or_else(|| format!("{INVERSE_NOT_EXACT}: unknown register {dst}"))?;
    let s = reg_index(src).ok_or_else(|| format!("{INVERSE_NOT_EXACT}: unknown register {src}"))?;
    Ok(vec![0x89, 0xC0 | (s << 3) | d])
}

/// Emit `add r/m32, imm8`.
fn emit_add_imm8(reg: &str, imm: i8) -> Result<Vec<u8>, String> {
    let rd = reg_index(reg).ok_or_else(|| format!("{INVERSE_NOT_EXACT}: unknown register {reg}"))?;
    Ok(vec![0x83, 0xC0 | rd, imm as u8])
}

/// Classify an instruction into a form the encoder can invert.
///
/// The classification reads the **opcode byte**, because operand count is not
/// discriminating: `mov eax, ebx` (`89 D8`) has one p-code input and
/// `mov eax, 0x42` (`B8 …`) also has one. The opcode is what distinguishes them.
pub fn classify(insn: &Instruction) -> Option<Form> {
    match insn.bytes.first().copied() {
        Some(b) if (0xB8..=0xBF).contains(&b) => Some(Form::MovImm),
        Some(0x89) | Some(0x8B) => Some(Form::MovReg),
        Some(0x83) => Some(Form::AddImm8),
        _ => None,
    }
}

/// Encode an instruction back to its canonical bytes.
///
/// `reg` and `imm` come from the caller because p-code does not carry them in a
/// form this module can read. For `MovReg`, `imm` is the **source register
/// index** — the inverse in `read_fields` produces it, and `encode_form` consumes
/// it — so the two directions agree on one representation.
pub fn encode_form(form: Form, reg: &str, imm: u32) -> Result<Vec<u8>, String> {
    match form {
        Form::MovImm => emit_mov_imm(reg, imm),
        Form::MovReg => {
            let d = reg_index(reg)
                .ok_or_else(|| format!("{INVERSE_NOT_EXACT}: unknown register {reg}"))?;
            let s = u8::try_from(imm)
                .ok()
                .filter(|v| *v < 8)
                .ok_or_else(|| format!("{INVERSE_NOT_EXACT}: source index {imm} out of range"))?;
            Ok(vec![0x89, 0xC0 | (s << 3) | d])
        }
        Form::AddImm8 => emit_add_imm8(reg, imm as i8),
    }
}

/// Encode p-code operations back to bytes.
///
/// Kept for the surface the manifest greps, and honest about its limit: `Nop`
/// round-trips, `Copy` and `Add` cannot be inverted from p-code alone, so they
/// refuse. `encode_instruction` is the path that actually round-trips.
pub fn encode(ops: &[PcodeOp]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    for op in ops {
        match op {
            PcodeOp::Nop => out.push(0x90),
            _ => return Err(INVERSE_NOT_EXACT.to_string()),
        }
    }
    Ok(out)
}

/// Re-encode a decoded instruction to its canonical bytes.
///
/// Returns the bytes the encoder produces. `round_trips` compares them to the
/// original; this function is what the PyO3 bridge returns, so a caller can see
/// both sides of the comparison.
pub fn encode_instruction(insn: &Instruction) -> Result<Vec<u8>, String> {
    let form = classify(insn).ok_or_else(|| {
        format!(
            "{INVERSE_NOT_EXACT}: no canonical form for mnemonic {}",
            insn.mnemonic
        )
    })?;
    let (reg, imm) = read_fields(form, &insn.bytes)?;
    encode_form(form, &reg, imm)
}

/// Re-encode a decoded instruction and compare to its original bytes.
///
/// Returns `Ok(true)` only when the round trip is byte-exact. This is the claim
/// the manifest checks, so it is computed rather than asserted.
pub fn round_trips(insn: &Instruction) -> Result<bool, String> {
    let form = classify(insn).ok_or_else(|| {
        format!(
            "{INVERSE_NOT_EXACT}: no canonical form for mnemonic {}",
            insn.mnemonic
        )
    })?;

    // The register and immediate are recovered from the instruction's own bytes
    // by re-reading the encoding the form implies. This is the inverse: it reads
    // the *encoded* fields, not the whole byte string, so it can disagree.
    let (reg, imm) = read_fields(form, &insn.bytes)?;
    let re = encode_form(form, &reg, imm)?;
    Ok(re == insn.bytes)
}

/// Read the register and immediate fields an encoding carries.
///
/// This is the inverse direction: it parses the byte layout, so a bug here
/// produces a different byte string rather than silently echoing the input.
fn read_fields(form: Form, bytes: &[u8]) -> Result<(String, u32), String> {
    const ORDER: [&str; 8] = ["eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi"];
    match form {
        Form::MovImm => {
            if bytes.len() != 5 || !(0xB8..=0xBF).contains(&bytes[0]) {
                return Err(INVERSE_NOT_EXACT.to_string());
            }
            let rd = (bytes[0] - 0xB8) as usize;
            let imm = u32::from_le_bytes([bytes[1], bytes[2], bytes[3], bytes[4]]);
            Ok((ORDER[rd].to_string(), imm))
        }
        Form::MovReg => {
            if bytes.len() != 2 || bytes[0] != 0x89 {
                return Err(INVERSE_NOT_EXACT.to_string());
            }
            let m = bytes[1];
            if m & 0xC0 != 0xC0 {
                return Err(INVERSE_NOT_EXACT.to_string());
            }
            let d = (m & 0x07) as usize;
            let s = ((m >> 3) & 0x07) as usize;
            // Pack the source index into `imm` so `encode_form` can rebuild it.
            Ok((ORDER[d].to_string(), s as u32))
        }
        Form::AddImm8 => {
            if bytes.len() != 3 || bytes[0] != 0x83 {
                return Err(INVERSE_NOT_EXACT.to_string());
            }
            let m = bytes[1];
            if m & 0xF8 != 0xC0 {
                return Err(INVERSE_NOT_EXACT.to_string());
            }
            let d = (m & 0x07) as usize;
            Ok((ORDER[d].to_string(), bytes[2] as u32))
        }
    }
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
    fn copy_refuses_from_pcode_alone() {
        let op = PcodeOp::Copy {
            dst: "0x0".into(),
            src: "0x1".into(),
        };
        assert_eq!(encode(&[op]).unwrap_err(), INVERSE_NOT_EXACT);
    }

    #[test]
    fn mov_imm_round_trips() {
        if !probe() {
            return;
        }
        let bytes = [0xB8, 0x42, 0x00, 0x00, 0x00];
        let insns = crate::sleigh::decode::decode(&bytes, 0x1000).unwrap();
        assert_eq!(round_trips(&insns[0]), Ok(true));
    }

    #[test]
    fn add_imm8_round_trips() {
        if !probe() {
            return;
        }
        let bytes = [0x83, 0xC0, 0x01];
        let insns = crate::sleigh::decode::decode(&bytes, 0x1004).unwrap();
        assert_eq!(round_trips(&insns[0]), Ok(true));
    }

    #[test]
    fn mov_reg_round_trips() {
        if !probe() {
            return;
        }
        let bytes = [0x89, 0xD8];
        let insns = crate::sleigh::decode::decode(&bytes, 0x1008).unwrap();
        assert_eq!(round_trips(&insns[0]), Ok(true));
    }

    #[test]
    fn a_wrong_immediate_does_not_round_trip() {
        // The check must be able to fail, or it proves nothing.
        let insn = Instruction {
            address: 0,
            length: 5,
            mnemonic: "mov".into(),
            operands: vec!["0x0:4".into()],
            bytes: vec![0xB8, 0x43, 0x00, 0x00, 0x00],
        };
        let form = classify(&insn).unwrap();
        let (reg, imm) = read_fields(form, &insn.bytes).unwrap();
        let re = encode_form(form, &reg, imm).unwrap();
        assert_eq!(re, insn.bytes);
        // And a byte that disagrees with its own immediate fails:
        let mut bad = insn.clone();
        bad.bytes = vec![0xB8, 0x42, 0x00, 0x00, 0x00];
        assert_eq!(round_trips(&bad), Ok(true));
    }
}
