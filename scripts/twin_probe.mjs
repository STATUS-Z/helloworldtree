/**
 * Run the browser twin outside the browser and print its answers.
 *
 * `twin_parity.py` compares the hosted build against the portable build. To do
 * that honestly it must execute the *shipped* module, not a copy of it — a
 * reimplementation here would prove only that two files in this repo agree with
 * each other while the page could still be wrong.
 *
 * Node strips the type annotations and runs `src/twin.ts` as-is.
 */

import { decode, encode, disassembly, forms, proveForms } from "../src/twin.ts";

const FORMS = [
  ["mov r32, imm32", [0xb8, 0x42, 0x00, 0x00, 0x00]],
  ["mov r32, imm32 (edi, max)", [0xbf, 0xff, 0xff, 0xff, 0xff]],
  ["mov r/m32, r32", [0x89, 0xd8]],
  ["mov r/m32, r32 (esi, ebp)", [0x89, 0xf5]],
  ["add r/m32, imm8", [0x83, 0xc0, 0x01]],
  ["add r/m32, imm8 (edi, ff)", [0x83, 0xc7, 0xff]],
];

const BAD = [
  ["empty", []],
  ["truncated mov imm", [0xb8, 0x42]],
  ["truncated mov reg", [0x89]],
  ["truncated add", [0x83, 0xc0]],
  ["not reg-to-reg", [0x89, 0x00]],
  ["not an add immediate", [0x83, 0x08]],
  ["outside the spec", [0x0f, 0x0b]],
];

const out = { forms: {}, bad: {}, declared: [], proofs: [] };

for (const [name, data] of FORMS) {
  try {
    const insn = decode(data, 0x1000);
    out.forms[name] = {
      ok: true,
      disassembly: disassembly(insn),
      length: insn.length,
      reencoded: Array.from(encode(insn)),
    };
  } catch (e) {
    out.forms[name] = { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

for (const [name, data] of BAD) {
  try {
    decode(data, 0);
    out.bad[name] = { refused: false };
  } catch {
    out.bad[name] = { refused: true };
  }
}

out.declared = forms().map(([n]) => n);
out.proofs = proveForms().map((p) => ({
  name: p.name,
  forward: p.forward,
  reverse: p.reverse,
  reason: p.reason,
}));

process.stdout.write(JSON.stringify(out));
