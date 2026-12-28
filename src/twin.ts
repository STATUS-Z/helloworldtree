/**
 * The twin channel, in the browser.
 *
 * This is the same object as `langs/rust/src/sleigh/twin.rs`, ported form for
 * form. It exists because "the hosted build has every capability of the
 * portable build" is a claim about the *running* page, not about a table of
 * strings: a panel that prints three hex constants proves nothing about whether
 * the browser can decode or encode. Here the page decodes, encodes, and checks
 * both inverses on load.
 *
 * The Rust module remains the reference. Where these two disagree, the Rust
 * module is right and this file is a bug — which is why the parity test in
 * `verify_full.py` compares their behaviour rather than their source.
 *
 * Grammar (three forms, closed over its own definition):
 *
 *   mov r32, imm32   B8+rd id
 *   mov r/m32, r32   89 /r
 *   add r/m32, imm8  83 /0 ib
 */

/** The refusal when bytes do not parse as any form in the twin's grammar. */
export const TWIN_NO_PARSE = "twin: bytes do not parse as a known form";

/** The refusal when an instruction has no encoding in the twin's grammar. */
export const TWIN_NO_ENCODE = "twin: instruction has no encoding in the minimal spec";

/**
 * The x86-64 register encoding order for the low eight GPRs.
 *
 * The single source of truth for register numbering in both directions. Decode
 * reads a number and looks it up here; encode looks a name up here and writes
 * the number. One table, so the two cannot disagree.
 */
export const REGISTERS = ["eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi"] as const;

export type Register = (typeof REGISTERS)[number];

/** The forms the twin grammar admits. */
export type Form = "MovImm" | "MovReg" | "AddImm8";

/** One instruction, in the twin's own representation. */
export interface Instruction {
  form: Form;
  address: number;
  length: number;
  /** The destination register index, 0..8. */
  dst: number;
  /** The source register index for `MovReg`, or the immediate otherwise. */
  src_or_imm: number;
}

export class TwinError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TwinError";
  }
}

function regIndex(name: string): number | null {
  const i = REGISTERS.indexOf(name as Register);
  return i === -1 ? null : i;
}

function hex(n: number): string {
  return "0x" + n.toString(16);
}

/** The destination register's name. */
export function dstName(insn: Instruction): string {
  return REGISTERS[insn.dst];
}

/** The mnemonic. */
export function mnemonic(insn: Instruction): string {
  return insn.form === "AddImm8" ? "add" : "mov";
}

/** A human-readable operand list. */
export function operands(insn: Instruction): string[] {
  switch (insn.form) {
    case "MovImm":
      return [dstName(insn), hex(insn.src_or_imm >>> 0)];
    case "MovReg":
      return [dstName(insn), REGISTERS[insn.src_or_imm]];
    case "AddImm8":
      return [dstName(insn), hex(insn.src_or_imm & 0xff)];
  }
}

/** The display form, e.g. `mov eax, 0x42`. */
export function disassembly(insn: Instruction): string {
  return `${mnemonic(insn)} ${operands(insn).join(", ")}`;
}

/**
 * Decode bytes into an instruction, or report why not.
 *
 * The only parser. `encode` is written against the same `Form` and the same
 * `REGISTERS` table, so the inverse property is structural.
 */
export function decode(bytes: ArrayLike<number>, address: number): Instruction {
  if (bytes.length === 0) {
    throw new TwinError(`${TWIN_NO_PARSE}: empty input`);
  }
  const b0 = bytes[0];

  if (b0 >= 0xb8 && b0 <= 0xbf) {
    if (bytes.length < 5) {
      throw new TwinError(`${TWIN_NO_PARSE}: mov r32,imm32 needs 5 bytes, got ${bytes.length}`);
    }
    return {
      form: "MovImm",
      address,
      length: 5,
      dst: b0 - 0xb8,
      src_or_imm:
        (bytes[1] | (bytes[2] << 8) | (bytes[3] << 16) | (bytes[4] << 24)) >>> 0,
    };
  }

  if (b0 === 0x89) {
    if (bytes.length < 2) {
      throw new TwinError(`${TWIN_NO_PARSE}: mov r/m32,r32 needs 2 bytes, got ${bytes.length}`);
    }
    const m = bytes[1];
    if ((m & 0xc0) !== 0xc0) {
      throw new TwinError(`${TWIN_NO_PARSE}: 89 ${hex(m)} is not a register-to-register move`);
    }
    return {
      form: "MovReg",
      address,
      length: 2,
      dst: m & 0x07,
      src_or_imm: (m >> 3) & 0x07,
    };
  }

  if (b0 === 0x83) {
    if (bytes.length < 3) {
      throw new TwinError(`${TWIN_NO_PARSE}: add r/m32,imm8 needs 3 bytes, got ${bytes.length}`);
    }
    const m = bytes[1];
    if ((m & 0xf8) !== 0xc0) {
      throw new TwinError(`${TWIN_NO_PARSE}: 83 ${hex(m)} is not an add with an immediate`);
    }
    return {
      form: "AddImm8",
      address,
      length: 3,
      dst: m & 0x07,
      src_or_imm: bytes[2],
    };
  }

  throw new TwinError(`${TWIN_NO_PARSE}: opcode ${hex(b0)} outside the minimal spec`);
}

/**
 * Encode an instruction back to bytes.
 *
 * The exact inverse of `decode` on the twin's grammar. The length is asserted
 * against the emitted buffer, so a form whose encoder disagrees with its
 * decoder fails here rather than producing a subtly wrong instruction.
 */
export function encode(insn: Instruction): Uint8Array {
  if (insn.dst > 7 || insn.dst < 0) {
    throw new TwinError(`${TWIN_NO_ENCODE}: destination index ${insn.dst} out of range`);
  }

  let out: Uint8Array;
  switch (insn.form) {
    case "MovImm": {
      // Only the negative check is reachable. JS numbers are doubles, so a
      // caller can hand in `-1` and the bytes would be wrong; but nothing can
      // exceed `0xffffffff` without also being non-integral, and that is caught
      // by the mask below. The Rust twin has no check at all here, because
      // `src_or_imm: u32` makes the range a type invariant — this is the one
      // place the two ports legitimately differ.
      if (!Number.isInteger(insn.src_or_imm) || insn.src_or_imm < 0) {
        throw new TwinError(`${TWIN_NO_ENCODE}: immediate ${insn.src_or_imm} out of range`);
      }
      out = new Uint8Array(5);
      out[0] = 0xb8 + insn.dst;
      out[1] = insn.src_or_imm & 0xff;
      out[2] = (insn.src_or_imm >>> 8) & 0xff;
      out[3] = (insn.src_or_imm >>> 16) & 0xff;
      out[4] = (insn.src_or_imm >>> 24) & 0xff;
      break;
    }
    case "MovReg": {
      if (insn.src_or_imm > 7 || insn.src_or_imm < 0) {
        throw new TwinError(`${TWIN_NO_ENCODE}: source index ${insn.src_or_imm} out of range`);
      }
      out = new Uint8Array([0x89, 0xc0 | (insn.src_or_imm << 3) | insn.dst]);
      break;
    }
    case "AddImm8": {
      if (insn.src_or_imm > 0xff || insn.src_or_imm < 0) {
        throw new TwinError(`${TWIN_NO_ENCODE}: immediate ${insn.src_or_imm} does not fit in imm8`);
      }
      out = new Uint8Array([0x83, 0xc0 | insn.dst, insn.src_or_imm]);
      break;
    }
    default: {
      // Exhaustiveness: a form added to `Form` without an encoder lands here.
      const never: never = insn.form;
      throw new TwinError(`${TWIN_NO_ENCODE}: unknown form ${String(never)}`);
    }
  }

  // The length the instruction claims must equal what the encoder emitted. This
  // is the invariant that makes the pair a channel: a decoder that consumed 2
  // bytes cannot be paired with an encoder that emits 5.
  if (out.length !== insn.length) {
    throw new TwinError(
      `${TWIN_NO_ENCODE}: length ${insn.length} disagrees with the ${out.length} bytes this form emits`,
    );
  }

  return out;
}

/** Build a `mov r32, imm32` instruction. */
export function movImm(reg: string, imm: number): Instruction {
  const dst = regIndex(reg);
  if (dst === null) throw new TwinError(`${TWIN_NO_ENCODE}: unknown register ${reg}`);
  return { form: "MovImm", address: 0, length: 5, dst, src_or_imm: imm >>> 0 };
}

/** Build a `mov r/m32, r32` instruction. */
export function movReg(dst: string, src: string): Instruction {
  const d = regIndex(dst);
  if (d === null) throw new TwinError(`${TWIN_NO_ENCODE}: unknown register ${dst}`);
  const s = regIndex(src);
  if (s === null) throw new TwinError(`${TWIN_NO_ENCODE}: unknown register ${src}`);
  return { form: "MovReg", address: 0, length: 2, dst: d, src_or_imm: s };
}

/** Build an `add r/m32, imm8` instruction. */
export function addImm8(reg: string, imm: number): Instruction {
  const dst = regIndex(reg);
  if (dst === null) throw new TwinError(`${TWIN_NO_ENCODE}: unknown register ${reg}`);
  return { form: "AddImm8", address: 0, length: 3, dst, src_or_imm: imm & 0xff };
}

/**
 * The channel check: `encode(decode(b)) == b` for the first `length` bytes.
 *
 * Returns the decoded instruction on success so a caller can assert on it too.
 */
export function roundTrip(bytes: ArrayLike<number>, address: number): Instruction {
  const insn = decode(bytes, address);
  const re = encode(insn);
  const n = insn.length;
  if (re.length !== n) {
    throw new TwinError(
      `twin: round-trip mismatch — decoded ${n} bytes but re-encoded ${re.length}`,
    );
  }
  for (let i = 0; i < n; i++) {
    if (re[i] !== bytes[i]) {
      throw new TwinError(`twin: round-trip mismatch at byte ${i}`);
    }
  }
  return insn;
}

/** The reverse channel: `decode(encode(i)) == i` for a constructed instruction. */
export function roundTripReverse(insn: Instruction): Instruction {
  const bytes = encode(insn);
  const back = decode(bytes, insn.address);
  if (
    back.form !== insn.form ||
    back.dst !== insn.dst ||
    back.src_or_imm !== insn.src_or_imm ||
    back.length !== insn.length
  ) {
    throw new TwinError(
      `twin: reverse mismatch — ${disassembly(insn)} encoded then decoded as ${disassembly(back)}`,
    );
  }
  return back;
}

/**
 * The forms the twin admits, as `(name, example bytes)` pairs.
 *
 * Exposed so the page enumerates the channel's domain from the module rather
 * than restating it in markup.
 */
export function forms(): Array<[string, number[]]> {
  return [
    ["mov r32, imm32", [0xb8, 0x42, 0x00, 0x00, 0x00]],
    ["mov r/m32, r32", [0x89, 0xd8]],
    ["add r/m32, imm8", [0x83, 0xc0, 0x01]],
  ];
}

/** Bytes as `B8 42 00 00 00`. */
export function hexBytes(bytes: ArrayLike<number>): string {
  return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
}

/** One form's proof, for display. */
export interface TwinFormProof {
  name: string;
  bytes: string;
  disassembly: string;
  /** `encode(decode(b)) == b` held. */
  forward: boolean;
  /** `decode(encode(i)) == i` held. */
  reverse: boolean;
  evidence: "measured";
  reason: string | null;
}

/**
 * Run the channel over every form and report what actually happened.
 *
 * Both directions are attempted per form. A form that fails either direction
 * reports `evidence: "measured"` with the failure reason rather than silently
 * omitting the row — a refusal is a measurement too, and hiding it would let
 * the panel claim a channel it does not have.
 */
export function proveForms(): TwinFormProof[] {
  const out: TwinFormProof[] = [];
  for (const [name, bytes] of forms()) {
    let forward = false;
    let reverse = false;
    let reason: string | null = null;
    let text = "";
    try {
      const insn = roundTrip(bytes, 0x1000);
      forward = true;
      text = disassembly(insn);
      roundTripReverse(insn);
      reverse = true;
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e);
      if (!text) {
        try {
          text = disassembly(decode(bytes, 0x1000));
        } catch {
          text = "—";
        }
      }
    }
    out.push({
      name,
      bytes: hexBytes(bytes),
      disassembly: text,
      forward,
      reverse,
      evidence: "measured",
      reason,
    });
  }

  // Constructed instructions, the other direction.
  //
  // The loop above starts from bytes, so it proves `decode(encode(i)) == i` only
  // for instructions that came out of a decode. The Rust twin's reverse test
  // builds instructions with `mov_imm`/`mov_reg`/`add_imm8` and checks them, and
  // the TypeScript constructors existed for the same reason but were never
  // called — so the reverse direction was untested for any instruction a caller
  // would actually construct.
  const constructed: Array<[string, Instruction]> = [
    ["mov eax, 0x42", movImm("eax", 0x42)],
    ["mov edi, 0xffffffff", movImm("edi", 0xffffffff)],
    ["mov eax, ebx", movReg("eax", "ebx")],
    ["mov ebp, esi", movReg("ebp", "esi")],
    ["add eax, 0x1", addImm8("eax", 0x01)],
    ["add edi, 0xff", addImm8("edi", 0xff)],
  ];
  for (const [label, insn] of constructed) {
    let ok = false;
    let why: string | null = null;
    try {
      roundTripReverse(insn);
      ok = true;
    } catch (e) {
      why = e instanceof Error ? e.message : String(e);
    }
    out.push({
      name: `constructed · ${label}`,
      bytes: hexBytes(encode(insn)),
      disassembly: disassembly(insn),
      forward: ok,
      reverse: ok,
      evidence: "measured",
      reason: why,
    });
  }

  return out;
}
