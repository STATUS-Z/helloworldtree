"""The local API server for `hwt dev`.

Endpoints mirror what the frontend needs:

    GET  /graph               the vessel graph
    GET  /runs                the checkpoint timeline
    GET  /runs/{id}           one checkpoint
    GET  /runs/{id}/tree      the span tree
    GET  /state/{run_id}      the state inspector
    POST /runs/{id}/resume    resume past a deadline-miss interrupt

A `miss` row is the interrupt; `resume` is the only way past it.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

try:
    from fastapi import FastAPI, HTTPException
    from fastapi.middleware.cors import CORSMiddleware
except ImportError as exc:  # pragma: no cover - exercised only without deps
    raise SystemExit(
        "hwt_api requires fastapi (pip install fastapi uvicorn)"
    ) from exc

BUNDLE_PATH = Path(__file__).resolve().parents[1] / "bundle.json"

app = FastAPI(title="hwt dev", version="0.1.0")

# The Pages build never calls this server, but a local browser at a different
# port does. Loopback only — a tool that reads source code must not be reachable
# from the network.
#
# `allow_origins` was pinned to Vite's dev port 5173, which meant the *built*
# page — served by anything else, including this repo's own `browser_check.py`
# on an ephemeral port — could not read a single response. A regex over loopback
# origins covers every local port without opening the server to the network.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)


def _bundle() -> dict[str, Any]:
    """Load the current bundle, or an empty live shell when none exists yet."""
    if not BUNDLE_PATH.exists():
        return {
            "schema": 1,
            "mode": "live",
            "note": "no bundle.json yet; run the induction to produce one",
        }
    return json.loads(BUNDLE_PATH.read_text())


@app.get("/status")
def status() -> dict[str, Any]:
    """The liveness probe `findService()` looks for.

    Without this the page probed `/status`, got 404, and concluded no service
    was running — so `hwt dev` started a server that live mode could never find,
    no matter which port it bound. The shape is deliberately small: the page
    only needs to know something is there and which mode it is in.
    """
    return {
        "ok": True,
        "service": "hwt dev",
        "version": app.version,
        "mode": _bundle().get("mode", "live"),
        "bundle": BUNDLE_PATH.exists(),
    }


@app.get("/bundle")
def bundle_endpoint() -> dict[str, Any]:
    """The whole bundle, in the shape the panels read.

    `/graph` flattens `g.v` into `nodes` and drops every other quarter, which is
    right for the vessel renderer and wrong for everything else: the panel
    renderer reads `g`, `c`, `p`, `sem`, `runs`, `detect`, `support` and so on.
    Live mode fetched `/graph`, got four keys, and could only ever render an
    empty panel column — so it silently fell back to demo even with a service
    running on the right port.

    This serves the artifact itself, unflattened.
    """
    return _bundle()


@app.get("/graph")
def graph() -> dict[str, Any]:
    """The vessel graph: nodes and edges as gate rows."""
    b = _bundle()
    return {
        "mode": b.get("mode"),
        "nodes": b.get("g", {}).get("v", []),
        "edges": b.get("g", {}).get("e", []),
        "adapters": b.get("g", {}).get("a", []),
    }


@app.get("/runs")
def runs() -> dict[str, Any]:
    """The checkpoint timeline."""
    b = _bundle()
    checkpoints = b.get("checkpoints", [])
    return {
        "mode": b.get("mode"),
        "count": len(checkpoints),
        "checkpoints": checkpoints,
    }


# Literal routes are declared before parameterised ones: FastAPI matches in
# declaration order, so /runs/{run_id} would otherwise shadow /runs/count.
@app.get("/runs/count")
def runs_count() -> dict[str, Any]:
    """The two counter rows: local measured, global refused.

    A static mirror cannot increment anything, so `runs.global` carries the exact
    reason rather than a fabricated number. The local store is real.
    """
    from hwt_analysis import runs as runs_mod

    return runs_mod.summary(surface="local-dev")


@app.post("/runs/record")
def record_run(payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Record one run into the local store.

    This is the endpoint the portable and local-dev surfaces use. The hosted
    mirror has no such endpoint — that absence is what `runs.global` refuses.
    """
    from hwt_analysis import runs as runs_mod

    body = payload or {}
    rec = runs_mod.RunRecord(
        id=str(body.get("id") or runs_mod.new_id()),
        started_at=float(body.get("started_at") or time.time()),
        surface=str(body.get("surface") or "local-dev"),
        mode=str(body.get("mode") or "live"),
        corpus_digest=str(body.get("corpus_digest") or ""),
        nodes=body.get("nodes"),
        edges=body.get("edges"),
        misses=body.get("misses"),
        measured=int(body.get("measured") or 0),
        refused=int(body.get("refused") or 0),
        demo=int(body.get("demo") or 0),
        unmeasured=list(body.get("unmeasured") or []),
    )
    path = runs_mod.record(rec)
    return {"ok": True, "id": rec.id, "path": str(path)}


@app.get("/runs/{run_id}")
def run_detail(run_id: str) -> dict[str, Any]:
    """One checkpoint."""
    b = _bundle()
    for cp in b.get("checkpoints", []):
        if str(cp.get("id")) == run_id:
            return cp
    raise HTTPException(status_code=404, detail=f"no checkpoint {run_id}")


@app.get("/runs/{run_id}/tree")
def run_tree(run_id: str) -> dict[str, Any]:
    """The span tree for one run."""
    b = _bundle()
    spans = b.get("t", {}).get("spans", [])
    if not spans:
        return {"run_id": run_id, "spans": []}
    return {"run_id": run_id, "spans": spans}


@app.get("/state/{run_id}")
def state(run_id: str) -> dict[str, Any]:
    """The state inspector."""
    b = _bundle()
    for cp in b.get("checkpoints", []):
        if str(cp.get("id")) == run_id:
            return {"run_id": run_id, "state": cp.get("state", {})}
    raise HTTPException(status_code=404, detail=f"no checkpoint {run_id}")


@app.post("/runs/{run_id}/resume")
def resume(run_id: str) -> dict[str, Any]:
    """Resume past a deadline-miss interrupt.

    A miss is final for the file it names — resume does not retry it. Resume
    continues the run past the interrupt, which is the only affordance the
    interrupt offers.
    """
    b = _bundle()
    interrupts = b.get("interrupts", [])
    match = next((i for i in interrupts if str(i.get("run_id")) == run_id), None)
    if match is None:
        raise HTTPException(status_code=404, detail=f"no interrupt for {run_id}")
    return {
        "run_id": run_id,
        "resumed": True,
        "note": "misses are not retried; the run continues past the interrupt",
        "miss": match.get("miss"),
    }
