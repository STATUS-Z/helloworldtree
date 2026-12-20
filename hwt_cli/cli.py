"""`hwt dev` — a local API server on port 2024.

The option shape mirrors `langgraph dev`: `--host`, `--port`, `--no-reload`,
`--no-browser`, and `-c/--config`. The server is what the frontend's graph
diagram, state inspector, checkpoint slider, and interrupt handling all read
from.
"""

from __future__ import annotations

import sys
from pathlib import Path

import click

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 2024


@click.group()
def cli() -> None:
    """Hello World Tree tooling."""


@cli.command()
@click.option("--host", default=DEFAULT_HOST, show_default=True, help="Bind address.")
@click.option("--port", default=DEFAULT_PORT, show_default=True, type=int, help="Bind port.")
@click.option("--no-reload", is_flag=True, default=False, help="Disable autoreload.")
@click.option("--no-browser", is_flag=True, default=False, help="Do not open a browser.")
@click.option(
    "-c",
    "--config",
    default="hwt.json",
    show_default=True,
    help="Path to the config file.",
)
def dev(host: str, port: int, no_reload: bool, no_browser: bool, config: str) -> None:
    """Start the local vessel API server."""
    # Imported here so `hwt --help` works without uvicorn installed.
    try:
        import uvicorn
    except ImportError:
        click.echo(
            "hwt dev: uvicorn is required (pip install uvicorn fastapi)",
            err=True,
        )
        sys.exit(1)

    from hwt_cli.config import load

    cfg = load(config)
    if cfg.deadline_override:
        click.echo(
            f"hwt dev: tau_2_ms={cfg.tau_2_ms} overrides slice_ms={cfg.slice_ms}",
            err=True,
        )

    url = f"http://{host}:{port}"
    click.echo(f"hwt dev: serving {url} (config={config})")
    click.echo(f"hwt dev: studio {url}/studio")
    click.echo(f"hwt dev: tau_2={cfg.tau_2_ms}ms acc_0={cfg.acc_0} H={cfg.h}")

    uvicorn.run(
        "hwt_api.server:app",
        host=host,
        port=port,
        reload=not no_reload,
        log_level="info",
    )


@cli.command()
@click.option("--corpus", default=".", show_default=True, help="Directory to induce over.")
@click.option("--out", default="bundle.json", show_default=True, help="Bundle output path.")
@click.option("-c", "--config", default="hwt.json", show_default=True)
def build(corpus: str, out: str, config: str) -> None:
    """Assemble a live bundle from a corpus."""
    from hwt_analysis import bundle_build
    from hwt_cli.config import load

    cfg = load(config)
    click.echo(f"hwt build: corpus={corpus} tau_2={cfg.tau_2_ms}ms H={cfg.h}")
    bundle = bundle_build.build(
        corpus=corpus, tau_2_ms=cfg.tau_2_ms, h=cfg.h, acc_0=cfg.acc_0
    )

    import datetime

    bundle.setdefault("vessel", "hwt_analysis.bundle_build:build")
    bundle.setdefault(
        "generated_at",
        datetime.datetime.now(datetime.UTC).isoformat().replace("+00:00", "Z"),
    )
    bundle.setdefault("gate", [])
    bundle.setdefault("spans", bundle.get("t", {}).get("spans", []))

    path = bundle_build.write(bundle, Path(out))
    click.echo(f"hwt build: wrote {path} ({len(bundle.get('g', {}).get('v', []))} graph rows)")


@cli.command(name="run")
@click.option("--corpus", default=".", show_default=True)
@click.option("--tau-2-ms", default=None, type=int, help="Override the deadline.")
@click.option("-c", "--config", default="hwt.json", show_default=True)
def run_cmd(corpus: str, tau_2_ms: int | None, config: str) -> None:
    """Run the induction once and print the outcome."""
    from hwt_analysis import induction
    from hwt_cli.config import load

    cfg = load(config)
    tau = tau_2_ms if tau_2_ms is not None else cfg.effective_tau_2
    result = induction.run(corpus, tau_2_ms=tau)
    click.echo(
        f"hwt run: seen={result.files_seen} claimed={result.files_claimed} "
        f"misses={len(result.misses)} elapsed={result.elapsed_ms:.1f}ms"
    )
    if result.stopped_early:
        click.echo("hwt run: stopped at the slice budget; partial evidence retained")


def main(argv: list[str] | None = None) -> int:
    """Entry point used by the console script."""
    try:
        cli.main(args=argv, standalone_mode=False)
    except click.exceptions.ClickException as exc:
        exc.show()
        return exc.exit_code
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
