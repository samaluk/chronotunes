"""Check the browser source boundary before compiling the application."""

import hashlib
import os
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RUNTIME = Path("blood/web/blood-dom.min.js")
ALLOWED = {RUNTIME, Path("blood/web/youtube.js"), Path("blood/web/youtube.sample.js")}
SCRIPT_SUFFIXES = (".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".wasm")


def sources():
    if (ROOT / ".git").exists():
        files = subprocess.check_output(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=ROOT
        )
        return {Path(os.fsdecode(name)) for name in files.split(b"\0") if name}

    # Source archives have no index. Ignore only local build output.
    return {
        path.relative_to(ROOT)
        for path in ROOT.rglob("*")
        if path.is_file() and not path.is_relative_to(ROOT / "blood/build")
    }


class Source(unittest.TestCase):
    def test_browser_scripts(self):
        scripts = {p for p in sources() if p.name.lower().endswith(SCRIPT_SUFFIXES)}
        self.assertEqual(scripts, ALLOWED)
        for path in ALLOWED:
            self.assertTrue((ROOT / path).is_file() and not (ROOT / path).is_symlink(), str(path))

    def test_pinned_runtime(self):
        digest = hashlib.sha256((ROOT / RUNTIME).read_bytes()).hexdigest()
        self.assertEqual(digest, (ROOT / f"{RUNTIME}.sha256").read_text().strip())


if __name__ == "__main__":
    unittest.main()
