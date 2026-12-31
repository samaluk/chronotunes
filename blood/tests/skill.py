"""Exercise the skill gate without installing a compiler."""

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


class Skill(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        scripts = root / "blood/scripts"
        scripts.mkdir(parents=True)
        config = root / "blood/toolchain/mise.toml"
        config.parent.mkdir()
        config.write_text('[tools]\n"github:anomalyco/blood" = "v1.0.0"\n')
        self.command = shutil.copy(Path(__file__).parents[1] / "scripts/sync-skill", scripts)
        self.skill = root / ".agents/skills/blood"
        self.skill.mkdir(parents=True)
        (self.skill / ".version").write_text("1.0.0\n")
        self.release = root / "release/share/skill"
        self.toolchain = scripts / "toolchain"
        self.install(False)

    def install(self, installed):
        tool = {
            "version": "1.0.0",
            "installed": installed,
            "install_path": str(self.release.parents[1]),
        }
        self.toolchain.write_text(f"""#!/bin/sh
if [ "$1" = ls ]; then echo '{json.dumps([tool])}'; fi
""")
        self.toolchain.chmod(0o755)

    def check(self, expected):
        result = subprocess.run(
            [self.command, "--check"], check=False, capture_output=True, text=True
        )
        self.assertEqual(result.returncode, expected, result.stderr)
        if expected:
            self.assertIn("blood/scripts/sync-skill", result.stderr)

    def test_without_compiler(self):
        self.check(0)
        (self.skill / ".version").write_text("0.9.0\n")
        self.check(1)

    def test_sync_replaces_stale_tree_and_checks_contents(self):
        self.install(True)
        self.release.mkdir(parents=True)
        (self.release / ".version").write_text("1.0.0\n")
        (self.release / "std.sig").write_text("signature")
        (self.skill / "old").touch()
        self.check(1)
        subprocess.run([self.command], check=True)
        self.check(0)
        (self.skill / "std.sig").write_text("changed")
        self.check(1)


if __name__ == "__main__":
    unittest.main()
