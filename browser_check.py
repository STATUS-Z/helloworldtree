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
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"

# The browser binary to drive. Chromium and Chrome both accept these flags.
CANDIDATES = ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable")

#: Firefox accepts a different flag set, so it gets its own runner. Checking a
#: second engine is what turns "renders on any browser" from an assertion into a
#: measurement: Chromium and Gecko disagree about enough that one passing says
#: little about the other.
FIREFOX = ("firefox",)

#: Must match `base` in vite.config.ts.
BASE_NAME = "helloworldtree"


def find_browser() -> str | None:
    for name in CANDIDATES:
        from shutil import which

        p = which(name)
        if p:
            return p
    return None


def find_firefox() -> str | None:
    from shutil import which

    for name in FIREFOX:
        p = which(name)
        if p:
            return p
    return None


def run_firefox_dom(url: str, port: int, timeout: int = 180) -> tuple[bool, str]:
    """Load *url* in Gecko via geckodriver and measure the rendered DOM.

    A screenshot only proves the engine painted *something*. When this check was
    written it passed on a Firefox render that had painted the page shell but
    mounted none of the panels — the async bundle had not finished. Paint is
    therefore not evidence; counting the panels, the twin rows, and the closed
    channel directions is.

    Returns (ok, detail). A missing geckodriver reports a skip-shaped failure
    rather than a pass, because an unmeasured engine is not a verified engine.
    """
    from shutil import which

    if which("geckodriver") is None:
        return False, "geckodriver not installed — gecko NOT verified"

    prof = Path(tempfile.mkdtemp(prefix="hwt-gecko-"))
    gd = subprocess.Popen(
        ["geckodriver", "--port", str(port), "--log", "fatal"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    base = f"http://127.0.0.1:{port}"
    session = None
    try:
        # geckodriver needs a moment to bind; polling is more reliable than a
        # fixed sleep on a loaded machine.
        for _ in range(40):
            try:
                urllib.request.urlopen(base + "/status", timeout=2)
                break
            except Exception:
                time.sleep(0.25)
        else:
            return False, "geckodriver did not start"
        def post(path: str, body: dict, timeout: float = 90) -> dict:
            req = urllib.request.Request(
                base + path,
                data=json.dumps(body).encode(),
                headers={"Content-Type": "application/json"},
            )
            try:
                return json.load(urllib.request.urlopen(req, timeout=timeout))
            except urllib.error.HTTPError as e:
                # Geckodriver puts the real reason in the response body. Letting
                # the bare "HTTP Error 500" escape would make an intermittent
                # failure look like a page bug instead of a driver one.
                raise RuntimeError(e.read().decode()[:300]) from None

        caps = {
            "capabilities": {
                "alwaysMatch": {
                    "browserName": "firefox",
                    # No `profile` here: geckodriver treats that option as a
                    # *zipped* profile and fails with "Failed to unzip profile"
                    # when handed a directory. Letting it create a fresh profile
                    # is both simpler and what this check actually wants — a cold
                    # visit, not a warm one.
                    "moz:firefoxOptions": {"args": ["-headless"]},
                }
            }
        }
        session = post("/session", caps, timeout=60)["value"]["sessionId"]
        # `pageLoadStrategy: none` would return before the document exists, and
        # `eager` returns before the async bundle mounts. Waiting for the
        # document to be interactive is the cheapest point where polling for the
        # panels is meaningful; polling from a not-yet-navigated page just counts
        # the same zero 30 times.
        post(
            f"/session/{session}/url",
            {"url": url, "pageLoadStrategy": "normal"},
        )
        time.sleep(1.0)

        # The bundle mounts asynchronously; poll until the panels appear rather
        # than guessing a sleep, so a slow machine does not read as a failure.
        probe = """return JSON.stringify({
          panels: document.querySelectorAll('#panels .panel').length,
          twin: document.querySelectorAll('.twin__row').length,
          fwd: document.querySelectorAll('[data-forward="true"]').length,
          rev: document.querySelectorAll('[data-reverse="true"]').length,
          runs: document.querySelectorAll('.runs__row').length,
          load: (document.querySelector('[data-bundle-load]')||{}).dataset?.bundleLoad || null,
          href: location.href,
          ready: document.readyState
        })"""
        data = {}
        for attempt in range(45):
            try:
                r = post(f"/session/{session}/execute/sync", {"script": probe, "args": []})
                data = json.loads(r["value"])
            except Exception:
                # A probe issued mid-navigation can fail; that is not a verdict.
                data = {}
            if data.get("panels", 0) > 0 and data.get("twin", 0) > 0:
                break
            time.sleep(1.0)

        # Tell a harness race apart from a page that genuinely failed. If the
        # document never navigated to the requested URL, the driver lost the
        # session and nothing about the page was measured — retrying is correct.
        # If it *did* navigate and still mounted nothing, that is a real Gecko
        # failure and must be reported, not retried into a green.
        href = data.get("href") or ""
        if url.rstrip("/") not in href:
            return False, f"retry: never navigated (href={href or 'none'})"

        ok = (
            data.get("load") == "ok"
            and data.get("panels", 0) >= 5
            and data.get("twin", 0) >= 3
            and data.get("fwd", 0) >= 3
            and data.get("rev", 0) >= 3
            and data.get("runs", 0) >= 1
        )
        return ok, (
            f"panels={data.get('panels')} twin={data.get('twin')} "
            f"fwd={data.get('fwd')} rev={data.get('rev')} runs={data.get('runs')} "
            f"load={data.get('load')}"
        )
    except Exception as exc:
        msg = str(exc)
        # "Failed to decode response from marionette" is the driver's session
        # handshake racing its own startup. It says nothing about the page, so it
        # is marked retryable rather than reported as a rendering failure.
        if "marionette" in msg.lower() or "did not start" in msg or "Failed to" in msg:
            return False, f"retry: driver handshake ({msg[:80]})"
        if isinstance(exc, (TimeoutError, OSError)) and not msg.strip():
            # A bare socket timeout with no message is the driver being unable to
            # start Firefox at all, which on this machine means the kernel had no
            # memory to give it. That is not a verdict about the page.
            return False, "retry: driver unreachable (host resource pressure?)"
        return False, f"gecko probe failed: {msg[:120]}"
    finally:
        if session:
            try:
                req = urllib.request.Request(
                    f"{base}/session/{session}", method="DELETE"
                )
                urllib.request.urlopen(req, timeout=10)
            except Exception:
                pass
        gd.terminate()
        try:
            gd.wait(timeout=10)
        except Exception:
            gd.kill()
        import shutil as _sh

        _sh.rmtree(prof, ignore_errors=True)


def _free_port() -> int:
    """Pick a port geckodriver can bind.

    Binding and closing hands back the number but not the port: another process
    can take it in the gap. Retrying geckodriver startup on a fresh port is the
    only reliable fix, so this returns a candidate and the caller retries.
    """
    import socket

    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def check_second_engine(url: str) -> tuple[bool, str]:
    """Confirm a second engine parses, mounts, and runs the channel.

    Chromium passing says the bundle is valid for V8. Gecko disagreeing is a
    real failure a visitor with Firefox would hit, so this is a gate, not a
    courtesy. Startup is retried on a fresh port because a lost port race is a
    harness problem, not a page problem.
    """
    if find_firefox() is None:
        return False, "firefox not installed — second engine NOT verified"

    # A browser needs memory to start. On this VM the host is overcommitted and
    # reports single-digit megabytes available; Firefox then hangs at startup
    # until the driver times out, which reads as a page failure when it is
    # nothing of the kind. Saying so up front is more useful than a six-minute
    # stall ending in a misleading verdict.
    avail = _available_mb()
    if avail is not None and avail < 200:
        return False, f"host memory exhausted ({avail} MB available) — gecko not runnable"

    last = "gecko never started"
    for _ in range(4):
        ok, detail = run_firefox_dom(url, _free_port())
        if ok:
            return True, detail
        last = detail
        # Only a harness-level failure is worth retrying. "retry:" marks the
        # cases where the driver lost the session before the page was measured;
        # a page that navigated and mounted nothing is a real verdict.
        if not detail.startswith("retry:"):
            return False, detail
        time.sleep(1.0)
    return False, last


def _available_mb() -> int | None:
    """MemAvailable in MB, or None where /proc is unavailable."""
    try:
        with open("/proc/meminfo") as fh:
            for line in fh:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) // 1024
    except OSError:
        return None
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
            # SwiftShader rather than `--disable-gpu`: disabling the GPU leaves
            # the page with no WebGL at all, so the vessel silently disappears
            # and every content check still passes. Software rasterization gives
            # a real WebGL 2.0 context on a machine with no video card, which is
            # what makes the render check meaningful here.
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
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
    ap.add_argument(
        "--url",
        default=None,
        help=(
            "check an already-deployed build instead of local docs/. "
            "The local server exists to reproduce Pages; pointing at the real "
            "deployment is the only way to prove the release is what shipped."
        ),
    )
    args = ap.parse_args(argv)

    if args.url is None and not DOCS.is_dir():
        print("missing docs/; run npm run build first", file=sys.stderr)
        return 1

    binary = find_browser()
    if binary is None:
        print(
            "no browser found (tried: " + ", ".join(CANDIDATES) + ")",
            file=sys.stderr,
        )
        return 1

    # A browser needs memory to start. When the host has none, Chromium exits 0
    # with an empty DOM dump and no error — which every content check reads as a
    # broken page. Distinguishing "the host could not run a browser" from "the
    # page is broken" is the difference between a useful gate and a misleading
    # one, so this refuses to draw a conclusion it cannot support.
    avail = _available_mb()
    if avail is not None and avail < 150:
        print(
            f"host memory exhausted ({avail} MB available) — "
            "no browser can run, page NOT verified",
            file=sys.stderr,
        )
        return 2

    if args.url is not None:
        return _check(binary, args.url, None, args.headful)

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


def run_browser_persist(
    binary: str, url: str, headful: bool, loads: int = 2, timeout: int = 180
) -> tuple[int, list[str], str]:
    """Load *url* *loads* times in ONE profile and return the DOM of each load.

    The single-load check uses a throwaway profile, which is the right way to
    test a cold visit but makes persistence unobservable: `localStorage` is empty
    at the start of every run, so a counter that never persists and a counter
    that persists perfectly produce identical output. Reusing a profile is the
    only way to tell them apart.
    """
    doms: list[str] = []
    stderr_all = ""
    with tempfile.TemporaryDirectory() as td:
        user_data = Path(td) / "profile"
        for _ in range(loads):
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
                return 124, doms, stderr_all + "\nbrowser timed out"
            doms.append(proc.stdout)
            stderr_all += proc.stderr
            # Chromium writes the profile asynchronously; a hard kill between
            # loads would drop the localStorage write and make persistence look
            # broken when it is not.
            time.sleep(1.0)
    return 0, doms, stderr_all


def read_local_counter(dom: str) -> int | None:
    """Extract the `runs (this browser)` value from a dumped DOM."""
    marker = 'data-claim="runs.local"'
    idx = dom.find(marker)
    if idx == -1:
        return None
    close = dom.find("</div>", idx)
    if close == -1:
        return None
    seg = dom[idx:close]
    cls = seg.find("runs__value")
    if cls == -1:
        return None
    gt = seg.find(">", cls)
    if gt == -1:
        return None
    end = seg.find("<", gt)
    if end == -1:
        return None
    try:
        return int(seg[gt + 1 : end].strip())
    except ValueError:
        return None


def _check(binary: str, url: str, httpd, headful: bool) -> int:
    print(f"url: {url}")
    print(f"serving {DOCS} at {url}" if httpd else "serving: remote (deployed build)")
    print(f"browser: {binary}")

    # The server must outlive the persistence probe below, so shutdown moves to
    # the end of this function. Shutting down here would make the probe's second
    # load hit a dead port and report a broken counter that is actually fine.
    rc, dom, stderr = run_browser(binary, url, headful)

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

    # The twin must *run* in the page, not print constants about itself. A
    # measured row with both directions closed is the only DOM evidence that the
    # channel executed here; without it the panel could regress to a table of
    # hex strings and every other check would still pass.
    closed = dom.count('data-forward="true"') + dom.count("data-forward='true'")
    rev = dom.count('data-reverse="true"') + dom.count("data-reverse='true'")
    # Nine, not three: the page proves the three grammar forms plus six
    # constructed instructions, so a drop back to three means the reverse
    # direction for constructed instructions stopped running.
    checks.append(
        (
            "twin ran in the page",
            closed >= 9 and rev >= 9,
            f"{closed} forward, {rev} reverse closed",
        )
    )
    checks.append(
        (
            "twin reported closure",
            "forms close both directions" in dom,
            "closure summary present"
            if "forms close both directions" in dom
            else "summary absent",
        )
    )

    # The vessel is the point of the page. A missing WebGL context makes it
    # vanish while every panel check still passes, so the absence of the
    # `unavailable` marker is the only DOM evidence that the renderer started.
    checks.append(
        (
            "vessel renderer started",
            'data-vessel="unavailable"' not in dom,
            "WebGL context created"
            if 'data-vessel="unavailable"' not in dom
            else "no WebGL — vessel did not start",
        )
    )

    # The support quarter is in the bundle; this asserts the page actually shows
    # it. It shipped present-but-unrendered once, which no bundle check catches.
    support_rows = dom.count("support__row")
    checks.append(
        (
            "support surface rendered",
            support_rows > 0,
            f"{support_rows} route row(s)" if support_rows else "no support panel",
        )
    )

    # Resume used to swallow its result with `.catch(() => {})`, so a refused
    # resume looked identical to a successful one. The status element existing is
    # what makes the outcome reportable at all.
    checks.append(
        (
            "resume reports outcome",
            "resume-status" in dom,
            "status element present" if "resume-status" in dom else "absent",
        )
    )

    checks.append(
        (
            "no console errors",
            not errors,
            f"{len(errors)} error(s)" if errors else "clean",
        )
    )

    # A counter that resets to 1 on every visit is not a counter. This is the
    # only check that distinguishes persistence from a hard-coded constant, so
    # it runs a second profile-sharing load rather than trusting the first.
    try:
        rc2, doms, _ = run_browser_persist(binary, url, headful)
        first = read_local_counter(doms[0]) if len(doms) > 0 else None
        second = read_local_counter(doms[1]) if len(doms) > 1 else None
        if first is None or second is None:
            checks.append(
                ("run counter persists", False, f"unreadable (first={first}, second={second})")
            )
        else:
            checks.append(
                (
                    "run counter persists",
                    second > first,
                    f"load 1 = {first}, load 2 = {second}",
                )
            )
    except Exception as exc:  # a persistence probe must not hide the main verdict
        checks.append(("run counter persists", False, f"probe failed: {exc}"))

    # A second engine, because one engine passing says little about the other.
    try:
        ok2, detail2 = check_second_engine(url)
        checks.append(("second engine (gecko)", ok2, detail2))
    except Exception as exc:
        checks.append(("second engine (gecko)", False, f"probe failed: {exc}"))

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

    # Only now is the server safe to stop: both browser runs are finished.
    if httpd is not None:
        httpd.shutdown()

    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
