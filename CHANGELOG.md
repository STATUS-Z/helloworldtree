# Changelog

## 1.0.1 — the twin runs in the browser

Two claims were asserted in 1.0.0 and neither was true of the running page.

### The twin now executes in the page

1.0.0 shipped a twin panel that printed three hex constants. The channel itself
lived in Rust, so the hosted build described a decoder it did not have.

`src/twin.ts` is `langs/rust/src/sleigh/twin.rs` ported form for form — same
grammar, same `REGISTERS` table, same refusals — and `twin-panel.ts` runs it on
load. Each row is an `encode(decode(b)) == b` and a `decode(encode(i)) == i`
performed in the visitor's own browser.

`twin_parity.py` compares the two implementations by behaviour rather than
source: 14/14 agree on six forms, seven malformed inputs, and the declared
domain. Two implementations of one grammar drift unless something checks them.

### The page no longer dies without WebGL

`createVesselRenderer` ran before the bundle load, so on a machine with no WebGL
the renderer threw and the catch at the end of `main()` took the panels down with
it. On a VMware VM with no GPU, 5 of 13 browser checks passed.

The renderer is now optional. The panels mount, the feed still measures, and the
status line reports `no WebGL · panels only`. A GPU is not a prerequisite for
reading a bundle.

### The ES2019 target was false

Vite emits `import.meta` and dynamic `import()` for Babylon's lazy chunks.
Retargeting to `es2019` did not remove them — it only made the config wrong. An
AST walk confirms those two are the complete set of ES2020 constructs in the
reachable bundle, and both have shipped since 2018.

The target is now `es2020`, and `scripts/parse_gate.mjs` parses every reachable
chunk with acorn at that floor, then bans the constructs that do break older
engines: `??=`, `||=`, `&&=`, class fields, static blocks, and `Object.hasOwn`.

### Verification

`browser_check.py` grew from nine checks to thirteen, and they are stronger:

- `--url` checks a deployed build instead of a local copy of it.
- A two-load persistence probe distinguishes a working run counter from a
  hard-coded one; a throwaway profile cannot.
- A real Gecko check through geckodriver counts panels, twin rows, and both
  channel directions. The earlier screenshot check passed on a Firefox render
  with zero panels mounted.

`verify_full.py` now runs the twin parity, parse gate, and browser gates as part
of the release verdict rather than leaving them as scripts a reader might skip.

### Housekeeping

385 tracked chunks were stale builds accumulated by `emptyOutDir: false`, and 56
reachable ones were untracked. Pruned to the 57 the entry actually reaches.

Manifest is 673/673.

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
