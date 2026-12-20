# The demo bundle

`docs/assets/demo-bundle.json` is a committed, maximal example of the evolved
bundle shape. It exists so the live site shows the **target design** rather than
a stale screenshot of the skeleton.

## What it is for

Preview of the target shape. It is not a measurement of anything.

## The rule

The demo bundle contains only `Refusal` and `Demo` rows. It never contains a
`Measured` row. The live `hwt dev` bundle contains only `Measured` and
`Refusal` rows and never a `Demo` row. Same schema, disjoint populations.

- **Refusals are real.** The v-power refusal, the missing-provider refusal, and
  the SLEIGH refusal name the exact missing analog. They are the same strings the
  live vessel emits.
- **Demo rows are labeled.** Every demo row is rendered hatched and watermarked
  `demo`, and the banner is persistent and not dismissible:
  “Design preview — measurements shown are examples; refusals are real.”
- **No fabricated measurement.** If a number is in the demo bundle, it is there
  to show the *shape* of the panel, not to claim a result.

## Why a committed file

The Pages build has no server. Fetching a live bundle from a loopback service at
build time would either fail the build or bake a stale copy. A committed demo
bundle is honest: it is a design artifact, labeled as one, and it cannot drift
from the schema because `verify_full.py` checks it.

## The checks

`verify_full.py` enforces four rows against this file:

| Row | What it proves |
|---|---|
| `demo.no_fake_measurements` | no row has `evidence: "measured"` |
| `demo.refusals_honest` | every refusal carries a non-empty reason |
| `demo.banner_present` | the banner string is present and correct |
| `demo.mode_isolation` | a demo bundle has no measured rows; a live bundle has no demo rows |

Plus `demo.loopback_not_on_public`: the demo bundle contains no `127.0.0.1` or
`localhost` reference, so the Pages build cannot call the local server.

## Hostname behaviour

| Host | Behaviour |
|---|---|
| `localhost`, `127.0.0.1` | tries `http://127.0.0.1:2024`, falls back to the demo bundle with the banner |
| every other host | loads the demo bundle with the banner |

The live attempt is bounded at 1.2 s so a missing server cannot hang the page.
