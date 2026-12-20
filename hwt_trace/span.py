"""A minimal span system, modeled on `@traceable` and `wrap_openai`.

No LangSmith account, no network upload. The span tree serializes into the
bundle and is served at `GET /runs/{id}/tree`.

The parent link uses a `contextvars.ContextVar`, mirroring LangSmith's
`_PARENT_RUN_TREE_REF` / `get_current_run_tree` / `set_tracing_parent` pattern,
so nesting works across `async` boundaries and threads without passing a parent
argument through every call.
"""

from __future__ import annotations

import contextvars
import functools
import time
import uuid
from dataclasses import asdict, dataclass, field
from typing import Any, Callable

from enum import Enum


class RunType(str, Enum):
    """The span types the tree admits. Closed, like the node kinds."""

    REGISTRY = "registry"
    ADAPTER = "adapter"
    FILE = "file"
    DETECT = "detect"
    RECONSTRUCT = "reconstruct"
    ATTRACTOR = "attractor"
    BUNDLE = "bundle"
    PYO3 = "pyo3"
    TOOL = "tool"
    CHAIN = "chain"


#: The current parent span id, or None at the root.
_current_parent: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "hwt_current_parent", default=None
)

#: Every span finalized in this process, in completion order.
_spans: list["Span"] = []


@dataclass
class Span:
    id: str
    parent_id: str | None
    name: str
    run_type: str
    start_ms: float
    end_ms: float | None = None
    inputs: dict[str, Any] = field(default_factory=dict)
    outputs: dict[str, Any] = field(default_factory=dict)
    error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def get_current_parent() -> str | None:
    """The parent span id for a span opened right now."""
    return _current_parent.get()


def set_parent(span_id: str | None) -> contextvars.Token:
    """Set the current parent, returning a token for `reset_parent`."""
    return _current_parent.set(span_id)


def reset_parent(token: contextvars.Token) -> None:
    _current_parent.reset(token)


def _now_ms() -> float:
    return time.perf_counter() * 1000.0


def span(name: str, run_type: str = "chain") -> Callable:
    """Decorator that captures inputs, outputs, timing, and errors.

    The span nests under whatever span is current when the call begins, so a
    decorated adapter called from a decorated registry produces a tree.
    """

    def decorator(fn: Callable) -> Callable:
        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            span_id = uuid.uuid4().hex[:12]
            parent = _current_parent.get()
            rec = Span(
                id=span_id,
                parent_id=parent,
                name=name,
                run_type=run_type,
                start_ms=_now_ms(),
                inputs={"args": _safe(args), "kwargs": _safe(kwargs)},
            )
            token = _current_parent.set(span_id)
            try:
                result = fn(*args, **kwargs)
                rec.outputs = {"result": _safe(result)}
                return result
            except Exception as exc:
                rec.error = f"{type(exc).__name__}: {exc}"
                raise
            finally:
                rec.end_ms = _now_ms()
                _spans.append(rec)
                _current_parent.reset(token)

        return wrapper

    return decorator


def _safe(value: Any) -> Any:
    """A JSON-safe, size-bounded view of an argument.

    Large payloads are truncated rather than dropped: a span that hides what it
    was called with is not evidence.
    """
    try:
        if isinstance(value, (str, int, float, bool)) or value is None:
            s = value
            if isinstance(s, str) and len(s) > 200:
                return s[:200] + "…"
            return s
        if isinstance(value, (list, tuple)):
            return [_safe(v) for v in list(value)[:8]]
        if isinstance(value, dict):
            return {str(k): _safe(v) for k, v in list(value.items())[:8]}
        return repr(value)[:200]
    except Exception:
        return "<unserializable>"


def wrap_adapter(adapter: Any) -> Any:
    """Auto-log every adapter call as a nested span, without editing it.

    Mirrors `wrap_openai`: the adapter object is returned with its `extract`
    (and `probe`, when present) wrapped, so a caller keeps using it unchanged.
    """
    if hasattr(adapter, "extract") and callable(adapter.extract):
        adapter.extract = span(f"adapter.{getattr(adapter, 'id', 'anon')}.extract")(adapter.extract)
    if hasattr(adapter, "probe") and callable(adapter.probe):
        adapter.probe = span(f"adapter.{getattr(adapter, 'id', 'anon')}.probe")(adapter.probe)
    return adapter


def wrap_registry(registry: Any) -> Any:
    """Wrap a registry's `run` as the parent span."""
    if hasattr(registry, "run") and callable(registry.run):
        registry.run = span("registry.run", run_type="chain")(registry.run)
    return registry


def wrap_pyo3_call(name: str, fn: Callable) -> Callable:
    """Wrap a PyO3 call in a span.

    The Rust side cannot emit Python spans, so the boundary is timed here. This
    is what makes a Rust call visible in the same tree as the Python work that
    invoked it.
    """

    @functools.wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        span_id = uuid.uuid4().hex[:12]
        parent = _current_parent.get()
        rec = Span(
            id=span_id,
            parent_id=parent,
            name=name,
            run_type=RunType.PYO3.value,
            start_ms=_now_ms(),
            inputs={"args": _safe(args), "kwargs": _safe(kwargs)},
        )
        token = _current_parent.set(span_id)
        try:
            result = fn(*args, **kwargs)
            rec.outputs = {"result": _safe(result)}
            return result
        except Exception as exc:
            rec.error = f"{type(exc).__name__}: {exc}"
            raise
        finally:
            rec.end_ms = _now_ms()
            _spans.append(rec)
            _current_parent.reset(token)

    return wrapper


def span_async(name: str, run_type: RunType | str = RunType.CHAIN) -> Callable:
    """An async-aware span.

    `contextvars` are copied per task, so the parent link survives an `await`
    without being shared across concurrently running tasks.
    """
    rt = run_type.value if isinstance(run_type, RunType) else run_type

    def decorator(fn: Callable) -> Callable:
        @functools.wraps(fn)
        async def wrapper(*args: Any, **kwargs: Any) -> Any:
            span_id = uuid.uuid4().hex[:12]
            parent = _current_parent.get()
            rec = Span(
                id=span_id,
                parent_id=parent,
                name=name,
                run_type=rt,
                start_ms=_now_ms(),
                inputs={"args": _safe(args), "kwargs": _safe(kwargs)},
            )
            token = _current_parent.set(span_id)
            try:
                result = await fn(*args, **kwargs)
                rec.outputs = {"result": _safe(result)}
                return result
            except Exception as exc:
                rec.error = f"{type(exc).__name__}: {exc}"
                raise
            finally:
                rec.end_ms = _now_ms()
                _spans.append(rec)
                _current_parent.reset(token)

        return wrapper

    return decorator


def collected() -> list[dict[str, Any]]:
    """Every finalized span as a dict, for bundling."""
    return [s.to_dict() for s in _spans]


def clear() -> None:
    """Reset the collector. Used between runs so a bundle holds one run."""
    _spans.clear()
    _current_parent.set(None)
