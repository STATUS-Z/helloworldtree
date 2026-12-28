#!/usr/bin/env python3
"""Prove the preset buttons actually feed a repository.

Every other check looks at the page as it loads. The presets are the one
interaction where the page does real work — list a repository, fetch its files,
build a vessel — and none of that runs until a button is clicked. It is also the
path that broke twice (a modal waiting for input, then four feeds starving the
main thread), so it is worth a check of its own.

Drives Gecko through geckodriver because it can read the status line after a
click; Chromium's `--dump-dom` cannot interact. Skips with exit 2 when no driver
or no host memory, so an un-runnable harness is never reported as a page failure.

Exits 0 when the click reaches a `live · <repo>` status, 1 when it does not.
"""

from __future__ import annotations

import json
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"

#: Which preset to click, by the substring in its URL, and how long to wait.
#: `darkfiniyn` is small and exercises the baked-index path; `linux` is the large
#: repository that proves the 48-file cap and the API-resolved index both work.
PRESETS = (("darkfiniyn", 120), ("torvalds", 200))


def serve(directory: Path) -> tuple[socketserver.TCPServer, int]:
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(directory), **kw)

        def log_message(self, *a):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, port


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
        print("gecko not installed — preset feed NOT verified", file=sys.stderr)
        return 2
    avail = available_mb()
    if avail is not None and avail < 200:
        print(f"host memory exhausted ({avail} MB) — NOT verified", file=sys.stderr)
        return 2
    if not DOCS.is_dir():
        print("missing docs/; run npm run build first", file=sys.stderr)
        return 1

    # Serve under Vite's base prefix, the same way Pages does.
    root = Path(tempfile.mkdtemp(prefix="hwt-preset-"))
    (root / "helloworldtree").symlink_to(DOCS.resolve(), target_is_directory=True)
    httpd, port = serve(root)
    url = f"http://127.0.0.1:{port}/helloworldtree/"

    import socket

    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    gport = s.getsockname()[1]
    s.close()
    gd = subprocess.Popen(
        ["geckodriver", "--port", str(gport), "--log", "fatal"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    base = f"http://127.0.0.1:{gport}"
    session = None
    failed = 0
    try:
        for _ in range(40):
            try:
                urllib.request.urlopen(base + "/status", timeout=2)
                break
            except Exception:
                time.sleep(0.25)
        else:
            print("geckodriver did not start", file=sys.stderr)
            return 2

        def post(path: str, body: dict, timeout: float = 240) -> dict:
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

        print("PRESET FEED")
        print("-" * 68)

        for needle, budget in PRESETS:
            post(f"/session/{session}/url", {"url": url})
            time.sleep(5)
            click = (
                "const b=[...document.querySelectorAll('[data-preset]')]"
                f".find(x=>(x.dataset.preset||'').includes('{needle}'));"
                "if(!b) return 'missing'; b.click(); return 'clicked';"
            )
            got = post(
                f"/session/{session}/execute/sync", {"script": click, "args": []}
            )["value"]
            if got != "clicked":
                print(f"  {needle:<12} FAIL  button not found")
                failed += 1
                continue

            status_js = "return document.getElementById('status').textContent"
            final = ""
            for _ in range(budget // 3):
                time.sleep(3)
                final = post(
                    f"/session/{session}/execute/sync",
                    {"script": status_js, "args": []},
                )["value"]
                if "live ·" in final or "unavailable" in final:
                    break
            ok = "live ·" in final
            if not ok:
                failed += 1
            print(f"  {needle:<12} {'PASS' if ok else 'FAIL':<5} {final[:70]}")

        print("-" * 68)
        print(f"{len(PRESETS) - failed}/{len(PRESETS)} presets fed")
        return 1 if failed else 0
    finally:
        if session:
            try:
                urllib.request.urlopen(
                    urllib.request.Request(
                        f"{base}/session/{session}", method="DELETE"
                    ),
                    timeout=10,
                )
            except Exception:
                pass
        gd.terminate()
        try:
            gd.wait(timeout=10)
        except Exception:
            gd.kill()
        httpd.shutdown()
        import shutil as _sh

        _sh.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
