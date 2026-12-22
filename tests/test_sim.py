"""Runs sim_checks.js, the checks of the game rules behind the play tab. Needs Node.js; skipped without it."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")


@unittest.skipUnless(NODE, "Node.js is not installed")
class SimTest(unittest.TestCase):
    def test_rules(self):
        run = subprocess.run([NODE, "tests/sim_checks.js"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", timeout=120)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)


if __name__ == "__main__":
    unittest.main()
