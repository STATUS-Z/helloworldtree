#!/usr/bin/env python3
"""Bake the preset repositories' file lists into the build.

The hosted page has three ways to read a repository, and two of them are not
available to a browser:

- `api.github.com` — 60 requests an hour **per IP**, shared with every other
  visitor behind that address. Once spent it answers 403 for the rest of the
  hour. Measured: `core: 0/60` during this work, which made every preset fail.
- `codeload.github.com` — sends `access-control-allow-origin:
  https://render.githubusercontent.com`, so a browser cannot read it at all.
- `raw.githubusercontent.com` — `access-control-allow-origin: *`, so the page
  *can* fetch file contents, but it cannot list them.

That last point is the crux: the page can read any file it knows the path of,
and cannot discover paths without the API. So the paths are baked here, at build
time, from the local checkouts — where the repositories already exist and no
quota applies. The page then fetches contents from `raw.githubusercontent.com`,
which has no such limit, and falls back to the API only for repositories it has
no baked index for.

The index is a *path list*, not content: it says which files to read, and every
byte still comes from the network at view time, so the page cannot show a stale
tree and call it live.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "public" / "assets" / "preset-index.json"

#: repo -> local checkout. The checkout is only read for its file list.
SOURCES = {
    "STATUS-Z/helloworldtree": Path("/home/zanta/Work/helloworldtree"),
    "STATUS-Z/omarchy-fit": Path("/home/zanta/Work/omarchy-fit-delta"),
    "STATUS-Z/darkfiniyn": Path("/home/zanta/Work/darkfinity"),
    "morluto/rea": Path("/home/zanta/Work/rea-src"),
}

#: Extensions the vessel can actually ingest. Mirrors `LANG_BY_EXT` in
#: `src/extract.ts`; a path outside this set is never fetched, so listing it
#: would only waste a request.
EXTENSIONS = {
    ".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
    ".rs", ".go", ".c", ".h", ".cc", ".cpp", ".hpp",
    ".java", ".kt", ".rb", ".sh", ".lua", ".zig",
    ".md", ".toml", ".yaml", ".yml", ".json",
}

#: Vendor noise the page skips anyway.
SKIP = ("node_modules/", "dist/", "docs/assets/", "vendor/", ".git/", "target/")

#: Per-repository file ceiling. The page's job cap is 48 files and 96 kB of
#: text; listing more than this would only be discarded after the fetch.
MAX_FILES = 400


def tracked_files(repo: Path) -> list[str]:
    """Paths tracked by git, so untracked build output is never listed."""
    out = subprocess.run(
        ["git", "-C", str(repo), "ls-files"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return [line for line in out.splitlines() if line]


def default_branch(repo: Path) -> str:
    """The branch the remote actually serves, not an assumption."""
    try:
        head = subprocess.run(
            ["git", "-C", str(repo), "rev-parse", "--abbrev-ref", "HEAD"],
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
        if head and head != "HEAD":
            return head
    except subprocess.CalledProcessError:
        pass
    return "main"


def main() -> int:
    index: dict[str, dict[str, object]] = {}
    for repo, path in SOURCES.items():
        if not path.is_dir():
            print(f"skip {repo}: {path} not present", file=sys.stderr)
            continue
        files = [
            f
            for f in tracked_files(path)
            if Path(f).suffix.lower() in EXTENSIONS and not any(s in f for s in SKIP)
        ]
        # Smallest first, so a truncated fetch still gets whole small files
        # rather than the first 96 kB of one large one.
        files.sort(key=lambda f: (path / f).stat().st_size)
        kept = files[:MAX_FILES]
        index[repo] = {
            "branch": default_branch(path),
            "files": kept,
            "total": len(files),
        }
        print(f"{repo}: {len(kept)} of {len(files)} files (branch {index[repo]['branch']})")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(index, indent=2) + "\n")
    print(f"wrote {OUT.relative_to(ROOT)}: {len(index)} repositories")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
