"""Runs sim_checks.js and map_checks.js, the checks of the rules and of the map behind the play tab.

Needs Node.js; skipped without it."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")


@unittest.skipUnless(NODE, "Node.js is not installed")
class SimTest(unittest.TestCase):
    def run_checks(self, name):
        run = subprocess.run([NODE, f"tests/{name}"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", timeout=120)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)

    def test_rules(self):
        self.run_checks("sim_checks.js")

    def test_map(self):
        self.run_checks("map_checks.js")


if __name__ == "__main__":
    unittest.main()
