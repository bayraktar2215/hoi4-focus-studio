"""Runs sim_checks.js, map_checks.js and world_checks.js: the rules, the map and the ready-made world behind the play tab.

Needs Node.js; skipped without it."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server  # noqa: E402

NODE = shutil.which("node")


@unittest.skipUnless(NODE, "Node.js is not installed")
class SimTest(unittest.TestCase):
    def run_checks(self, name, *args):
        run = subprocess.run([NODE, f"tests/{name}", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", timeout=120)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)

    def test_rules(self):
        self.run_checks("sim_checks.js")

    def test_map(self):
        self.run_checks("map_checks.js")

    def test_ready_made_world(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            mod, data = Path(tmp) / "mod", Path(tmp) / "data"
            mod.mkdir()
            server.configure({"gamePath": False}, mod, data, data / ".studio_token")
            bundle = server.build_ref_bundle("WORKTREE", "WORKTREE")
            countries = {}
            for name in ("TUR", "GER", "SWE", "ENG", "full TUR", server.OBSERVER):
                full = name.startswith("full")
                play = server.build_play_data("WORKTREE", bundle, name.split()[-1], "tr", full, extra=True)
                own = play["tree"] or {"head": "", "focuses": []}
                countries[name] = {"play": play, "head": own["head"], "focuses": [{**f, "groups": f["prereqs"]} for f in own["focuses"]], "events": play["events"], "start": "1936.1.1"}
                if full or name == server.OBSERVER:
                    countries[name]["trees"] = [{"tag": tag, "head": "", "ready": True, "common": tag == "world", "focuses": [{**f, "groups": f["prereqs"]} for f in tree]} for tag, tree in play["trees"].items()]
            countries["tags"] = [c["tag"] for c in server.ready_countries("WORKTREE", bundle, "tr")["countries"]]
            countries["map"] = server.map_info("WORKTREE", bundle, "tr")
            (Path(tmp) / "world.json").write_text(json.dumps(countries), encoding="utf-8")
            self.run_checks("world_checks.js", str(Path(tmp) / "world.json"), str(server.make_picture("WORKTREE", bundle)))


if __name__ == "__main__":
    unittest.main()
