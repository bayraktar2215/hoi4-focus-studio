"""Runs ui_checks.js, the checks of the page in a real browser.

Needs Node.js and Playwright (npm install --no-save playwright && npx playwright install chromium); skipped without them.
"""
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server  # noqa: E402

NODE = shutil.which("node")
HAS_PLAYWRIGHT = NODE and subprocess.run([NODE, "-e", "require('playwright')"], cwd=ROOT, capture_output=True).returncode == 0


@unittest.skipUnless(HAS_PLAYWRIGHT, "Node.js with Playwright is not installed")
class PageTest(unittest.TestCase):
    def test_page_in_a_browser(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            server.configure({"gamePath": False, "updateCheck": False}, ROOT / "examples" / "demo_mod", Path(tmp), Path(tmp) / ".studio_token")
            srv = server.QuietThreadingHTTPServer(("127.0.0.1", 0), server.StudioHandler)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            # A second one without a mod, for the studio's own world. A server holds one mod, so it runs by itself.
            with socket.socket() as free:
                free.bind(("127.0.0.1", 0))
                port = free.getsockname()[1]
            (Path(tmp) / "bare.json").write_text('{"updateCheck": false}', encoding="utf-8")
            bare = subprocess.Popen([sys.executable, str(ROOT / "server.py"), "--no-mod", "--data", str(Path(tmp) / "bare"), "--config", str(Path(tmp) / "bare.json"),
                                     "--port", str(port)], stdout=subprocess.PIPE, text=True, encoding="utf-8")
            try:
                url = f"http://127.0.0.1:{srv.server_address[1]}/?token={server.STUDIO_TOKEN}"
                while (line := bare.stdout.readline()) and "http://" not in line:
                    pass
                bare_url = line[line.index("http://"):].strip()
                run = subprocess.run([NODE, "tests/ui_checks.js", url, bare_url], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", timeout=300)
            finally:
                bare.terminate()
                bare.communicate()
                srv.shutdown()
                srv.server_close()
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)


if __name__ == "__main__":
    unittest.main()
