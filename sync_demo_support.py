#!/usr/bin/env python3
"""Regenerate the demo bundle's support quarter from the canonical registry.

The demo bundle is a committed artifact, and most of it is hand-written prose
about the nineteen, the dead vessel, the mirrored engines — content that no
generator should touch. The `support` quarter is different: it is derived
entirely from `support.json` and the Rust surface, so leaving it hand-maintained
guarantees it drifts. It already would have: rewriting every `returns` field and
adding `catalogue` both required editing the bundle by hand.

This rewrites only `support` and leaves every other key untouched, so the bundle
stays the curated artifact it is while its one derived section stays true.

Runs as part of `npm run build`, after the web build copies the bundle into
`docs/`. Exits 0 when the quarter is already current, so it is idempotent.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REGISTRY = ROOT / "support.json"
BUNDLES = (
    ROOT / "public" / "assets" / "demo-bundle.json",
    ROOT / "docs" / "assets" / "demo-bundle.json",
)


def quarter() -> dict:
    """The support quarter, from the Rust surface when it is built.

    Falls back to registry-only rows when the extension is absent: a bare clone
    has no `hwt_hos.so`, and the coverage and registry counters do not need a
    corpus to be true.
    """
    reg = json.loads(REGISTRY.read_text())
    catalogue = [
        {"id": t["id"], "catalogue": t["catalogue"]}
        for t in reg["targets"]
        if t.get("catalogue")
    ]

    try:
        import hwt_hos  # type: ignore

        # Pass the repository's own files, not an empty list. An empty corpus
        # detects nothing, which would make the demo bundle show zero route rows
        # and silently drop the refusals that are the point of the quarter.
        paths = [
            str(p) for p in sorted(ROOT.rglob("*")) if p.is_file()
            and "node_modules" not in p.parts
            and "target" not in p.parts
            and ".git" not in p.parts
        ][:512]
        q = hwt_hos.py_support_quarter(paths)
        return {
            "rows": list(q.get("rows", [])),
            "coverage": list(q.get("coverage", [])),
            "registry": list(q.get("registry", [])),
            "catalogue": catalogue,
        }
    except Exception:
        # No binding: report the registry facts, which are measured from the
        # file, and refuse the route rows rather than inventing them.
        registry_rows = [
            {"claim": "support.registry.schema", "value": float(reg["schema"]),
             "evidence": "measured", "reason": None},
            {"claim": "support.registry.targets", "value": float(len(reg["targets"])),
             "evidence": "measured", "reason": None},
            {"claim": "support.registry.families", "value": float(len(reg["families"])),
             "evidence": "measured", "reason": None},
            {"claim": "support.registry.providers", "value": float(len(reg["providers"])),
             "evidence": "measured", "reason": None},
        ]
        consistent = sum(
            1
            for t in reg["targets"]
            if t["returns"] == reg["providers"][t["provider"]]["attestation"]
        )
        registry_rows.append(
            {"claim": "support.registry.returns_consistent",
             "value": float(consistent), "evidence": "measured", "reason": None}
        )
        registry_rows.append(
            {"claim": "support.registry.returns_total",
             "value": float(len(reg["targets"])), "evidence": "measured", "reason": None}
        )
        return {
            "rows": [
                {"claim": "support.route", "value": None, "evidence": "refusal",
                 "reason": "support.registry: hwt_hos not built; route rows unavailable"}
            ],
            "coverage": [],
            "registry": registry_rows,
            "catalogue": catalogue,
        }


def twin_quarter() -> dict | None:
    """The twin quarter, from the module's own form list.

    `twin-panel.ts` proves the channel from the compiled grammar, so this section
    is supplementary — but it is still *derived*, and a hand-maintained copy
    drifts the moment a form is added. Returns None when the binding is absent,
    so a bare clone leaves the existing quarter alone rather than emptying it.
    """
    try:
        import hwt_hos  # type: ignore

        forms = [
            {"name": name, "bytes": " ".join(f"{b:02X}" for b in data), "evidence": "demo"}
            for name, data in hwt_hos.py_twin_forms()
        ]
    except Exception:
        return None
    return {"forms": forms, "rows": []}


def main() -> int:
    q = quarter()
    twin = twin_quarter()
    changed = 0
    for path in BUNDLES:
        if not path.exists():
            print(f"skip {path.relative_to(ROOT)}: absent", file=sys.stderr)
            continue
        d = json.loads(path.read_text())
        dirty = False
        if d.get("support") != q:
            d["support"] = q
            dirty = True
        if twin is not None and d.get("twin") != twin:
            d["twin"] = twin
            dirty = True
        if not dirty:
            continue
        path.write_text(json.dumps(d, indent=2) + "\n")
        changed += 1
        print(f"updated {path.relative_to(ROOT)}: "
              f"{len(q['rows'])} route rows, {len(q['catalogue'])} catalogue")
    if not changed:
        print("derived quarters already current")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
