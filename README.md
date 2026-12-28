# Hello World Tree

**Stable 1.0.13.** The vessel is complete and operational: every claim is a gate
row in `gates/status.json`, every artifact is an item in `MANIFEST.json`, and
both are re-runnable.

**Artifact in, proof out.**

## The twin channel

The decoder and encoder are one object, not two programs that happen to agree.
`langs/rust/src/sleigh/twin.rs` holds a single `Instruction` representation, one
parser, one printer, and `decode` / `encode` as exact inverses over the minimal
spec's forms:

| Form | Encoding | Example |
|---|---|---|
| `mov r32, imm32` | `B8+rd id` | `B8 42 00 00 00` = `mov eax, 0x42` |
| `mov r/m32, r32` | `89 /r` | `89 D8` = `mov eax, ebx` |
| `add r/m32, imm8` | `83 /0 ib` | `83 C0 01` = `add eax, 0x01` |

Both directions are proved — `encode(decode(b)) == b` and
`decode(encode(i)) == i` — and the register table is the single source of truth
for numbering, so the directions cannot drift. A corrupted or truncated buffer
refuses rather than reading past the end. `libsla` remains available for
instructions outside the minimal spec, and its results are labelled as coming
from elsewhere.

**The browser runs the same channel.** `src/twin.ts` is that module ported form
for form, and `twin-panel.ts` executes it on load, so each row on the hosted page
is an inverse check performed in the visitor's own browser rather than a hex
string describing one. `twin_parity.py` compares the two implementations by
behaviour — 14/14 agree on six forms, seven malformed inputs, and the declared
domain — because two implementations of one grammar drift unless something
checks them.

## Browser support

The build targets `es2020`, and that number is enforced rather than hoped for.
Vite emits `import.meta` and dynamic `import()` for Babylon's lazy chunks; both
are ES2020 grammar and both have shipped since 2018. `scripts/parse_gate.mjs`
parses every reachable chunk with acorn at that floor and separately bans the
constructs that do break older engines (`??=`, `||=`, `&&=`, class fields, static
blocks, `Object.hasOwn`).

`browser_check.py` loads the built page and asserts sixteen properties across
**two engines** — Chromium via DOM dump, Gecko via geckodriver:

```
python3 browser_check.py                      → 16/16 pass
python3 browser_check.py --url <deployed-url> → 16/16 pass
```

It checks that the panels mount, that the twin ran in both directions, that the
console is clean, and that the run counter increments across two loads in one
profile — a throwaway profile cannot tell a working counter from a hard-coded
one.

The renderer is **optional**. A machine without WebGL — a VM, a kiosk, a browser
with it disabled — still gets every panel; the status line says
`no WebGL · panels only`. The panels are the artifact and the vessel is a view of
it, so a missing GPU must not take the page down.

The harness serves the build under Vite's `base` prefix. Serving `docs/` at a
server root makes every asset 404 — the asset URLs are absolute — and the page
then renders as static HTML with no JavaScript. That failure is silent, which is
why the check exists.

## The run counter, and the half that refuses

- **`runs.local`** is measured: `~/.hwt/runs/` on the host, `localStorage` in the
  page. Every run writes a record the induction can read later, so counts feed
  training data.
- **`runs.global`** is refused on static hosting, with the exact reason: GitHub
  Pages cannot write its own counter. The page offers an export so a visitor's
  count can be merged by hand, and a merged count is labelled
  `runs.global.source` as a manual transfer rather than a live figure.

## The support surface

HWT routes a target to exactly one provider and one route depth, or refuses it
by name. The provider boundary is copied from REA's, with the external tool
removed: a provider is a Rust trait object compiled into the binary, so
availability is a compile-time fact rather than an environment probe. There is
no subprocess, socket, token, or network call in `support/providers.rs` — the
manifest enforces that with an `absent` check rather than trusting a comment.

`support.json` covers 89 targets across 10 families. `support.schema.json`
carries the admission predicate under `x-hwt-math`, so the rule is data:

> A support row is admissible only when it is measured with a nonnegative
> value, or refused with a nonempty reason. A demo row is never admissible.

**A target may not promise more than its provider does.** Every provider declares
an `attestation` — one sentence naming what it can actually establish — and every
target's `returns` must **equal** its provider's attestation, enforced by
`returns_consistent` in `support.schema.json`.

This is not decoration. 70 of the 89 targets route to `hwt-static`, whose whole
analysis is "the head is non-empty", and before the rule existed they claimed
things like "tables, columns, indexes, views, triggers, selected rows" that
nothing in the binary produces. The rule was first written as a suffix check and
that was too weak: `"tables, columns, ...; identified by extension"` still ends
with the attestation, so the overclaim survived. Equality closes it.

The detail is not lost — it moved to `catalogue`, which records what a deep
engine *would* return and is rendered behind a disclosure labelled "not
measured". One field was doing two jobs, and that is why it could only be
overclaimed or vacuous. The registry reports
`support.registry.returns_consistent` against `returns_total`, so a target added
with a generous `returns` shows up as a falling count instead of an unnoticed
overclaim.

Resolution mirrors REA's selection rule: filter by `supports`, sort by id, and
refuse with `selection_required` when more than one candidate qualifies. A
provider left out of the build refuses with `provider_not_compiled`; a target no
compiled provider claims refuses with `provider_unavailable`; a provider that
cannot parse the bytes refuses with `parse_refused` and the parser's own
message. `hwt-wasm` is deliberately absent from `default` so that first refusal
is exercised on every ordinary build.

The quarter rides in the bundle as `support: {rows, coverage, registry}` and is
rendered by `src/support-panel.ts`, so a visitor sees one row per detected target
— measured at a route depth, or refused by name — under a coverage line saying
how many of the 89 known targets this corpus actually reached. On this repository
that is six targets: five routed, and `native-binary` refused, because the corpus
has no native binary for the twin to parse. The refusal is the honest row.

## Live presets

The preset buttons feed the repositories this work is tested against:
`STATUS-Z/helloworldtree`, `STATUS-Z/omarchy-fit`, `STATUS-Z/darkfiniyn`,
`morluto/rea`, and `torvalds/linux`. The buttons in `index.html` name the same
URLs the preset list feeds.

Presets are fetched **on demand**, one per click. Loading all five at startup
either left the intake box without handlers for minutes or starved the main
thread, depending on whether it was awaited. A baked path index
(`bake_presets.py` → `preset-index.json`) lets the page fetch contents from
`raw.githubusercontent.com`, which sends `access-control-allow-origin: *`, rather
than discovering paths through `api.github.com`, which allows 60 requests an hour
per IP and shares that budget with every other visitor behind the same address.

## License

NA'AT Keystone License (Open Source)

---

## What this is

A substrate that renders what a system **is** rather than what it claims. One projection call produces
two readouts: a scene for a human, and a digest for an agent — so resumption costs state instead of
transcript.

This repository is the **enforced vessel**. Every claim is a gate row: measured, or refused by name.
The structure exists, data flows through it, and the renderer shows which of the three evidence states
each row carries rather than inventing a measurement to look busier.

### Scope of the delta

- **Gate.** `adm(c)` admits a row only when it is measured or explicitly refused. `E(c)=4` requires a
  proof; rumor is inadmissible; a demo row is never admissible.
- **Bundle.** `B*_t = (G, C, P, F, N, T, R, M, Pi, detect, reconstruct, attractor, refusal, monoid)`.
  Every leaf is a gate row or a measured scalar. `RunReport` remains for compatibility but is no longer
  the artifact.
- **Detection** lives in Rust and emits a gate row. The TypeScript side reads the bundle; it no longer
  shells out to a binary and displays the result.
- **Reconstruction.** `E_t = E_obs ∪ E_gen`, and the superstate quotient is computed in Rust — never
  re-derived in Python.
- **Attractor.** Iterates to a fixed point or refuses with `attractor did not converge`.
- **No silent defaults.** A node may not carry an unlabeled `weight: 0`. The check is
  `nosilent.no_zero_weight_field`.
- **Refusal.** Five fail modes, each naming the exact missing analog. `adopt(S)` requires every symbol
  to be bound or reported unbound.
- **Monoid.** Closure and associativity are checked, not assumed.

### Detection is routing, not verification

Detection measures how much of a stratified object's structure a repository
presents, and that measurement **routes** the repository to a depth of analysis
and a visualization. It does not verify the repository's claims.

| Class | Route depth | What it routes to |
|---|---|---|
| `NONE` | 0 | no route: not a stratified object |
| `PARTIAL` | 1 | surface scan |
| `STRUCTURAL` | 2 | layer walk |
| `STRATIFIED` | 3 | proof attempt |
| `VERIFIED` | 4 | the full instrument |

`VERIFIED` is the **deepest route**, not a verdict. A repository routed to depth
4 is one that presents enough structure to be worth the full instrument; whether
its own theorems hold is a question the instrument answers, not the router.

The gate row this layer emits is `detect.route`, carrying the depth. A refusal
names why the route could not be computed. Neither is a statement about truth.

Two names, deliberately distinct:

- **`darkfiniin`** — the detection capability itself: the thing that classifies a
  repository and decides where it goes next.
- **`darkfiniyn`** — the package and repository, which is only a rebrand of the
  tooling that carries the capability.

### What this PR does not claim

**No unit tests are added.** The Rust modules carry `#[test]` blocks that predate
this layer's contract and remain as they were; no test suite is introduced here.

**The only autonomous check is the v-power monitor's measured counter delta or its
named refusal.** Every other claim is a gate row a human can re-read.

**This layer does not claim the draw.** There is no remote compute transport —
only repo intake — so `draw_claimed` is `false` and the refusal names the missing
worker.

### v-power

The monitor ships with **either** a measured counter delta **or** a named refusal. It does not claim
the draw: there is no remote compute transport, only repo intake, so `draw_claimed` is `false` and the
refusal names the missing worker.

### The Pages mirror

`docs/assets/demo-bundle.json` shows the target shape with `Demo` and `Refusal` rows only — never
`Measured`. The live `hwt dev` bundle carries `Measured` and `Refusal` rows and never `Demo`. Same
schema, disjoint populations, visually distinct treatments, and a persistent banner. The demo path
makes no loopback call.


## Why built in reverse

The conventional order is: gather data, build an analysis, then build something to show it. That order
means the visual layer is designed around whatever the analysis happened to produce, which is why most
analysis tools look like their data structures.

This starts from the other end. **Nineteen languages register themselves as the founding skeleton
first.** The shape exists before there is anything to put in it, so the visual layer is designed around
the *question* rather than around a particular dataset's accident.

## SLEIGH is the glue

Every CPU speaks a different dialect. SLEIGH is a rulebook that says what a dialect means. p-code is
the one language everything is translated into first. The decompiler only ever reads p-code.

```
     C  Rust  asm  embedded  ↓ per-dialect translator (SLEIGH)  ↓ p-code  ↓ ONE reader
```

So a program built from C, from Rust, from hand-written assembly, or from a weird embedded chip all
arrive at the same analysis layer. The source language is irrelevant by the time p-code exists. One
translator per dialect, one universal language underneath, one reader on top — that is the whole trick.

**SLEIGH appears at every level of this architecture.** It is at the centre of the graph: every language
in the registry has a `translates` edge to the processor definition, which is the only edge kind that
crosses layers. It is in the native toolchain as the decode/encode pair. And it is on the web side,
where the renderer treats `translates` differently from `contains` because one stays inside a language
layer and the other leaves it.

## The mirrored engines

The definition is symmetric on purpose:

```
  bytes   --[decode]-->   p-code   --[analyse]-->   structure
  bytes   <--[encode]--   p-code   <--[synthesise]--   structure
```

Both directions are the same table, read in opposite order. Nothing needs to be written twice. That
symmetry is what lets this be built with no data: the structure is bidirectional from the first
commit, so a decode and an encode of the same bytes are provably the same mapping.

## The architecture

```
  build in 19 languages
          ↓
       binaries
          ↓
  SLEIGH engine (one-to-many)  +  mirrored SLEIGH (many-to-one)
          ↓
  structured analysis data
          ↓
  fed back as LIVE hierarchical-state visualisations, with superstate support
```

A **superstate** is not an inference about intent. It is a statement about control flow: two states
merge when they share exactly one predecessor and one successor, which is the definition of a region
with a single entry and a single exit. That is decidable, cheap, and checkable — which is why this layer
can be trusted when the layers above it are heuristic.

## The nineteen

Each language has a real adapter, not a placeholder. The role is typed, because a substrate with
nineteen equally-weighted languages is just a list.

| Language | Role | Why it is here |
|---|---|---|
| **SLEIGH** | define | The glue. Byte patterns to p-code before anything is decompiled. |
| **TypeScript** | surface | The web view. Babylon scene, agent digest. |
| **Rust** | surface | The durable non-web half. Registry, process, serialisation. |
| **Python** | analysis | The dynamic half. Parses without a build step. |
| **SQL** | analysis | How the vessel answers questions about itself. The graph is two tables. |
| **C** | analysis | The floor. Everything else compiles to it or runs on it. |
| **C++** | bridge | Bridges at the ABI. |
| **C#** | bridge | Bridges at the metadata. Richer to read than a stripped binary. |
| **Java** | surface | Hosts the official GUI. Swing ships with the runtime. |
| **Perl** | bridge | Text munging. Extracts from files that will not parse. |
| **Ruby** | bridge | Bridges at the expression layer. Readable before it is complete. |
| **Bash** | bridge | The bootstrap. Runs on a fresh box with nothing installed. |
| **Haskell** | analysis | Total functions. Makes "no nodes" unrepresentable. |
| **Lua** | analysis | The embedding layer inside the Rust host. |
| **QML** | surface | The native shell. Declarative UI over the Lua surface. |
| **Assembly** | analysis | Every adapter's output resolves to this. |
| **TeX** | emit | The only writer. Closes the decode/encode loop as a document. |
| **Go** | bridge | `go/ast` ships in the standard library. Correct parse, no dependency. |
| **Vim Script** | bridge | Where you edit the vessel while looking at it. |

**On the language bar.** GitHub reports **18** of these 19. SLEIGH is not in linguist's registry — verified
against `languages.yml`, not assumed — so no attribute can surface it. The files are present, correct, and
counted as Other; the bar simply cannot name a language GitHub does not have. Stating that here is better
than a `.gitattributes` line that silently does nothing.

## The dead vessel

A node in this repository has no weight field. That is not an omission. A weight of zero means
"measured and found weightless", which is a real and rare finding — and a field that can hold zero
invites someone to pass through a default. So the type has no such field, and a vessel with no data is
unrepresentable-as-weighted rather than zero-weighted.

The renderer's only motion is a slow orbital drift. Nothing pulses, nothing brightens on activity,
nothing implies throughput. A static graph reads as frozen; a drifting one reads as held.

## Running it

```bash
npm install
npm run dev      # http://localhost:5180
npm run build    # → docs/
```

The page renders the registry with no service running. The analysis service is optional by design: a
fresh clone should be readable without starting a process, and only analysis results should require one.

The service listens on **`127.0.0.1:2024`** by default, bound to loopback and
never `0.0.0.0`. A tool that reads source code must not be reachable from the
network. The page probes that port first, then `8930`–`8933` for a service
started on an alternate one; the two lists must stay in step, and the manifest
pins both literals so a change on one side fails the gate.

## Status

```
stage one   structure, no flow
stage two   remote live instrument
stage three SLEIGH decode, p-code, hierarchical states   ← here (twin channel, both engines)
stage four  live flow, supersense grouping
```

Stage three is claimed for the **twin's own grammar**, not for all of x86: the
decoder and encoder are exact inverses over three forms, in Rust and in the
browser, and anything outside that grammar is refused by name rather than
guessed. `libsla` remains available for the wider instruction set and its
results are labelled as coming from elsewhere.

The Pages build does **not** ship precomputed vessel JSON. On load it remotely feeds the four
preset repos (`STATUS-Z/helloworldtree`, `STATUS-Z/omarchy-fit-delta`, `STATUS-Z/darkfiniyn`,
`morluto/rea`) over the network, then morphs skeleton → each feed. The intake field accepts a GitHub/GitLab URL, any URL, or a local file.
Forge URLs ask whether to parse the repository tree, **watch growth** (sample
commits from first → last and morph the vessel through each tree snapshot), or
consume the webpage HTML.

Browser-side HOS alignment: job-capped concurrency, file/byte ceilings, and time-sliced yields so
large remote trees cannot freeze the renderer.

---

**[status-z.github.io/helloworldtree](https://status-z.github.io/helloworldtree/)**

<sub>the learning harness half lives at **[archetypal](https://github.com/STATUS-Z/archetypal)** — shape-keyed retrieval, cross-controller resumption. same intelligence, different body.</sub>

</div>
