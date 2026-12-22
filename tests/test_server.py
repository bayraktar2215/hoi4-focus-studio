"""Run with: python -m unittest discover tests"""
import base64
import json
import re
import socket
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEMO = ROOT / "examples" / "demo_mod"
sys.path.insert(0, str(ROOT))
import server  # noqa: E402


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.data = Path(cls.tmp.name)
        config = {"countries": {"DMO": "Demo </script><b>"}}
        server.configure(config, DEMO, cls.data, cls.data / ".studio_token")
        cls.srv = server.QuietThreadingHTTPServer(("127.0.0.1", 0), server.StudioHandler)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        cls.tmp.cleanup()

    def call(self, method, path, body=None, headers=None, token=True):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, method=method)
        if token:
            req.add_header("X-Studio-Token", server.STUDIO_TOKEN)
        for k, v in (headers or {}).items():
            req.add_header(k, v)
        try:
            with urllib.request.urlopen(req, timeout=20) as res:
                raw, code, hdr = res.read(), res.status, res.headers
        except urllib.error.HTTPError as exc:
            raw, code, hdr = exc.read(), exc.code, exc.headers
        is_json = "json" in (hdr.get("Content-Type") or "")
        return code, (json.loads(raw) if is_json else raw), hdr

    def raw(self, request: bytes) -> bytes:
        with socket.create_connection(("127.0.0.1", self.port), timeout=10) as sock:
            sock.sendall(request)
            out = b""
            try:
                while chunk := sock.recv(65536):
                    out += chunk
            except (ConnectionResetError, TimeoutError):
                pass
            return out

    # -------------------------------------------------------------- access
    def test_every_request_needs_the_token(self):
        # Also from this machine: a reverse proxy or tunnel connects from here too.
        for method, path in (("GET", "/api/drafts"), ("PUT", "/api/drafts/AAA"), ("POST", "/api/sync")):
            code, _, _ = self.call(method, path, {} if method != "GET" else None, token=False)
            self.assertEqual(code, 401, path)
        self.assertEqual(self.call("GET", "/api/drafts?token=%C3%A9%C3%A9", token=False)[0], 401)

    def test_an_unread_body_is_never_parsed_as_a_request(self):
        inner = (
            b"PUT /api/drafts/ZZZ HTTP/1.1\r\nHost: x\r\nX-Studio-Token: "
            + server.STUDIO_TOKEN.encode() + b"\r\nContent-Length: 12\r\n\r\n{\"nodes\":[]}"
        )
        framings = {
            "rejected body": b"PUT /api/drafts/ZZZ HTTP/1.1\r\nHost: x\r\nContent-Length: %d\r\n\r\n" % len(inner),
            "GET with body": b"GET /api/drafts HTTP/1.1\r\nHost: x\r\nContent-Length: %d\r\n\r\n" % len(inner),
            "chunked": b"POST /api/sync HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n",
            "two lengths": b"POST /api/sync HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\nContent-Length: 5\r\n\r\n",
            "bad length": b"POST /api/sync HTTP/1.1\r\nHost: x\r\nContent-Length: +0\r\n\r\n",
        }
        for name, head in framings.items():
            answer = self.raw(head + inner)
            self.assertEqual(len(re.findall(rb"HTTP/1\.1 \d", answer)), 1, name)
            self.assertFalse((self.data / "ZZZ.json").exists(), name)

    def test_page_config_cannot_break_out_of_the_script(self):
        code, page, _ = self.call("GET", "/")
        self.assertEqual(code, 200)
        self.assertNotIn(b"</script><b>", page)
        self.assertNotIn(str(DEMO).encode(), page)
        self.assertNotIn(server.STUDIO_TOKEN.encode(), page)

    # -------------------------------------------------------------- drafts
    def test_messages_follow_the_visitors_language(self):
        for header, text in (("tr-TR", "Giriş Yap"), ("en-US,tr;q=0.5", "Sign In")):
            code, page, _ = self.call("GET", "/", headers={"Accept-Language": header}, token=False)
            self.assertEqual(code, 401)
            self.assertIn(text, page.decode())
        _, page, _ = self.call("GET", "/")
        self.assertTrue('"Yerel":"Local"' in page.decode(), "languages missing from the page")

    def test_a_stale_save_is_refused_and_the_loser_is_kept(self):
        def put(title, base=None, **headers):
            if base is not None:
                headers["X-Base-Version"] = base
            return self.call("PUT", "/api/drafts/AAA", {"nodes": [{"id": "AAA_1", "title": title}]}, headers)

        code, first, _ = put("one", "none")
        self.assertEqual(code, 200)
        self.assertEqual(put("two", first["version"])[0], 200)
        code, answer, _ = put("stale", first["version"])
        self.assertEqual(code, 409)
        self.assertEqual(answer["doc"]["nodes"][0]["title"], "two")
        code, _, _ = put("mine", answer["version"], **{"X-Backup-Current": "1"})
        self.assertEqual(code, 200)
        snaps = self.call("GET", "/api/drafts/AAA/snapshots")[1]["snapshots"]
        self.assertEqual(len(snaps), 1)
        code, restored, _ = self.call("POST", "/api/drafts/AAA/snapshots/restore", {"id": snaps[0]["id"]})
        self.assertEqual(restored["draft"]["nodes"][0]["title"], "two")
        # The draft that the restore replaced is backed up as well.
        self.assertEqual(len(self.call("GET", "/api/drafts/AAA/snapshots")[1]["snapshots"]), 2)

    def test_parallel_saves_and_reads_all_succeed(self):
        def work(i):
            tag = f"B{i % 3}X"
            self.assertEqual(self.call("GET", "/api/drafts")[0], 200)
            return self.call("PUT", f"/api/drafts/{tag}", {"updatedAt": 9e12 + i, "nodes": [{"id": str(i)}] * 200})[0]

        with ThreadPoolExecutor(12) as pool:
            codes = list(pool.map(work, range(60)))
        self.assertEqual(set(codes) - {200, 409}, set())
        for i in range(3):
            json.loads((self.data / f"B{i}X.json").read_text(encoding="utf-8"))
        self.assertEqual(list(self.data.glob(".*.tmp")), [])

    def test_a_file_changed_by_hand_is_read_again(self):
        self.call("PUT", "/api/drafts/CCC", {"nodes": [{"id": "old"}]}, {"X-Base-Version": "none"})
        (self.data / "CCC.json").write_text('{"nodes": [{"id": "edited by hand"}]}', encoding="utf-8")
        self.assertEqual(self.call("GET", "/api/drafts")[1]["drafts"]["CCC"]["nodes"][0]["id"], "edited by hand")

    # -------------------------------------------------------------- uploads and export
    def test_a_damaged_image_gets_an_answer(self):
        body = {"name": "x.png", "ext": ".png", "data": base64.b64encode(b"not an image").decode(), "convertDds": True}
        code, answer, _ = self.call("POST", "/api/icons/upload", body)
        self.assertIn(code, (400, 415))
        self.assertTrue(answer["error"])

    def test_export_stays_in_the_data_folder(self):
        code, _, _ = self.call("POST", "/api/export/write", {"tag": "DMO", "focusTxt": "a", "locYml": "\ufeffl_english:\n"})
        self.assertEqual(code, 200)
        self.assertEqual((self.data / "exports/DMO/DMO_l_english.yml").read_bytes(), b"\xef\xbb\xbfl_english:\n")
        self.assertEqual(self.call("POST", "/api/export/write", {"tag": "../"})[0], 400)

    def test_icons_are_cached_only_by_version(self):
        version = self.call("GET", "/api/trees")[1]["assetVersion"]
        icon = "/api/icon/GFX_goal_DMO_law.png"
        self.assertIn("immutable", self.call("GET", f"{icon}?v={version}")[2]["Cache-Control"])
        self.assertNotIn("immutable", self.call("GET", f"{icon}?v=old")[2]["Cache-Control"])

    # -------------------------------------------------------------- parsing
    def test_focus_tree_keeps_everything(self):
        tree = self.call("GET", "/api/trees")[1]["trees"]["DMO"]
        self.assertIn("id = DMO_focus", tree["head"])
        by_id = {f["id"]: f for f in tree["focuses"]}
        self.assertEqual((by_id["DMO_state_industry"]["x"], by_id["DMO_state_industry"]["y"]), (2, 1))
        self.assertEqual(by_id["DMO_national_guard"]["prereqs"], [["DMO_state_industry", "DMO_free_market"], ["DMO_border_forts"]])
        forts = by_id["DMO_border_forts"]
        self.assertEqual(forts["cost"], 7.5)
        self.assertEqual(forts["available"], "has_war = no\ndate > 1937.1.1")
        self.assertEqual(forts["extra"], ["cancel_if_invalid = yes"])
        self.assertIn("threat > 0.3", forts["ai"])
        self.assertIn("type = arms_factory", by_id["DMO_state_industry"]["reward"])

    def test_nested_event_calls_are_not_events(self):
        events = self.call("GET", "/api/events")[1]["events"]
        self.assertEqual([e["id"] for e in events], ["DMO_events.1", "DMO_events.2"])
        self.assertIn("news_event = { id = DMO_events.2 hours = 6 }", events[0]["options"][1]["effect"])

    def test_braces_in_quotes_and_comments(self):
        text = 'country_event = { # }\n id = a.1\n title = "x } {"\n option = { name = b log = "}" } }\ncountry_event = { id = a.2 }'
        self.assertEqual([e["id"] for e in server.parse_events_text(text, {}, "a.txt")], ["a.1", "a.2"])


if __name__ == "__main__":
    unittest.main()
