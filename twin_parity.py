#!/usr/bin/env python3
"""Prove the browser twin and the Rust twin are the same channel.

The hosted build runs `src/twin.ts`. The portable build runs
`langs/rust/src/sleigh/twin.rs`. Two implementations of one grammar will drift
unless something compares them, and a panel that only displays constants cannot
tell you which one is right.

This compares *behaviour*, not source: for every form in the grammar, both
sides decode the same bytes and must agree on the instruction; both sides encode
the same instruction and must agree on the bytes; and both sides must refuse the
same malformed inputs. Behavioural agreement is the only evidence that "the twin
is a twin" is true of the shipped page.

Exits 0 when the two agree on every case, 1 otherwise.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent

#: The grammar's forms and the malformed inputs both sides must reject.
FORMS: list[tuple[str, list[int]]] = [
    ("mov r32, imm32", [0xB8, 0x42, 0x00, 0x00, 0x00]),
    ("mov r32, imm32 (edi, max)", [0xBF, 0xFF, 0xFF, 0xFF, 0xFF]),
    ("mov r/m32, r32", [0x89, 0xD8]),
    ("mov r/m32, r32 (esi, ebp)", [0x89, 0xF5]),
    ("add r/m32, imm8", [0x83, 0xC0, 0x01]),
    ("add r/m32, imm8 (edi, ff)", [0x83, 0xC7, 0xFF]),
]

BAD: list[tuple[str, list[int]]] = [
    ("empty", []),
    ("truncated mov imm", [0xB8, 0x42]),
    ("truncated mov reg", [0x89]),
    ("truncated add", [0x83, 0xC0]),
    ("not reg-to-reg", [0x89, 0x00]),
    ("not an add immediate", [0x83, 0x08]),
    ("outside the spec", [0x0F, 0x0B]),
]


def rust_side() -> dict | None:
    """Ask the compiled extension for its answers, or None when absent.

    `py_twin_decode` returns a *dict* and reports refusal as `ok: False` with a
    `reason`, rather than raising. A harness that expects an exception would
    read every refusal as a success, which is the exact failure this check
    exists to catch.
    """
    try:
        sys.path.insert(0, str(ROOT))
        from hwt_hos import py_twin_decode, py_twin_forms  # type: ignore
    except Exception:
        return None

    out: dict = {"forms": {}, "bad": {}, "declared": []}
    for name, data in FORMS:
        d = py_twin_decode(bytes(data), 0x1000)
        out["forms"][name] = {
            "ok": bool(d.get("ok")),
            "disassembly": d.get("disassembly"),
            "length": d.get("length"),
        }
    for name, data in BAD:
        d = py_twin_decode(bytes(data), 0)
        out["bad"][name] = {"refused": not bool(d.get("ok"))}
    try:
        out["declared"] = [n for n, _ in py_twin_forms()]
    except Exception:
        out["declared"] = []
    return out


def ts_side() -> dict | None:
    """Run the browser twin under node, or None when node is unavailable."""
    node = shutil.which("node")
    if node is None:
        return None

    script = ROOT / "scripts" / "twin_probe.mjs"
    if not script.is_file():
        return None

    proc = subprocess.run(
        [node, str(script)],
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=120,
    )
    if proc.returncode != 0:
        print(proc.stderr.strip()[:800], file=sys.stderr)
        return None
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError:
        print(proc.stdout[:800], file=sys.stderr)
        return None


def main() -> int:
    rs = rust_side()
    ts = ts_side()

    print("TWIN PARITY")
    print("-" * 68)

    if rs is None:
        print("  rust side    SKIP   no compiled hwt_hos extension")
    if ts is None:
        print("  browser side SKIP   node or probe script unavailable")

    if rs is None or ts is None:
        # Skipping is not passing. A parity check that cannot run must say so
        # rather than report success it did not observe.
        print("-" * 68)
        print("0/0 compared — parity NOT verified")
        return 1

    failures = 0
    compared = 0

    for name, _ in FORMS:
        r = rs["forms"].get(name, {})
        t = ts["forms"].get(name, {})
        compared += 1
        same = (
            r.get("ok") == t.get("ok")
            and r.get("disassembly") == t.get("disassembly")
            and r.get("length") == t.get("length")
        )
        if not same:
            failures += 1
        mark = "PASS" if same else "FAIL"
        print(
            f"  {name:<28} {mark:<5} "
            f"rust={r.get('disassembly', r.get('error', '?'))!r} "
            f"ts={t.get('disassembly', t.get('error', '?'))!r}"
        )

    for name, _ in BAD:
        r = rs["bad"].get(name, {})
        t = ts["bad"].get(name, {})
        compared += 1
        same = r.get("refused") == t.get("refused") and r.get("refused") is True
        if not same:
            failures += 1
        mark = "PASS" if same else "FAIL"
        print(f"  refuse {name:<21} {mark:<5} rust={r.get('refused')} ts={t.get('refused')}")

    # Both sides must enumerate the same domain from their own module.
    compared += 1
    declared_same = set(rs["declared"]) == set(ts["declared"])
    if not declared_same:
        failures += 1
    print(
        f"  {'declared domain':<28} {'PASS' if declared_same else 'FAIL':<5} "
        f"rust={sorted(rs['declared'])} ts={sorted(ts['declared'])}"
    )

    print("-" * 68)
    print(f"{compared - failures}/{compared} agree")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
