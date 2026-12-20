# Changelog

## 1.0.0 — stable

The vessel is complete and operational. Every claim in this release is either a
gate row in `gates/status.json` or a manifest item in `MANIFEST.json`, and both
are re-runnable.

### The twin channel

The decoder and encoder are now one object rather than two programs that happen
to agree. `langs/rust/src/sleigh/twin.rs` defines a single `Instruction`
representation, one parser, one printer, and `decode` / `encode` as exact
inverses over the minimal spec's forms:

| Form | Encoding | Example |
|---|---|---|
| `mov r32, imm32` | `B8+rd id` | `B8 42 00 00 00` = `mov eax, 0x42` |
| `mov r/m32, r32` | `89 /r` | `89 D8` = `mov eax, ebx` |
| `add r/m32, imm8` | `83 /0 ib` | `83 C0 01` = `add eax, 0x01` |

Both directions are proved: `encode(decode(b)) == b` and
`decode(encode(i)) == i`. The register table is the single source of truth for
numbering, so the two directions cannot drift. A corrupted or truncated buffer
refuses rather than reading past the end.

The `libsla` decoder remains available for instructions outside the minimal
spec. When it succeeds where the twin refuses, its result is labelled as coming
from elsewhere — the twin's refusal is the honest answer for the twin's domain.

### Browser compatibility

The web build targets `es2019` rather than `es2022`, so it parses on engines
without class fields or top-level await. `browser_check.py` loads the built page
in headless Chromium and asserts nine properties: the page loads, the panels
container exists and has children, the bundle fetches, the counter renders, the
demo banner renders, both evidence treatments render, and the console is clean.

```
9/9 pass
```

The harness serves the build under Vite's `base` prefix, because the asset URLs
are absolute — serving `docs/` at a server root makes every asset 404 and the
page renders as static HTML with no JavaScript. That was a real defect this
check found.

### The run counter, and why half of it refuses

- **`runs.local`** is measured. On the host it reads `~/.hwt/runs/`; in the page
  it reads `localStorage`. Every run writes a record the induction can read
  later, so counts feed training data.
- **`runs.global`** is refused on static hosting with the exact reason: GitHub
  Pages cannot write its own counter. The page offers an export so a visitor's
  count can be merged by hand. A merged count is labelled `runs.global.source`
  as a manual transfer, not a live figure — because a human performed it.

### Live presets

The preset buttons feed the four repositories this work is tested against:
`STATUS-Z/helloworldtree`, `STATUS-Z/omarchy-fit-delta`, `STATUS-Z/darkfiniyn`,
and `morluto/rea`. The buttons in `index.html` name the same URLs the preset
list feeds, so the UI cannot claim to fetch something it does not.

### Fixed in this release

- `/runs/count` returned 404: FastAPI matches routes in declaration order, and
  `/runs/{run_id}` was declared first. Literal routes now precede
  parameterised ones.
- Bundles silently lost `sem` and `runs`: the `py_bundle_serialize` round-trip
  deserialises into a strict struct, and serde drops undeclared fields. Both are
  now declared.
- `hwt dev` exited on an import error: `fastapi`, `uvicorn`, and `click` were
  declared but not installed.
- The demo bundle's fetch path resolved against the wrong directory under
  Vite's `base`, so the panels never mounted in a browser.
- `emptyOutDir: true` would have deleted `delta.tex`, `DESIGN.md`, and the
  committed demo bundle on every build.

### Verification

```
python3 verify_manifest.py             → 643/643 present
python3 verify_full.py                 → 32/32 pass
python3 browser_check.py               → 9/9 pass
./node_modules/.bin/tsc --noEmit       → exit 0
cargo build --features python,sleigh   → Finished
```

No unit tests are added. The only autonomous check is the v-power monitor's
measured counter delta or its named refusal. The draw is not claimed.
