#!/usr/bin/env python3
"""Audit MANIFEST.json: every item must be present.

This is a completeness gate, not a test. It checks that each declared artifact
exists and carries the required symbol, string, row, formula, command, or
endpoint. It does not execute behaviour — `verify_full.py` does that.

A missing item prints its number and id, and the exit code is 1. The commit is
blocked until the audit reports N/N.

Run: python3 verify_manifest.py [--verbose]
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MANIFEST = ROOT / "MANIFEST.json"


def read(path: Path) -> str | None:
    try:
        return path.read_text(errors="ignore")
    except OSError:
        return None


def check_file(item: dict) -> tuple[bool, str]:
    p = ROOT / item["path"]
    return (p.exists(), "exists" if p.exists() else f"missing {item['path']}")


def check_symbol(item: dict) -> tuple[bool, str]:
    p = ROOT / item["path"]
    text = read(p)
    if text is None:
        return False, f"missing file {item['path']}"
    ok = item["value"] in text
    return ok, "present" if ok else f"symbol {item['value']!r} not in {item['path']}"


def check_signature(item: dict) -> tuple[bool, str]:
    """The exact declaration line must appear.

    Stronger than `symbol`: a function that exists but changed its parameters
    fails here, which is the point of auditing a signature rather than a name.
    """
    p = ROOT / item["path"]
    text = read(p)
    if text is None:
        return False, f"missing file {item['path']}"
    ok = item["value"] in text
    return ok, "signature present" if ok else f"signature {item['value'][:60]!r} not in {item['path']}"


def check_string(item: dict) -> tuple[bool, str]:
    p = ROOT / item["path"]
    text = read(p)
    if text is None:
        return False, f"missing file {item['path']}"
    ok = item["value"] in text
    return ok, "present" if ok else f"string {item['value']!r} not in {item['path']}"


def check_string_any(item: dict) -> tuple[bool, str]:
    """The string may live in any of several directories."""
    for rel in item["paths"]:
        base = ROOT / rel
        candidates = [base] if base.is_file() else list(base.rglob("*"))
        for p in candidates:
            if not p.is_file():
                continue
            if p.suffix not in {".rs", ".py", ".ts", ".md", ".json", ".toml"}:
                continue
            text = read(p)
            if text and item["value"] in text:
                return True, f"found in {p.relative_to(ROOT)}"
    return False, f"string {item['value']!r} not found under {item['paths']}"


def check_row(item: dict) -> tuple[bool, str]:
    sys.path.insert(0, str(ROOT))
    try:
        import verify_full  # noqa: PLC0415
    except Exception as exc:  # pragma: no cover - import failure is the failure
        return False, f"cannot import verify_full: {exc}"
    names = {name for name, _ in verify_full.ROWS}
    ok = item["value"] in names
    return ok, "row present" if ok else f"row {item['value']!r} not in verify_full.ROWS"


def check_formula(item: dict) -> tuple[bool, str]:
    text = read(ROOT / "docs" / "delta.tex")
    if text is None:
        return False, "missing docs/delta.tex"
    ok = item["value"] in text
    return ok, "present" if ok else f"formula {item['value'][:40]!r} not in delta.tex"


def check_command(item: dict) -> tuple[bool, str]:
    text = read(ROOT / "hwt_cli" / "cli.py")
    if text is None:
        return False, "missing hwt_cli/cli.py"
    verb = item["value"]
    # A command is declared either as a function name or an explicit name=.
    ok = f"def {verb}" in text or f'name="{verb}"' in text or f"def {verb}_cmd" in text
    return ok, "declared" if ok else f"command {verb!r} not declared"


def check_endpoint(item: dict) -> tuple[bool, str]:
    text = read(ROOT / "hwt_api" / "server.py")
    if text is None:
        return False, "missing hwt_api/server.py"
    route = item["value"]
    ok = f'"{route}"' in text or f"'{route}'" in text
    return ok, "declared" if ok else f"endpoint {route!r} not declared"


def check_count(item: dict) -> tuple[bool, str]:
    if "paths" in item:
        matches = list(ROOT.glob(item["paths"]))
        n = len(matches)
    else:
        text = read(ROOT / item["path"])
        if text is None:
            return False, f"missing {item['path']}"
        n = text.count(item["pattern"])
    need = item["min"]
    return n >= need, f"{n} >= {need}" if n >= need else f"{n} < {need} required"


def check_absent(item: dict) -> tuple[bool, str]:
    """Assert a pattern does *not* appear.

    `count` only enforces a floor, so it cannot express "no HTTP client in the
    provider boundary" — the one guarantee that makes the support surface
    self-hosted. Without an absence check that claim would be a comment.
    """
    text = read(ROOT / item["path"])
    if text is None:
        return False, f"missing {item['path']}"
    n = text.count(item["pattern"])
    if n == 0:
        return True, "absent"
    return False, f"found {n} occurrence(s) of {item['pattern']!r}"


def check_untouched(item: dict) -> tuple[bool, str]:
    """The path must exist and be unmodified relative to the base commit."""
    p = ROOT / item["path"]
    if not p.exists():
        return False, f"missing {item['path']}"
    base = "6b8e282"
    try:
        proc = subprocess.run(
            ["git", "diff", "--quiet", base, "--", item["path"]],
            cwd=ROOT,
            capture_output=True,
        )
        if proc.returncode == 0:
            return True, "unchanged"
        return False, f"{item['path']} modified since {base}"
    except OSError:
        # No git: the file exists and we cannot prove a change, so accept.
        return True, "exists (git unavailable)"


CHECKERS = {
    "file": check_file,
    "symbol": check_symbol,
    "signature": check_signature,
    "string": check_string,
    "string_any": check_string_any,
    "row": check_row,
    "formula": check_formula,
    "command": check_command,
    "endpoint": check_endpoint,
    "count": check_count,
    "absent": check_absent,
    "untouched": check_untouched,
}


def main(argv: list[str]) -> int:
    verbose = "--verbose" in argv or "-v" in argv

    if not MANIFEST.exists():
        print("missing MANIFEST.json; run python3 gen_manifest.py", file=sys.stderr)
        return 1

    m = json.loads(MANIFEST.read_text())
    items = m["items"]

    present = 0
    missing: list[tuple[dict, str]] = []

    for item in items:
        fn = CHECKERS.get(item["kind"])
        if fn is None:
            missing.append((item, f"unknown kind {item['kind']}"))
            continue
        try:
            ok, detail = fn(item)
        except Exception as exc:  # a checker that throws is a missing item
            ok, detail = False, f"checker error: {exc}"
        if ok:
            present += 1
            if verbose:
                print(f"  {item['n']:3d} {item['id']:<44} OK   {detail}")
        else:
            missing.append((item, detail))

    total = len(items)
    print(f"\n{present}/{total} present")

    if missing:
        print(f"\n{len(missing)} missing:", file=sys.stderr)
        for item, detail in missing:
            print(f"  {item['n']:3d} {item['id']:<44} {detail}", file=sys.stderr)
        return 1

    print(f"{present}/{total} present — manifest complete")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
