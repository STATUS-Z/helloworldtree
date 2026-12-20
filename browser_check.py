#!/usr/bin/env python3
"""Load the built page in a real headless browser and report what happened.

This is the check the manifest cannot do: a static audit can prove the panels
exist in source, but only a browser can prove they mount. The script:

  1. serves `docs/` over loopback (the demo path, not the live server),
  2. loads it in headless Chromium,
  3. captures every console message and page error,
  4. asserts the panels container is non-empty and the counter rendered,
  5. exits 1 on any console error.

Run: python3 browser_check.py [--headful]
"""

from __future__ import annotations

import argparse
import http.server
import json
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"

# The browser binary to drive. Chromium and Chrome both accept these flags.
CANDIDATES = ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable")

#: Must match `base` in vite.config.ts.
BASE_NAME = "helloworldtree"


def find_browser() -> str | None:
    for name in CANDIDATES:
        from shutil import which

        p = which(name)
        if p:
            return p
    return None


def serve(directory: Path) -> tuple[socketserver.TCPServer, int]:
    """Serve *directory* on an ephemeral loopback port."""

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(directory), **kw)

        def log_message(self, *a):  # silence the access log
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def run_browser(binary: str, url: str, headful: bool, timeout: int = 120) -> tuple[int, str, str]:
    """Load *url* headless, dump the DOM, return (rc, dom, stderr)."""
    with tempfile.TemporaryDirectory() as td:
        user_data = Path(td) / "profile"
        args = [
            binary,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--enable-logging=stderr",
            "--v=0",
            f"--user-data-dir={user_data}",
            "--virtual-time-budget=30000",
            "--dump-dom",
            url,
        ]
        if headful:
            args = [a for a in args if a not in ("--headless=new",)]

        try:
            proc = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            return 124, "", "browser timed out"

        return proc.returncode, proc.stdout, proc.stderr


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--headful", action="store_true")
    args = ap.parse_args(argv)

    if not DOCS.is_dir():
        print("missing docs/; run npm run build first", file=sys.stderr)
        return 1

    binary = find_browser()
    if binary is None:
        print(
            "no browser found (tried: " + ", ".join(CANDIDATES) + ")",
            file=sys.stderr,
        )
        return 1

    # Vite bakes `base: "/helloworldtree/"` into every asset URL, so the server
    # must expose the build at that prefix. A temp root holding a symlink named
    # for the base reproduces Pages exactly, without copying the build.
    root = Path(tempfile.mkdtemp(prefix="hwt-serve-"))
    link = root / BASE_NAME
    link.symlink_to(DOCS.resolve(), target_is_directory=True)
    httpd, port = serve(root)
    url = f"http://127.0.0.1:{port}/{BASE_NAME}/"
    try:
        return _check(binary, url, httpd, args.headful)
    finally:
        httpd.shutdown()
        # Chromium may still be flushing its profile; a teardown failure must not
        # mask the verdict, so it is ignored rather than raised.
        import shutil as _sh

        _sh.rmtree(root, ignore_errors=True)


def _check(binary: str, url: str, httpd, headful: bool) -> int:
    print(f"url: {url}")
    print(f"serving {DOCS} at {url}")
    print(f"browser: {binary}")

    try:
        rc, dom, stderr = run_browser(binary, url, headful)
    finally:
        httpd.shutdown()

    print(f"exit code: {rc}")

    # Console errors are the signal that the bundle did not parse or threw.
    errors = [
        line
        for line in stderr.splitlines()
        if "ERROR" in line or "Uncaught" in line or "SyntaxError" in line
    ]
    # Chromium is noisy about GPU and dbus on a headless box; those are not the
    # page's errors.
    # Chromium is noisy about services the page never touches: GPU, dbus, fonts,
    # and its own push-registration channel. None of those are the page's errors,
    # and treating them as failures would make this check permanently red.
    ignorable = (
        "gpu", "GPU", "dbus", "DBus", "vulkan", "Vulkan", "font", "Font",
        "sandbox", "Sandbox", "DevTools", "Failed to connect to the bus",
        "gcm", "GCM", "registration_request", "PHONE_REGISTRATION",
        "google_apis", "network_service", "cert_verifier",
    )
    errors = [e for e in errors if not any(i in e for i in ignorable)]

    checks: list[tuple[str, bool, str]] = []

    checks.append(("page loaded", bool(dom.strip()), f"{len(dom)} bytes of DOM"))

    checks.append(
        (
            "panels container present",
            'id="panels"' in dom,
            "id=panels in DOM" if 'id="panels"' in dom else "not in DOM",
        )
    )

    # A mounted panel has children; an empty aside does not.
    panels_idx = dom.find('id="panels"')
    mounted = False
    if panels_idx != -1:
        close = dom.find("</aside>", panels_idx)
        if close != -1:
            inner = dom[panels_idx:close]
            mounted = "class=\"panel\"" in inner or "class='panel'" in inner
    checks.append(
        (
            "panels mounted",
            mounted,
            "at least one .panel child" if mounted else "container empty",
        )
    )

    # The markers distinguish the two ways a mount can fail.
    load_state = "unknown"
    for marker in ('data-bundle-load="ok"', 'data-bundle-load="failed"'):
        if marker in dom:
            load_state = marker.split('"')[1]
    checks.append(
        (
            "bundle loaded",
            load_state == "ok",
            load_state,
        )
    )

    for needle, label in (
        ("runs__row", "run counter rendered"),
        ("banner--demo", "demo banner rendered"),
        ("row--demo", "demo evidence treatment"),
        ("row--refusal", "refusal evidence treatment"),
    ):
        checks.append((label, needle in dom, needle if needle in dom else "absent"))

    checks.append(
        (
            "no console errors",
            not errors,
            f"{len(errors)} error(s)" if errors else "clean",
        )
    )

    print("\nBROWSER CHECKS")
    print("-" * 68)
    failed = 0
    for name, ok, detail in checks:
        mark = "PASS" if ok else "FAIL"
        if not ok:
            failed += 1
        print(f"  {name:<32} {mark:<5} {detail}")

    if errors:
        print("\nconsole errors:", file=sys.stderr)
        for e in errors[:10]:
            print(f"  {e}", file=sys.stderr)

    print("-" * 68)
    print(f"{len(checks) - failed}/{len(checks)} pass")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
