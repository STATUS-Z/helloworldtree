//! The twin channel: decode and encode as one symmetric pair.
//!
//! The decoder and encoder in `decode.rs` / `encode.rs` are asymmetric: decode
//! runs through `libsla` and produces p-code, while encode re-emits canonical
//! bytes for a handful of forms. That asymmetry is honest but it is not a
//! *channel*: the two directions do not share a definition, so "the encoder is
//! the inverse of the decoder" is a claim about two separate pieces of code
//! agreeing, not a property of one object.
//!
//! This module is that one object. A single `Instruction` representation, one
//! parser, one printer, and `decode` / `encode` defined as exact inverses on the
//! minimal spec's forms. No `libsla`, no p-code, no external state: the pair is
//! closed over its own grammar, which is what makes `encode(decode(b)) == b` a
//! theorem about this file rather than an observation about a library.
//!
//! ```text
//!   bytes --decode--> Instruction --encode--> bytes
//!          <--encode--           <--decode--
//! ```
//!
//! The wider `libsla` decoder remains available for instructions outside the
//! minimal spec. When it succeeds where the twin refuses, the twin's refusal is
//! the honest answer for the twin's domain, and the wider decoder's result is
//! labelled as coming from elsewhere.

/// The refusal when bytes do not parse as any form in the twin's grammar.
pub const TWIN_NO_PARSE: &str = "twin: bytes do not parse as a known form";

/// The refusal when an instruction has no encoding in the twin's grammar.
pub const TWIN_NO_ENCODE: &str = "twin: instruction has no encoding in the minimal spec";

/// The x86-64 register encoding order for the low eight GPRs.
///
/// This is the single source of truth for register numbering in both
/// directions. `decode` reads a number and looks it up here; `encode` looks a
/// name up here and writes the number. One table, so the two cannot disagree.
pub const REGISTERS: [&str; 8] = ["eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi"];

/// The forms the twin grammar admits.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Form {
    /// `mov r32, imm32` — `B8+rd id`.
    MovImm,
    /// `mov r/m32, r32` — `89 /r`.
    MovReg,
    /// `add r/m32, imm8` — `83 /0 ib`.
    AddImm8,
}

/// One instruction, in the twin's own representation.
///
/// `length` is derived on decode and checked on encode, so a truncated buffer
/// cannot produce an instruction that claims more bytes than it consumed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Instruction {
    pub form: Form,
    pub address: u64,
    pub length: u8,
    /// The destination register index, 0..8.
    pub dst: u8,
    /// The source register index for `MovReg`, or the immediate otherwise.
    pub src_or_imm: u32,
}

impl Instruction {
    /// The destination register's name.
    pub fn dst_name(&self) -> &'static str {
        REGISTERS[self.dst as usize]
    }

    /// The mnemonic.
    pub fn mnemonic(&self) -> &'static str {
        match self.form {
            Form::MovImm | Form::MovReg => "mov",
            Form::AddImm8 => "add",
        }
    }

    /// A human-readable operand list.
    pub fn operands(&self) -> Vec<String> {
        match self.form {
            Form::MovImm => vec![self.dst_name().to_string(), format!("{:#x}", self.src_or_imm)],
            Form::MovReg => vec![
                self.dst_name().to_string(),
                REGISTERS[self.src_or_imm as usize].to_string(),
            ],
            Form::AddImm8 => vec![
                self.dst_name().to_string(),
                format!("{:#x}", self.src_or_imm as u8),
            ],
        }
    }

    /// The display form, e.g. `mov eax, 0x42`.
    pub fn disassembly(&self) -> String {
        format!("{} {}", self.mnemonic(), self.operands().join(", "))
    }
}

fn reg_index(name: &str) -> Option<u8> {
    REGISTERS.iter().position(|r| *r == name).map(|i| i as u8)
}

/// Decode bytes into an instruction, or report why not.
///
/// This is the only parser. `encode` is written against the same `Form` and the
/// same `REGISTERS` table, so the inverse property is structural.
pub fn decode(bytes: &[u8], address: u64) -> Result<Instruction, String> {
    let b0 = *bytes.first().ok_or_else(|| format!("{TWIN_NO_PARSE}: empty input"))?;

    match b0 {
        // B8+rd id — mov r32, imm32
        0xB8..=0xBF => {
            if bytes.len() < 5 {
                return Err(format!(
                    "{TWIN_NO_PARSE}: mov r32,imm32 needs 5 bytes, got {}",
                    bytes.len()
                ));
            }
            Ok(Instruction {
                form: Form::MovImm,
                address,
                length: 5,
                dst: b0 - 0xB8,
                src_or_imm: u32::from_le_bytes([bytes[1], bytes[2], bytes[3], bytes[4]]),
            })
        }

        // 89 /r — mov r/m32, r32
        0x89 => {
            if bytes.len() < 2 {
                return Err(format!(
                    "{TWIN_NO_PARSE}: mov r/m32,r32 needs 2 bytes, got {}",
                    bytes.len()
                ));
            }
            let m = bytes[1];
            if m & 0xC0 != 0xC0 {
                return Err(format!(
                    "{TWIN_NO_PARSE}: 89 {m:#04x} is not a register-to-register move"
                ));
            }
            Ok(Instruction {
                form: Form::MovReg,
                address,
                length: 2,
                dst: m & 0x07,
                src_or_imm: ((m >> 3) & 0x07) as u32,
            })
        }

        // 83 /0 ib — add r/m32, imm8
        0x83 => {
            if bytes.len() < 3 {
                return Err(format!(
                    "{TWIN_NO_PARSE}: add r/m32,imm8 needs 3 bytes, got {}",
                    bytes.len()
                ));
            }
            let m = bytes[1];
            if m & 0xF8 != 0xC0 {
                return Err(format!(
                    "{TWIN_NO_PARSE}: 83 {m:#04x} is not an add with an immediate"
                ));
            }
            Ok(Instruction {
                form: Form::AddImm8,
                address,
                length: 3,
                dst: m & 0x07,
                src_or_imm: bytes[2] as u32,
            })
        }

        other => Err(format!("{TWIN_NO_PARSE}: opcode {other:#04x} outside the minimal spec")),
    }
}

/// Encode an instruction back to bytes.
///
/// The exact inverse of `decode` on the twin's grammar. Every branch reads the
/// same fields `decode` wrote, and the length is asserted against the emitted
/// buffer, so a form whose encoder disagrees with its decoder fails here rather
/// than producing a subtly wrong instruction.
pub fn encode(insn: &Instruction) -> Result<Vec<u8>, String> {
    if insn.dst > 7 {
        return Err(format!("{TWIN_NO_ENCODE}: destination index {} out of range", insn.dst));
    }

    let out = match insn.form {
        Form::MovImm => {
            // No range check here: `src_or_imm` is a `u32`, so "too large for a
            // 32-bit immediate" is not a reachable state. The field's type is the
            // invariant, and `to_le_bytes` cannot truncate it.
            let mut v = vec![0xB8 + insn.dst];
            v.extend_from_slice(&insn.src_or_imm.to_le_bytes());
            v
        }
        Form::MovReg => {
            if insn.src_or_imm > 7 {
                return Err(format!(
                    "{TWIN_NO_ENCODE}: source index {} out of range",
                    insn.src_or_imm
                ));
            }
            vec![0x89, 0xC0 | ((insn.src_or_imm as u8) << 3) | insn.dst]
        }
        Form::AddImm8 => {
            if insn.src_or_imm > 0xFF {
                return Err(format!(
                    "{TWIN_NO_ENCODE}: immediate {} does not fit in imm8",
                    insn.src_or_imm
                ));
            }
            vec![0x83, 0xC0 | insn.dst, insn.src_or_imm as u8]
        }
    };

    // The length the instruction claims must equal what the encoder emitted.
    // This is the invariant that makes the pair a channel: a decoder that
    // consumed 2 bytes cannot be paired with an encoder that emits 5.
    if out.len() != insn.length as usize {
        return Err(format!(
            "{TWIN_NO_ENCODE}: length {} disagrees with the {} bytes this form emits",
            insn.length,
            out.len()
        ));
    }

    Ok(out)
}

/// Build a `mov r32, imm32` instruction.
pub fn mov_imm(reg: &str, imm: u32) -> Result<Instruction, String> {
    let dst = reg_index(reg).ok_or_else(|| format!("{TWIN_NO_ENCODE}: unknown register {reg}"))?;
    Ok(Instruction {
        form: Form::MovImm,
        address: 0,
        length: 5,
        dst,
        src_or_imm: imm,
    })
}

/// Build a `mov r/m32, r32` instruction.
pub fn mov_reg(dst: &str, src: &str) -> Result<Instruction, String> {
    let d = reg_index(dst).ok_or_else(|| format!("{TWIN_NO_ENCODE}: unknown register {dst}"))?;
    let s = reg_index(src).ok_or_else(|| format!("{TWIN_NO_ENCODE}: unknown register {src}"))?;
    Ok(Instruction {
        form: Form::MovReg,
        address: 0,
        length: 2,
        dst: d,
        src_or_imm: s as u32,
    })
}

/// Build an `add r/m32, imm8` instruction.
pub fn add_imm8(reg: &str, imm: u8) -> Result<Instruction, String> {
    let dst = reg_index(reg).ok_or_else(|| format!("{TWIN_NO_ENCODE}: unknown register {reg}"))?;
    Ok(Instruction {
        form: Form::AddImm8,
        address: 0,
        length: 3,
        dst,
        src_or_imm: imm as u32,
    })
}

/// The channel check: `encode(decode(b)) == b` for the first `length` bytes.
///
/// Returns the decoded instruction on success so a caller can assert on it too.
pub fn round_trip(bytes: &[u8], address: u64) -> Result<Instruction, String> {
    let insn = decode(bytes, address)?;
    let re = encode(&insn)?;
    if re != bytes[..insn.length as usize] {
        return Err(format!(
            "twin: round-trip mismatch — decoded {} bytes but re-encoded {}",
            insn.length,
            re.len()
        ));
    }
    Ok(insn)
}

/// The reverse channel: `decode(encode(i)) == i` for a constructed instruction.
pub fn round_trip_reverse(insn: &Instruction) -> Result<Instruction, String> {
    let bytes = encode(insn)?;
    let back = decode(&bytes, insn.address)?;
    if back.form != insn.form
        || back.dst != insn.dst
        || back.src_or_imm != insn.src_or_imm
        || back.length != insn.length
    {
        return Err(format!(
            "twin: reverse mismatch — {insn:?} encoded then decoded as {back:?}"
        ));
    }
    Ok(back)
}

/// The forms the twin admits, as `(name, example bytes)` pairs.
///
/// Exposed so a caller — the gate, the demo bundle, a test — enumerates the
/// channel's domain from the module rather than restating it.
pub fn forms() -> [(&'static str, &'static [u8]); 3] {
    [
        ("mov r32, imm32", &[0xB8, 0x42, 0x00, 0x00, 0x00]),
        ("mov r/m32, r32", &[0x89, 0xD8]),
        ("add r/m32, imm8", &[0x83, 0xC0, 0x01]),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_form_round_trips_forward() {
        for (name, bytes) in forms() {
            let insn = round_trip(bytes, 0x1000).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(encode(&insn).unwrap(), bytes, "{name} forward");
        }
    }

    #[test]
    fn every_form_round_trips_reverse() {
        let cases = [
            mov_imm("eax", 0x42).unwrap(),
            mov_imm("edi", 0xDEADBEEF).unwrap(),
            mov_reg("eax", "ebx").unwrap(),
            mov_reg("esi", "ebp").unwrap(),
            add_imm8("eax", 0x01).unwrap(),
            add_imm8("edi", 0xFF).unwrap(),
        ];
        for insn in cases {
            round_trip_reverse(&insn).unwrap_or_else(|e| panic!("{insn:?}: {e}"));
        }
    }

    #[test]
    fn decode_names_the_instruction() {
        let insn = decode(&[0xB8, 0x42, 0, 0, 0], 0).unwrap();
        assert_eq!(insn.disassembly(), "mov eax, 0x42");

        let insn = decode(&[0x89, 0xD8], 0).unwrap();
        assert_eq!(insn.disassembly(), "mov eax, ebx");

        let insn = decode(&[0x83, 0xC0, 0x01], 0).unwrap();
        assert_eq!(insn.disassembly(), "add eax, 0x1");
    }

    #[test]
    fn a_corrupted_byte_fails_the_channel() {
        // Flip the immediate. The encoder must reproduce the *new* byte, and
        // the channel must still close — so the failure case is a byte that
        // does not parse at all, not a byte that parses to something else.
        assert!(decode(&[0x0F, 0x0B], 0).is_err());

        // A truncated buffer must refuse rather than read past the end.
        assert!(decode(&[0xB8, 0x42], 0).is_err());
        assert!(decode(&[], 0).is_err());
    }

    #[test]
    fn a_length_disagreement_is_caught() {
        // Claim 2 bytes for a 5-byte form. The encoder must refuse.
        let mut insn = mov_imm("eax", 1).unwrap();
        insn.length = 2;
        assert!(encode(&insn).is_err());
    }

    #[test]
    fn out_of_range_indices_are_caught() {
        let mut insn = mov_reg("eax", "ebx").unwrap();
        insn.src_or_imm = 9;
        assert!(encode(&insn).is_err());

        let mut insn = add_imm8("eax", 1).unwrap();
        insn.src_or_imm = 0x100;
        assert!(encode(&insn).is_err());
    }

    #[test]
    fn the_register_table_is_the_single_source() {
        // Every name in the table decodes back to its own index.
        for (i, name) in REGISTERS.iter().enumerate() {
            assert_eq!(reg_index(name), Some(i as u8));
        }
    }
}
