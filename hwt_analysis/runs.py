"""The run counter: how many times this vessel has been run.

Two counters, and the distinction is the whole point:

- **`runs.local`** — measured. The count for this browser or this machine, read
  from `localStorage` in the page and from `~/.hwt/runs/` on the host. It is a
  real number because the storage really exists and really persists.

- **`runs.global`** — refused. A static GitHub Pages site cannot write to its own
  hosting. There is no server to increment, no database, no writable endpoint.
  Reporting a number here would be inventing a measurement, so the row carries
  the exact reason instead.

The local store is what makes the counter useful for training and verification:
every run writes a record under `~/.hwt/runs/`, and those records are the corpus
a later induction can read. A hosted mirror cannot contribute to that store
directly — but it can export its `localStorage` count, and the operator can merge
it, which is honest because a human performed the transfer.
"""

from __future__ import annotations

import json
import os
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

#: The refusal for a global counter on static hosting. Named, not blank.
GLOBAL_REFUSAL = (
    "runs.global: static hosting cannot write its own counter; "
    "no writable endpoint exists on GitHub Pages"
)

#: Where local run records live. Overridable for tests and for a portable copy.
RUNS_DIR_ENV = "HWT_RUNS_DIR"


def runs_dir() -> Path:
    """The local run store, honouring `HWT_RUNS_DIR`."""
    override = os.environ.get(RUNS_DIR_ENV)
    if override:
        return Path(override)
    return Path.home() / ".hwt" / "runs"


@dataclass
class RunRecord:
    """One run, as recorded for later induction."""

    id: str
    started_at: float
    #: Which surface produced the run: "portable", "local-dev", or "hosted".
    surface: str
    #: The bundle mode the run used.
    mode: str
    #: A digest of the corpus, so a record can be matched to its input.
    corpus_digest: str = ""
    #: Free-form outcome counts, all measured or absent.
    nodes: int | None = None
    edges: int | None = None
    misses: int | None = None
    #: The evidence states the bundle carried, as counts.
    measured: int = 0
    refused: int = 0
    demo: int = 0
    #: Anything the run could not measure, by name.
    unmeasured: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _record_path(run_id: str) -> Path:
    return runs_dir() / f"{run_id}.json"


def record(rec: RunRecord) -> Path:
    """Append a run record. Returns the path written."""
    d = runs_dir()
    d.mkdir(parents=True, exist_ok=True)
    p = _record_path(rec.id)
    p.write_text(json.dumps(rec.to_dict(), indent=2))
    return p


def load_all() -> list[RunRecord]:
    """Every recorded run, oldest first. Skips unreadable files rather than failing."""
    d = runs_dir()
    if not d.is_dir():
        return []
    out: list[RunRecord] = []
    for p in sorted(d.glob("*.json")):
        try:
            data = json.loads(p.read_text())
            out.append(RunRecord(**data))
        except (OSError, json.JSONDecodeError, TypeError):
            continue
    out.sort(key=lambda r: r.started_at)
    return out


def new_id() -> str:
    """A sortable id: millisecond timestamp plus a short suffix."""
    return f"{int(time.time() * 1000):013d}-{os.getpid() % 1000:03d}"


def rows(surface: str = "local-dev") -> list[dict[str, Any]]:
    """The two counter rows, as gate rows.

    `runs.local` is measured from the store. `runs.global` is refused with the
    exact reason, unless a merged export is present — in which case it is still
    labelled by how it arrived, because a human transfer is not a live count.
    """
    recorded = load_all()
    local = float(len(recorded))

    out: list[dict[str, Any]] = [
        {
            "claim": "runs.local",
            "value": local,
            "evidence": "measured",
            "reason": None,
        }
    ]

    # Accept both names. The page downloads `hwt-runs-export.json`; older notes
    # and hand-made files use `runs-export.json`. Requiring a rename would make
    # the documented transfer silently fail — the merge would never fire and
    # `runs.global.source` would never appear, which is exactly the bug this
    # covers.
    for name in ("hwt-runs-export.json", "runs-export.json"):
        exported = runs_dir().parent / name
        if not exported.exists():
            continue
        try:
            data = json.loads(exported.read_text())
            count = data.get("hosted_runs")
            if isinstance(count, int) and count >= 0:
                out.append(
                    {
                        "claim": "runs.global",
                        "value": float(count),
                        "evidence": "measured",
                        "reason": None,
                    }
                )
                out.append(
                    {
                        "claim": "runs.global.source",
                        "value": None,
                        "evidence": "refusal",
                        "reason": (
                            "runs.global.source: merged from a manual export, "
                            "not a live count; the transfer was performed by a human"
                        ),
                    }
                )
                return out
        except (OSError, json.JSONDecodeError):
            pass

    out.append(
        {
            "claim": "runs.global",
            "value": None,
            "evidence": "refusal",
            "reason": GLOBAL_REFUSAL,
        }
    )
    return out


def summary(surface: str = "local-dev") -> dict[str, Any]:
    """The counter panel's payload."""
    recorded = load_all()
    return {
        "surface": surface,
        "local": len(recorded),
        "rows": rows(surface),
        "store": str(runs_dir()),
        "oldest": recorded[0].started_at if recorded else None,
        "newest": recorded[-1].started_at if recorded else None,
    }
