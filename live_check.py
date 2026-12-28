#!/usr/bin/env python3
"""Prove live mode works: `hwt dev` running, the page reaches it, panels fill.

Live mode was unreachable through four stacked defects, each of which looked
fine on its own:

1. `hwt dev` bound port 2024; the page probed 8930-8933.
2. The page probed `/status`; the server had no such endpoint, so discovery
   always concluded "offline".
3. CORS allowed only `http://localhost:5173`, so the built page — served by
   anything else — could not read a response even when found.
4. Live mode fetched `/graph`, which flattens the graph quarter into
   `nodes`/`edges` and drops the rest, so the panels received four keys and
   rendered nothing.

Every one of those is invisible to a check that only loads the demo page. This
starts the real server, serves the real build on an ephemeral port, and asserts
`data-bundle-mode="live"` with panels mounted.

Exits 0 when live mode works, 1 when it does not, 2 when the harness cannot run
(no geckodriver, no host memory) so an un-runnable probe is never a page verdict.
"""

from __future__ import annotations

import json
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from http.server import SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def available_mb() -> int | None:
    try:
        with open("/proc/meminfo") as fh:
            for line in fh:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) // 1024
    except OSError:
        return None
    return None


def main() -> int:
    from shutil import which

    if which("geckodriver") is None or which("firefox") is None:
        print("gecko not installed — live mode NOT verified", file=sys.stderr)
        return 2
    avail = available_mb()
    if avail is not None and avail < 250:
        print(f"host memory exhausted ({avail} MB) — NOT verified", file=sys.stderr)
        return 2
    if not DOCS.is_dir():
        print("missing docs/; run npm run build first", file=sys.stderr)
        return 1

    # Start the real CLI rather than a stub, so a regression in `hwt dev` fails
    # here too.
    dev = subprocess.Popen(
        [sys.executable, "-m", "hwt_cli.cli", "dev", "--no-browser", "--no-reload"],
        cwd=str(ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    root = Path(tempfile.mkdtemp(prefix="hwt-live-"))
    (root / "helloworldtree").symlink_to(DOCS.resolve(), target_is_directory=True)

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(root), **kw)

        def log_message(self, *a):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    page_port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    gport = free_port()
    gd = subprocess.Popen(
        ["geckodriver", "--port", str(gport), "--log", "fatal"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    base = f"http://127.0.0.1:{gport}"
    session = None
    try:
        api_ready = False
        for _ in range(40):
            try:
                urllib.request.urlopen("http://127.0.0.1:2024/status", timeout=2)
                api_ready = True
                break
            except Exception:
                time.sleep(0.5)
        if not api_ready:
            # The API is the thing under test, so this is a real failure — but
            # only when the host had the memory to start it. Below the floor the
            # honest answer is "could not run", not "live mode is broken".
            now = available_mb()
            if now is not None and now < 150:
                print(f"host memory exhausted ({now} MB) — NOT verified", file=sys.stderr)
                return 2
            print("hwt dev did not answer /status on 127.0.0.1:2024", file=sys.stderr)
            return 1

        for _ in range(40):
            try:
                urllib.request.urlopen(base + "/status", timeout=2)
                break
            except Exception:
                time.sleep(0.25)
        else:
            print("geckodriver did not start", file=sys.stderr)
            return 2

        def post(path: str, body: dict, timeout: float = 120) -> dict:
            req = urllib.request.Request(
                base + path,
                data=json.dumps(body).encode(),
                headers={"Content-Type": "application/json"},
            )
            return json.load(urllib.request.urlopen(req, timeout=timeout))

        caps = {
            "capabilities": {
                "alwaysMatch": {
                    "browserName": "firefox",
                    "moz:firefoxOptions": {"args": ["-headless"]},
                }
            }
        }
        session = post("/session", caps, timeout=60)["value"]["sessionId"]

        # `localhost` rather than 127.0.0.1: `isLocalhost()` accepts both, and
        # the origin exercises the CORS regex rather than a literal allow-list.
        url = f"http://localhost:{page_port}/helloworldtree/"
        post(f"/session/{session}/url", {"url": url})
        time.sleep(10)

        probe = """return JSON.stringify({
          mode: document.documentElement.dataset.bundleMode,
          load: document.documentElement.dataset.bundleLoad,
          panels: document.querySelectorAll('#panels .panel').length
        })"""
        state = json.loads(
            post(f"/session/{session}/execute/sync", {"script": probe, "args": []})["value"]
        )

        # Selecting a checkpoint must read `/state/{run_id}` and show it. The
        # callback was an empty stub for a while: the endpoint worked, nothing
        # called it, and scrubbing the timeline changed only the label.
        #
        # In live mode the page asks the server first, so a rendered inspector is
        # evidence the `/state/{run_id}` call happened. It used to read the
        # bundle's inline copy first, which meant the endpoint was never exercised
        # in the one mode that needs it.
        move = """const s=document.querySelector('.checkpoints__slider');
          if(!s) return 'no slider';
          s.value='0'; s.dispatchEvent(new Event('input'));
          return 'moved';"""
        slider = post(f"/session/{session}/execute/sync", {"script": move, "args": []})[
            "value"
        ]
        time.sleep(3)
        inspector = post(
            f"/session/{session}/execute/sync",
            {
                "script": "return (document.querySelector('.state-inspector')||{}).textContent||''",
                "args": [],
            },
        )["value"]

        # The server answers `/state/{id}` for real ids. A 404 for a checkpoint
        # the bundle lists would mean the two disagree, which is worth failing on
        # rather than showing as an empty inspector.
        try:
            body = urllib.request.urlopen(
                "http://127.0.0.1:2024/state/1", timeout=5
            ).read()
            server_state = json.loads(body)
            endpoint_ok = "state" in server_state
        except Exception:
            endpoint_ok = False

        ok = (
            state.get("mode") == "live"
            and state.get("load") == "ok"
            and state.get("panels", 0) > 0
            and slider == "moved"
            and endpoint_ok
            and "state · run" in inspector
            and "no state recorded" not in inspector
            and "files_seen" in inspector
        )
        print("LIVE MODE")
        print("-" * 68)
        print(
            f"  {'PASS' if ok else 'FAIL':<5} mode={state.get('mode')} "
            f"load={state.get('load')} panels={state.get('panels')}"
        )
        print(f"  {'PASS' if endpoint_ok else 'FAIL':<5} /state/1 answered")
        has_value = "files_seen" in inspector and "no state recorded" not in inspector
        print(f"  {'PASS' if has_value else 'FAIL':<5} "
              f"inspector={inspector[:60] or 'empty'}")
        print("-" * 68)
        print("live mode reached" if ok else "live mode NOT reached")
        return 0 if ok else 1
    finally:
        if session:
            try:
                urllib.request.urlopen(
                    urllib.request.Request(f"{base}/session/{session}", method="DELETE"),
                    timeout=10,
                )
            except Exception:
                pass
        gd.terminate()
        try:
            gd.wait(timeout=10)
        except Exception:
            gd.kill()
        dev.terminate()
        try:
            dev.wait(timeout=10)
        except Exception:
            dev.kill()
        httpd.shutdown()
        import shutil as _sh

        _sh.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
