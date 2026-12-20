"""Config loading for hwt dev.

`hwt.json` is the analog of `langgraph.json`: it names the vessels, the HOS
envelope, and the deadline. When `tau_2_ms` and `slice_ms` disagree, `tau_2_ms`
wins and a gate row records the override rather than silently picking one.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DEFAULT_CONFIG = "hwt.json"


@dataclass
class HwtConfig:
    """The resolved configuration."""

    vessels: list[str] = field(default_factory=list)
    tau_2_ms: int = 12
    acc_0: float = 0.5
    h: int = 48
    slice_ms: int = 12
    #: Set when `tau_2_ms` and `slice_ms` disagreed at load time.
    deadline_override: bool = False
    raw: dict[str, Any] = field(default_factory=dict)

    @property
    def effective_tau_2(self) -> int:
        """`tau_2_ms` always wins; that is the hard deadline."""
        return self.tau_2_ms


def _coerce_int(value: Any, fallback: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return fallback
    return n if n > 0 else fallback


def load(path: str | Path = DEFAULT_CONFIG) -> HwtConfig:
    """Load a config file, or return defaults when it does not exist.

    A missing config is not an error: `hwt dev` must start in a bare checkout so
    the vessel can be inspected before anything is configured.
    """
    p = Path(path)
    if not p.exists():
        return HwtConfig()

    data = json.loads(p.read_text())
    hos = data.get("hos", {}) or {}

    slice_ms = _coerce_int(hos.get("slice_ms"), 12)
    tau_2_ms = _coerce_int(data.get("tau_2_ms"), slice_ms)
    override = tau_2_ms != slice_ms

    return HwtConfig(
        vessels=list(data.get("vessels", []) or []),
        tau_2_ms=tau_2_ms,
        acc_0=float(data.get("acc_0", 0.5)),
        h=_coerce_int(data.get("H"), 48),
        slice_ms=slice_ms,
        deadline_override=override,
        raw=data,
    )
