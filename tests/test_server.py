"""Run with: python -m unittest discover tests"""
import base64
import gzip
import inspect
import io
import json
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
DEMO = ROOT / "examples" / "demo_mod"
sys.path.insert(0, str(ROOT))
import server  # noqa: E402


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.data = Path(cls.tmp.name)
        config = {"countries": {"DMO": "Demo </script><b>"}, "gamePath": False}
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

    # -------------------------------------------------------------- play tab
    def test_the_play_tab_gets_what_the_country_uses(self):
        code, play, hdr = self.call("GET", "/api/play?ref=WORKTREE&tag=DMO")
        self.assertEqual((code, play["tag"], play["hasGame"]), (200, "DMO", False))
        self.assertIn("DMO_divided_parliament", play["ideas"])
        self.assertIn("DMO_take_the_hills", play["effects"])
        self.assertTrue({"DMO_events.1", "DMO_events.4"} <= {ev["id"] for ev in play["events"]})
        self.assertEqual([s["owner"] for s in play["states"] if s["id"] == 901], ["DMO"])
        self.assertEqual(self.call("GET", "/api/play?ref=WORKTREE&tag=DMO", headers={"If-None-Match": hdr["ETag"]})[0], 304)
        self.assertEqual(self.call("GET", "/api/play?ref=WORKTREE&tag=..")[0], 400)
        code, lands, _ = self.call("GET", "/api/countries?ref=WORKTREE")
        self.assertEqual((code, sorted(c["tag"] for c in lands["countries"])), (200, ["DMN", "DMO"]))

    def test_the_play_tab_gets_what_a_war_needs(self):
        play = self.call("GET", "/api/play?ref=WORKTREE&tag=DMO")[1]
        self.assertEqual([(s["id"], s["vp"]) for s in play["states"] if s["id"] < 903], [(901, 30), (902, 10)])
        self.assertEqual(play["orders"]["DMO_1936"]["at"], {"901": {"Republican Guard": 2}, "902": {"Republican Guard": 1}})
        # The neighbour: how it begins, where its army stands and what a division is made of.
        [[date, begins]] = play["nations"]["DMN"]
        self.assertEqual((date, begins["cap"], begins["gov"], begins["oob"]), ("", 904, "fascism", "DMN_1936"))
        army = play["armies"]["DMN_1936"]
        self.assertEqual(army["at"], {"903": {"Royal Infantry": 2}, "904": {"Royal Infantry": 1}, "905": {"Royal Infantry": 1}})
        self.assertEqual(army["t"], {"Royal Infantry": [["DMO_guards"] * 6, []]})
        self.assertEqual({k: play["units"]["DMO_guards"]["w"][k] for k in ("hp", "og", "wd")}, {"hp": 25, "og": 60, "wd": 2})
        self.assertEqual(play["equipment"]["DMO_rifle_equipment"]["w"]["de"], 20)

    def test_who_only_watches_gets_every_country(self):
        code, play, hdr = self.call("GET", "/api/play?ref=WORKTREE&tag=Z0Z")
        self.assertEqual((code, play["tag"], play["tree"], {"DMO", "DMN"} <= set(play["nations"])), (200, "Z0Z", None, True))
        self.assertIn("DMO_events.1", {ev["id"] for ev in play["events"]})
        self.assertTrue(play["decisions"])
        self.assertEqual(self.call("GET", "/api/play?ref=WORKTREE&tag=Z0Z", headers={"If-None-Match": hdr["ETag"]})[0], 304)
        # A played country gets the same when the others play their trees too: another answer than without them.
        full, plain = (self.call("GET", f"/api/play?ref=WORKTREE&tag=DMN{more}") for more in ("&full=1", ""))
        self.assertIn("DMO_events.1", {ev["id"] for ev in full[1]["events"]})
        self.assertGreater(len(full[1]["decisions"]), len(plain[1]["decisions"]))
        self.assertNotEqual(full[2]["ETag"], plain[2]["ETag"])
        self.assertEqual(self.call("GET", "/super.js")[0], 200)
        self.assertEqual(self.call("GET", "/film.js")[0], 200)
        self.assertEqual(self.call("GET", "/super.js", token=False)[0], 401)

    def test_the_map_is_packed_once_and_kept_by_the_browser(self):
        version = self.call("GET", "/api/play?ref=WORKTREE&tag=DMO")[1]["map"]
        for path in ("/api/map?ref=WORKTREE", "/api/map/picture?ref=WORKTREE", "/map.js"):
            self.assertEqual(self.call("GET", path, token=False)[0], 401, path)
        code, info, hdr = self.call("GET", f"/api/map?ref=WORKTREE&v={version}")
        self.assertEqual((code, info["v"], sorted(s[0] for s in info["states"])), (200, version, [901, 902, 903, 904, 905]))
        self.assertIn([1, 30, "Demopolis"], info["towns"])
        self.assertIn("immutable", hdr["Cache-Control"])
        # An old version gets the new list, which must not be kept under the old name.
        code, _info, hdr = self.call("GET", "/api/map?ref=WORKTREE&v=old")
        self.assertEqual((code, "immutable" in hdr["Cache-Control"]), (200, False))
        self.assertEqual(self.call("GET", "/api/map?ref=WORKTREE", headers={"If-None-Match": hdr["ETag"]})[0], 304)
        path = f"/api/map/picture?ref=WORKTREE&v={info['picture']}"
        code, body, hdr = self.call("GET", path)
        self.assertEqual((code, hdr.get_content_type(), "immutable" in hdr["Cache-Control"], hdr["Content-Encoding"]), (200, "application/gzip", True, None))
        self.assertGreater(len(set(unpack_map(body)[2])), 10)
        with mock.patch.object(server, "pack_picture", side_effect=AssertionError("packed twice")), mock.patch.object(server, "build_ref_bundle", side_effect=AssertionError("looked at the mod")):
            self.assertEqual(self.call("GET", path)[1], body)
        self.assertEqual(self.call("GET", "/api/map/picture?ref=WORKTREE&v=../../config")[0], 200)

    def test_the_rules_and_flags_are_served_with_the_token_only(self):
        self.assertEqual(self.call("GET", "/sim.js", token=False)[0], 401)
        code, body, hdr = self.call("GET", "/sim.js")
        self.assertEqual((code, hdr.get_content_type()), (200, "text/javascript"))
        self.assertIn(b"createGame", body)
        code, body, _ = self.call("GET", "/api/gfx?ref=WORKTREE&p=gfx/flags/DMO.tga")
        self.assertEqual((code, body[:4] in (b"RIFF", b"\x89PNG")), (200, True))
        for bad in ("gfx/../descriptor.mod", "../../server.py", "common/ideas/DMO_ideas.txt", "gfx/nothing.tga"):
            self.assertIn(self.call("GET", f"/api/gfx?ref=WORKTREE&p={bad}")[0], (400, 403, 404), bad)
        for bad in ("sound/../descriptor.mod", "../../server.py", "gfx/flags/DMO.tga", "sound/nothing.ogg", "music/a.txt"):
            self.assertIn(self.call("GET", f"/api/sound?ref=WORKTREE&p={bad}")[0], (400, 403, 404), bad)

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
        self.assertEqual([e["id"] for e in events], [f"DMO_events.{n}" for n in range(1, 7)])
        self.assertIn("news_event = { id = DMO_events.2 hours = 6 }", events[0]["options"][1]["effect"])

    def test_braces_in_quotes_and_comments(self):
        text = 'country_event = { # }\n id = a.1\n title = "x } {"\n option = { name = b log = "}" } }\ncountry_event = { id = a.2 }'
        self.assertEqual([e["id"] for e in server.parse_events_text(text, {}, "a.txt")], ["a.1", "a.2"])


def dds(pixels: bytes, size=(4, 4), fourcc=b"\0\0\0\0", flags=0x40, bits=32, masks=(0xFF0000, 0xFF00, 0xFF, 0)):
    header = bytearray(128)
    struct.pack_into("<4sIIII", header, 0, b"DDS ", 124, 0x1007, size[1], size[0])
    struct.pack_into("<II4sI4I", header, 76, 32, 4 if fourcc.strip(b"\0") else flags, fourcc, bits, *masks)
    return bytes(header) + pixels


def bmp(rows):
    """A picture of 24 bits a pixel, saved from the bottom row up as the game's maps are."""
    width, stride = len(rows[0]), (len(rows[0]) * 3 + 3) & ~3
    data = b"".join(b"".join(bytes(rgb[::-1]) for rgb in row).ljust(stride, b"\0") for row in reversed(rows))
    return b"BM" + struct.pack("<IIIIiiHHIIiiII", 54 + len(data), 0, 54, 40, width, len(rows), 1, 24, 0, len(data), 0, 0, 0, 0) + data


def unpack_map(packed):
    """Size, list of the provinces and colours of the points, as map.js reads them."""
    raw = gzip.decompress(packed)
    width, height, listed = struct.unpack_from("<III", raw)
    rows, points, above = raw[12 + listed :], [], bytes(width * 3)
    for y in range(height):
        above = bytes(a ^ b for a, b in zip(rows[y * width * 3 : (y + 1) * width * 3], above))
        points += zip(above[2 * width :], above[width : 2 * width], above[:width])
    return (width, height), raw[12 : 12 + listed], points


class GameFolderTest(unittest.TestCase):
    """A small mod on top of a small "game"."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.mod, self.game = root / "mod", root / "game"
        self.write(self.game, {
            "common/ideas/a.txt": "ideas = { country = { old_spirit = { modifier = { stability_factor = 0.1 } } shared_spirit = { modifier = { stability_factor = 0.2 } } } }",
            "common/ideas/b.txt": "ideas = { country = { other_spirit = { } } }",
            "common/decisions/a.txt": "politics = { old_decision = { cost = 10 } }",
            "common/country_tags/a.txt": 'TST = "countries/Test.txt"',
            "history/countries/TST - Test.txt": "capital = 1\nset_stability = 0.3\n",
            "events/Game.txt": "add_namespace = game\ncountry_event = { id = game.1 is_triggered_only = yes option = { name = game.1.a add_ideas = other_spirit } }",
            "localisation/english/a_l_english.yml": 'l_english:\n old_spirit:0 "Old Spirit"\n game.1.a:0 "Fine"\n',
        })
        self.write(self.mod, {
            "descriptor.mod": 'name = "Test"\nreplace_path = "common/decisions"\n',
            "common/ideas/a.txt": "ideas = { country = { shared_spirit = { modifier = { stability_factor = 0.5 } } } }",
            "common/decisions/z.txt": "politics = { new_decision = { cost = 20 } }",
            "common/national_focus/t.txt": "focus_tree = { id = t country = { factor = 0 modifier = { add = 10 tag = TST } } focus = { id = TST_a x = 0 y = 0 cost = 1 "
                                           "completion_reward = { add_ideas = shared_spirit add_ideas = old_spirit country_event = game.1 } } }",
        })
        self.configure({"gamePath": str(self.game)})
        for name, value in (("_BUNDLE_CHECK_SECONDS", 0), ("list_event_pics", dict)):
            patch = mock.patch.object(server, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    @staticmethod
    def write(root, files):
        for rel, text in files.items():
            (root / rel).parent.mkdir(parents=True, exist_ok=True)
            (root / rel).write_text(text, encoding="utf-8", newline="\n")

    def configure(self, config):
        data = Path(self.tmp.name) / "data"
        server.configure(config, self.mod, data, data / ".studio_token")

    def play(self, ref="WORKTREE", commit="WORKTREE", extra=True, **more):
        return server.build_play_data(ref, server.build_ref_bundle(ref, commit), "TST", extra=extra, **more)

    def test_only_what_the_mod_holds_is_played(self):
        """Whatever the world is like: no event, decision, person or window of the game unless it is asked for."""
        self.write(self.game, {
            "events/Copied.txt": "add_namespace = copied\ncountry_event = { id = copied.1 title = copied.1.t trigger = { tag = TST } mean_time_to_happen = { days = 5 } option = { name = copied.1.a add_stability = 0.1 } }\n"
                                 "country_event = { id = copied.2 trigger = { tag = TST } mean_time_to_happen = { days = 5 } option = { name = copied.2.a add_stability = 0.1 } }",
            "common/on_actions/00_on_actions.txt": "on_actions = { on_startup = { effect = { country_event = game.1 add_stability = 0.1 } random_events = { 100 = 0 50 = game.1 } } on_monthly = { effect = { country_event = copied.1 } } }",
            "common/decisions/b.txt": "politics = { copied_decision = { cost = 10 } changed_decision = { cost = 10 } }",
            "common/ideas/people.txt": "ideas = { political_advisor = { game_advisor = { cost = 5 } } economy = { law = yes game_law = { default = yes } } }",
            "common/characters/a.txt": "characters = { TST_leader = { name = TST_leader country_leader = { ideology = liberalism } advisor = { slot = theorist idea_token = game_theorist } } }",
            "common/scripted_guis/a.txt": "scripted_gui = { game_window = { context_type = player_context window_name = game_window_box } }",
            "common/special_projects/projects/a.txt": "game_project = { specialization = specialization_land }\nnamed_project = { specialization = specialization_land }",
            "common/continuous_focus/a.txt": "continuous_focus_palette = { id = game_palette default = yes }",
            "history/countries/TST - Test.txt": "capital = 1\nset_stability = 0.3\nrecruit_character = TST_leader\n",
        })
        self.write(self.mod, {
            "descriptor.mod": 'name = "Test"\n',
            "common/decisions/b.txt": "politics = { copied_decision = {\n\tcost = 10\n} changed_decision = { cost = 20 } }",
            # Whole files of the game that were brought along, one with something of the mod's own in it.
            "events/Copied.txt": "add_namespace = copied\n# a remark\ncountry_event = {\n\tid = copied.1\n\ttitle = copied.1.t\n\ttrigger = { tag = TST }\n\tmean_time_to_happen = { days = 5 }\n\toption = { name = copied.1.a add_stability = 0.1 }\n}\n"
                                 "country_event = { id = copied.2 trigger = { tag = TST } mean_time_to_happen = { days = 5 } option = { name = copied.2.a add_stability = 0.3 } }",
            "events/New.txt": "add_namespace = new\ncountry_event = { id = new.1 is_triggered_only = yes option = { name = new.1.a complete_special_project = named_project add_ideas = other_spirit } }",
            "common/on_actions/00_on_actions.txt": "on_actions = { on_startup = { effect = { country_event = game.1 add_stability = 0.1 country_event = new.1 } random_events = { 100 = 0 50 = game.1 } } on_monthly = { effect = { country_event = copied.1 } } }",
        })
        for calm in (True, False):
            with self.subTest(calm=calm):
                play = self.play(extra=False, calm=calm)
                self.assertEqual(sorted(ev["id"] for ev in play["events"]), ["copied.2", "new.1"])
                self.assertEqual(sorted(d[1] for d in play["decisions"]), ["changed_decision", "new_decision"])
                self.assertEqual([tuple(a) for a in play["onActions"]], [("on_startup", "effect = { country_event = new.1 }")])
                self.assertEqual(play["left"], {"events": ["game.1"], "decisions": [], "copies": 1})
                self.assertNotIn("game_advisor", play["ideas"])
                self.assertIn("game_law", play["ideas"])  # a rule, and not somebody who does something
                self.assertIn("country_leader", play["characters"]["TST_leader"])
                self.assertNotIn("advisor", play["characters"]["TST_leader"])
                self.assertEqual((play["guis"], play["palettes"], list(play["projects"])), ({}, [], ["named_project"]))
                self.assertIn("other_spirit", play["ideas"])  # the mod gives it by name
        more = self.play(extra=True)
        self.assertEqual(sorted(ev["id"] for ev in more["events"]), ["copied.1", "copied.2", "game.1", "new.1"])
        self.assertIn("game_advisor", more["ideas"])
        self.assertIn("game_window", more["guis"])
        self.assertNotIn("left", more)

    def test_nothing_of_the_mod_is_taken_for_the_game(self):
        """What looks like the game's but is not, or what the mod needs of it, stays."""
        event = lambda eid, stability: f"country_event = {{ id = {eid} is_triggered_only = yes option = {{ name = a add_stability = {stability} }} }}"
        shared = "on_startup = { effect = { set_temp_variable = { x = 7 } save_event_target_as = friend add_stability = 0.1 if = { limit = { tag = TST } add_stability = 0.2 } else = { add_stability = 0.3 }"
        self.write(self.game, {
            "common/on_actions/00.txt": "on_actions = { " + shared + " } } on_monthly = { random_events = { 100 = 0 } } on_weekly = { effect = { add_political_power = 5 } } }",
            "events/G.txt": "add_namespace = g\n" + event("g.1", "0.1"),
            "events/C.txt": "add_namespace = c\n@d = 5\n" + event("c.1", "@d") + event("c.2", "@d"),
            "common/characters/a.txt": "characters = { TST_man = { name = TST_man country_leader = { } advisor = { slot = theorist idea_token = wanted_post modifier = { stability_factor = 0.1 } } "
                                       "advisor = { slot = political_advisor idea_token = other_post } } TST_far = { name = TST_far advisor = { slot = theorist idea_token = far_post } } }",
            "common/intelligence_agency_upgrades/a.txt": "branch_a = { upgrade_named = { level = { modifier = { stability_factor = 0.1 } } } upgrade_other = { level = { } } }",
            "common/scripted_guis/a.txt": "scripted_gui = { opened_window = { context_type = decision_category window_name = box } closed_window = { context_type = player_context window_name = box } }",
            "common/decisions/b.txt": "politics = { called_decision = { cost = 10 } silent_decision = { cost = 10 } }",
            "history/countries/TST - Test.txt": "capital = 1\nrecruit_character = TST_man\nrecruit_character = TST_far\n",
        })
        self.write(self.mod, {
            "descriptor.mod": 'name = "Test"\n',
            # The file of the game with changes: a new branch behind the same `if`, something that uses the game's variable, other odds.
            "common/on_actions/00.txt": "on_actions = { " + shared.replace("add_stability = 0.3", "add_stability = 0.4") + " set_variable = { mod_v = x } } } on_monthly = { random_events = { 100 = 0 1 = mm.1 } } }",
            # Files of its own: a command that the game has as well, and two lists of random events.
            "common/on_actions/mine.txt": "on_actions = { on_weekly = { effect = { add_political_power = 5 add_stability = 0.1 } random_events = { 100 = mm.1 } random_events = { 100 = mm.2 } } }",
            "events/G.txt": "add_namespace = g\n" + event("g.1", "0.1"),
            "events/zz.txt": event("g.1", "0.5") + event("mm.1", "0.1") + event("mm.2", "0.1"),
            "events/C.txt": "add_namespace = c\n@d = 500\n" + event("c.1", "@d") + event("c.2", "5"),
            "common/decisions/categories/m.txt": "mod_category = { scripted_gui = opened_window }",
            "common/decisions/m.txt": "mod_category = { mod_decision = { cost = 1 complete_effect = { activate_decision = called_decision activate_advisor = wanted_post upgrade_intelligence_agency = upgrade_named } } }",
            "common/national_focus/t.txt": "focus_tree = { id = t country = { factor = 0 modifier = { add = 10 tag = TST } } focus = { id = TST_a x = 0 y = 0 cost = 1 "
                                           "completion_reward = { country_event = g.1 country_event = c.1 country_event = c.2 country_event = mm.1 } } }",
        })
        for calm in (True, False):
            play = self.play(extra=False, calm=calm)
            actions = [tuple(a) for a in play["onActions"]]
            startup = dict(actions)["on_startup"]
            self.assertEqual(startup, "effect = { set_temp_variable = { x = 7 } if = { limit = { tag = TST } add_stability = 0.2 } else = { add_stability = 0.4 } set_variable = { mod_v = x } }")
            self.assertEqual(dict(actions)["on_monthly"], "random_events = { 100 = 0 1 = mm.1 }")
            self.assertEqual(dict(actions)["on_weekly"], "effect = { add_political_power = 5 add_stability = 0.1 } random_events = { 100 = mm.1 } random_events = { 100 = mm.2 }")
            events = {ev["id"]: ev["options"][0]["effect"] for ev in play["events"]}
            self.assertEqual(events, {"g.1": "add_stability = 0.5", "c.1": "add_stability = 500", "mm.1": "add_stability = 0.1", "mm.2": "add_stability = 0.1"})
            self.assertEqual(play["left"], {"events": ["c.2"], "decisions": ["called_decision"], "copies": 1})
            self.assertIn("wanted_post", play["characters"]["TST_man"])  # called by name
            self.assertNotIn("other_post", play["characters"]["TST_man"])
            self.assertNotIn("far_post", play["characters"]["TST_far"])  # only there from the start
            self.assertEqual(play["agency"], {"branch_a": "upgrade_named = { level = { modifier = { stability_factor = 0.1 } } }"})
            self.assertEqual(list(play["guis"]), ["opened_window"])

    def test_copies_are_known_wherever_they_stand(self):
        """The game's files under their own name or another, in folders that the mod has taken over, one thing changed in them or none."""
        content = {
            "common/decisions/%s.txt": "politics = { game_decision = { cost = 10 } }",
            "common/on_actions/%s.txt": "on_actions = { on_startup = { effect = { add_stability = 0.1 } } }",
            "common/ideas/%s.txt": "ideas = { theorist = { game_person = { cost = 5 } } }",
            "common/characters/%s.txt": "characters = { TST_man = { name = TST_man advisor = { slot = theorist idea_token = game_post } } }",
            "common/scripted_guis/%s.txt": "scripted_gui = { game_window = { context_type = player_context window_name = box } }",
            "common/special_projects/projects/%s.txt": "game_project = { specialization = land }",
            "common/continuous_focus/%s.txt": "continuous_focus_palette = { id = game_palette default = yes }",
        }
        more = {"common/continuous_focus/%s.txt": " continuous_focus_palette = { id = mod_palette default = yes }", "common/special_projects/projects/%s.txt": " mod_project = { specialization = land }"}
        self.write(self.game, {**{rel % "a": text for rel, text in content.items()}, "history/countries/TST - Test.txt": "capital = 1\nrecruit_character = TST_man\n"})
        replaced = "".join(f'replace_path = "{rel.rsplit("/", 1)[0]}"\n' for rel in content)
        for name, head, added in (("a", "", {}), ("b", "", {}), ("b", replaced, {}), ("a", "", more)):
            with self.subTest(name=name, replaced=bool(head), changed=bool(added)):
                for rel in content:
                    for old in (self.mod / rel).parent.glob("*.txt"):
                        old.unlink()
                self.write(self.mod, {"descriptor.mod": 'name = "Test"\n' + head, **{rel % name: text + added.get(rel, "") for rel, text in content.items()}})
                play = self.play(extra=False)
                self.assertEqual((play["decisions"], play["onActions"], play["guis"]), ([], [], {}))
                self.assertNotIn("game_person", play["ideas"])
                self.assertNotIn("game_post", play["characters"]["TST_man"])
                self.assertEqual((list(play["projects"]), [p.split()[2] for p in play["palettes"]]), (["mod_project"], ["mod_palette"]) if added else ([], []))
                for calm in (True, False):  # the switch brings them all, also in the quiet world
                    full = self.play(extra=True, calm=calm)
                    self.assertEqual(({d[1] for d in full["decisions"]}, bool(full["onActions"]), list(full["guis"])), ({"game_decision"}, True, ["game_window"]))

    def test_the_mod_lies_over_the_game(self):
        play = self.play()
        self.assertTrue(play["hasGame"])
        self.assertIn("set_stability = 0.3", play["start"])
        # A file with the same name replaces the one of the game, as in the game itself.
        self.assertEqual({k: "0.5" in v["body"] for k, v in play["ideas"].items()}, {"shared_spirit": True, "other_spirit": False})
        self.assertEqual([d[1] for d in play["decisions"]], ["new_decision"])  # replace_path
        self.assertEqual([ev["id"] for ev in play["events"]], ["game.1"])
        self.assertEqual(play["loc"]["game.1.a"], "Fine")

    def test_without_the_game_only_the_mod_is_read(self):
        for config in ({"gamePath": False}, {"gamePath": str(self.mod / "nowhere")}):
            self.configure({**config, "readyWorld": False})
            play = self.play()
            self.assertEqual((play["hasGame"], list(play["ideas"]), play["events"], play["start"]), (False, ["shared_spirit"], [], ""))

    def test_advisors_laws_technologies_and_windows_are_read(self):
        self.write(self.mod, {
            "common/ideas/laws.txt": "ideas = { economy = { law = yes calm_economy = { default = yes } } country = { hidden_spirit = { } } "
                                     "industrial_concern = { designer = yes other_works = { allowed = { tag = OTH } } our_works = { allowed = { tag = TST } } } }",
            "common/characters/t.txt": "characters = { TST_ann = { name = TST_ann portraits = { civilian = { small = GFX_ann } } "
                                       "advisor = { slot = political_advisor idea_token = ann_token cost = 100 } } }",
            "common/technologies/t.txt": "technologies = { @1936 = 0 first_tech = { research_cost = 2 start_year = 1937 path = { leads_to_tech = second_tech } "
                                         "folder = { name = industry_folder } categories = { industry } research_speed_factor = 0.1 } second_tech = { research_cost = 1 } }",
            "common/bop/t.txt": "TST_scale = { initial_value = 0.1 left_side = TST_l right_side = TST_r }",
            "common/scripted_guis/t.txt": 'scripted_gui = { TST_bank = { context_type = player_context window_name = "TST_bank_window" '
                                          'dynamic_lists = { bills = { array = bills entry_container = "TST_bill" } } } }',
            "interface/t.gui": 'guiTypes = { containerWindowType = { name = "TST_bank_window" iconType = { name = "coin" spriteType = "GFX_coin" } } '
                               'containerWindowType = { name = "TST_bill" } containerWindowType = { name = "not_ours" } }',
            "interface/t.gfx": 'spriteTypes = { spriteType = { name = "GFX_coin" texturefile = "gfx/coin.dds" noOfFrames = 2 } spriteType = { name = "GFX_none" texturefile = "gfx/none.dds" } }',
        })
        (self.mod / "gfx").mkdir()
        (self.mod / "gfx/coin.dds").write_bytes(dds(bytes(4 * 8 * 4), size=(8, 4)))
        self.write(self.mod, {"history/countries/TST - Test.txt": "capital = 1\nrecruit_character = TST_ann\nset_power_balance = { id = TST_scale }\n"})
        play = self.play()
        self.assertTrue(play["ideas"]["calm_economy"]["law"])
        self.assertIn("our_works", play["ideas"])
        self.assertNotIn("other_works", play["ideas"])  # another country's
        self.assertIn("ann_token", play["characters"]["TST_ann"])
        self.assertEqual({k: play["techs"]["first_tech"][k] for k in ("cost", "year", "folder", "to")},
                         {"cost": 2, "year": 1937, "folder": "industry_folder", "to": ["second_tech"]})
        self.assertIn("research_speed_factor", play["techs"]["first_tech"]["mods"])
        self.assertEqual((list(play["bops"]), list(play["guis"]), sorted(play["windows"])), (["TST_scale"], ["TST_bank"], ["TST_bank_window", "TST_bill"]))
        self.assertEqual(play["pictures"], {"GFX_coin": {"file": "gfx/coin.dds", "frames": 2, "w": 8, "h": 4}})

    def test_pictures_and_texts_of_windows_are_found_however_they_are_written(self):
        self.write(self.mod, {
            "common/scripted_guis/t.txt": 'scripted_gui = { TST_bank = { context_type = player_context window_name = "TST_bank_window" '
                                          'properties = { level = { image = "GFX_level_[?TST_lvl|0]" } } } }',
            "common/scripted_triggers/t.txt": "outer_check = { inner_check = yes }\ninner_check = { has_war = no }",
            "common/scripted_localisation/t.txt": "defined_text = { name = GetMood text = { trigger = { outer_check = yes } localization_key = TST_good } }",
            "localisation/english/w_l_english.yml": 'l_english:\n TST_note:0 "[GetMood]"\n TST_good:0 "Good"\n',
            "interface/t.gui": 'guiTypes = { containerWindowType = { name = "TST_bank_window" background = { name = "bg" quadTextureSprite = "GFX_panel" } '
                               'iconType = { name = "level" spriteType = "GFX_level_0" } instantTextBoxType = { name = "note" text = "TST_note" } } }',
            "interface/t.gfx": 'spriteTypes = { spriteType = { name = "GFX_level_0" texturefile = "gfx//interface//level0.dds" } '
                               'spriteType = { name = "GFX_level_1" texturefile = "gfx\\\\interface\\\\level1.dds" } spriteType = { name = "GFX_other" texturefile = "gfx/interface/level1.dds" } '
                               'corneredTileSpriteType = { name = "GFX_panel" texturefile = "gfx/interface/panel.dds" borderSize = { x = 1 y = 1 } } }',
        })
        (self.mod / "gfx/interface").mkdir(parents=True, exist_ok=True)
        for name, width in (("level0", 8), ("level1", 8), ("panel", 16)):
            (self.mod / f"gfx/interface/{name}.dds").write_bytes(dds(bytes(4 * width * 4), size=(width, 4)))
        play = self.play()
        self.assertEqual({name: (p["file"], p["w"]) for name, p in play["pictures"].items()},
                         {"GFX_level_0": ("gfx/interface/level0.dds", 8), "GFX_level_1": ("gfx/interface/level1.dds", 8), "GFX_panel": ("gfx/interface/panel.dds", 16)})
        self.assertIn("inner_check", play["triggers"])
        bundle = server.build_ref_bundle("WORKTREE", "WORKTREE")
        self.assertEqual(bundle["spriteMap"]["GFX_level_0"], "gfx/interface/level0.dds")
        version = server.asset_version(bundle)
        (self.mod / "gfx/interface/panel.dds").write_bytes(dds(bytes(4 * 32 * 4), size=(32, 4)))
        self.assertNotEqual(server.asset_version(server.build_ref_bundle("WORKTREE", "WORKTREE")), version)
        self.assertEqual(self.play()["pictures"]["GFX_panel"]["w"], 32)

    def test_every_folder_that_is_asked_for_is_read(self):
        named = set(re.findall(r'"((?:common|history|map|gfx|interface|events)(?:/[a-z_]+)*)"', inspect.getsource(server._play_library)))
        named |= {*server.INSTITUTIONS.values(), *server.RULE_FILES.values()}
        missing = {f for f in named if not any(f == s or f.startswith(s + "/") for s in server.SOURCE_FOLDERS)}
        self.assertEqual(missing, set())

    def test_rules_of_the_mod_for_the_computer_the_peace_and_diplomacy(self):
        self.write(self.mod, {
            "common/ai_strategy/t.txt": "TST_love = { enable = { tag = TST } ai_strategy = { type = befriend id = OTH value = 50 } }",
            "common/technology_sharing/t.txt": "technology_sharing_group = { id = TST_minds name = TST_minds research_sharing_per_country_bonus = 0.1 available = { always = yes } }",
            "common/peace_conference/cost_modifiers/t.txt": "peace_action_modifiers = { TST_cheap = { category = ideology peace_action_type = puppet enable = { ROOT = { TST_check = yes } } cost_multiplier = 0.5 } }",
            "common/peace_conference/ai_peace/t.txt": "peace_ai_desires = { TST_greed = { peace_action_type = { take_states } enable = { always = yes } ai_desire = 60 } }",
            "common/scripted_diplomatic_actions/t.txt": "scripted_diplomatic_actions = { TST_gift = { visible = { NOT = { tag = ROOT } } requires_acceptance = no complete_effect = { TST_give = yes } } }",
            "common/scripted_triggers/t.txt": "TST_check = { has_war = no }", "common/scripted_effects/t.txt": "TST_give = { add_stability = 0.1 }",
            "localisation/english/w_l_english.yml": 'l_english:\n TST_GIFT_TITLE:0 "A gift"\n TST_GIFT_ACTION_DESC:0 "For a friend"\n',
        })
        play = self.play()
        self.assertEqual([list(play[k]) for k in ("strategies", "sharing", "peacePrices", "peaceWishes", "motions")], [["TST_love"], ["TST_minds"], ["TST_cheap"], ["TST_greed"], ["TST_gift"]])
        self.assertTrue({"TST_check"} <= play["triggers"].keys() and {"TST_give"} <= play["effects"].keys())
        self.assertEqual((play["loc"]["TST_GIFT_TITLE"], play["loc"]["TST_GIFT_ACTION_DESC"]), ("A gift", "For a friend"))

    def test_songs_and_sounds_of_the_mod_are_found_and_sent(self):
        self.write(self.mod, {
            "music/t.asset": 'music = { name = "TST_march" file = "march.ogg" volume = 0.8 }\nmusic = { name = "TST_other" file = "march.ogg" }',
            "sound/deep/t.asset": 'sound = { name = "TST_bell_file" file = "Bell.wav" }\nsoundeffect = { name = "TST_bell" sounds = { sound = TST_bell_file sound = TST_none } }',
            "music/march.ogg": "OggS", "sound/deep/bell.wav": "RIFF",
            "common/national_focus/x.txt": 'focus_tree = { id = t country = { factor = 0 modifier = { add = 10 tag = TST } } focus = { id = TST_a x = 0 y = 0 cost = 1 completion_reward = { play_song = "TST_march" sound_effect = TST_bell } } }',
        })
        self.assertEqual(self.play()["sounds"], {"songs": {"TST_march": {"files": ["music/march.ogg"], "v": 0.8}}, "effects": {"TST_bell": {"files": ["sound/deep/bell.wav", None], "v": 1}}})

    def test_texts_that_only_a_window_names_are_found_and_every_flag_is_sent(self):
        self.write(self.mod, {
            "common/scripted_guis/t.txt": 'scripted_gui = { TST_bank = { context_type = selected_state_context window_name = "TST_bank_window" '
                                          'properties = { level = { image = "[Root.GetPicture]" } } } }',
            "common/scripted_localisation/t.txt": "defined_text = { name = GetMood text = { localization_key = TST_good } }\n"
                                                  "defined_text = { name = GetPicture text = { localization_key = GFX_a } }\n"
                                                  "defined_text = { name = GetNothing text = { localization_key = TST_bad } }",
            "interface/t.gui": 'guiTypes = { containerWindowType = { name = "TST_bank_window" iconType = { name = "level" } '
                               'instantTextBoxType = { name = "note" text = "[From.GetMood]" } } }',
        })
        for name in ("TST", "OTH_fascism", "ZZZ"):
            (self.mod / "gfx/flags").mkdir(parents=True, exist_ok=True)
            (self.mod / f"gfx/flags/{name}.tga").write_bytes(b"")
        play = self.play()
        self.assertEqual(sorted(play["scriptedTexts"]), ["GetMood", "GetPicture"])
        self.assertIn("TST_bank", play["guis"])
        self.assertEqual(sorted(f.rsplit("/", 1)[1] for f in play["flags"] if "TST" in f or "OTH" in f or "ZZZ" in f), [f"{n}.tga" for n in ("OTH_fascism", "TST") if n[:3] in {*play["tags"], "TST"}])

    def test_a_mod_without_a_map_has_none(self):
        bundle = server.build_ref_bundle("WORKTREE", "WORKTREE")
        self.assertEqual((self.play()["map"], server.make_picture("WORKTREE", bundle)), ("", None))

    def test_the_map_of_states_is_read_from_the_provinces(self):
        bundle = lambda: server.build_ref_bundle("WORKTREE", "WORKTREE")
        info = lambda: server.map_info("WORKTREE", bundle())
        sea, a, b, c, waste = (0, 0, 9), (10, 0, 0), (0, 20, 0), (0, 0, 30), (40, 40, 40)
        table = "0;0;0;0;land;false;unknown;0\n1;0;0;9;sea;true;ocean;0\n2;10;0;0;land;false;hills;1\n3;0;20;0;land;false;hills;1\n4;0;0;30;land;false;hills;1\n5;40;40;40;land;false;hills;1\n"
        self.write(self.game, {
            "map/default.map": 'definitions = "definition.csv"\nprovinces = "provinces.bmp"\n',
            "map/definition.csv": table,
            "history/states/7-A.txt": "state = { id = 7 provinces = { 2 3 } history = { owner = TST victory_points = { 3 20 } victory_points = { 2 5 } } }",
            "history/states/9-B.txt": "state = { id = 9 provinces = { 4 } history = { owner = TST } }",
            "common/countries/colors.txt": "TST = { color = rgb { 200 100 50 } } BAD = { color = { 1 . } } ODD = { color = rgb { a b c } }",
            "localisation/english/towns_l_english.yml": '\ufeffl_english:\n VICTORY_POINTS_3:0 "Hilltop"\n',
        })
        rows = [[sea, a, b], [c, c, waste]]
        (self.game / "map/provinces.bmp").write_bytes(bmp(rows))
        first = info()
        self.assertEqual((first["states"], first["colours"]["TST"]), ([[7, "2 3"], [9, "4"]], [200, 100, 50]))
        self.assertEqual(sorted(first["towns"]), [[2, 5, ""], [3, 20, "Hilltop"]])
        picture = lambda: unpack_map(server.make_picture("WORKTREE", bundle()).read_bytes())
        self.assertEqual(picture(), ((3, 2), table.encode(), [p for row in rows for p in row]))
        # The mod moves a province to another state: the same picture, another list.
        self.write(self.mod, {"history/states/7-A.txt": "state = { id = 7 provinces = { 2 } }", "history/states/9-B.txt": "state = { id = 9 provinces = { 3 4 } }"})
        second = info()
        self.assertEqual((second["states"], second["picture"], second["v"] == first["v"]), ([[7, "2"], [9, "3 4"]], first["picture"], False))
        # And draws a map of its own.
        (self.mod / "map").mkdir()
        (self.mod / "map/provinces.bmp").write_bytes(bmp([[a, a, a, a]]))
        self.assertNotEqual(info()["picture"], second["picture"])
        self.assertEqual(picture()[2], [a] * 4)
        for broken in (b"not a picture", b"", bmp([[a, a, a, a]])[:-3]):
            (self.mod / "map/provinces.bmp").write_bytes(broken)
            self.assertIsNone(server.make_picture("WORKTREE", bundle()))

    def test_a_map_too_wide_for_the_graphics_card_is_halved(self):
        a, b = (10, 0, 0), (0, 20, 0)
        for wide, want in ((server.MAP_WIDTH, server.MAP_WIDTH), (server.MAP_WIDTH + 2, server.MAP_WIDTH // 2 + 1)):
            out = io.BytesIO()
            self.assertTrue(server.pack_picture(bmp([[a, b] * (wide // 2)] * 2), b"", out))
            self.assertEqual(unpack_map(out.getvalue())[0][0], want)

    def test_a_copied_archetype_has_the_models_of_its_original(self):
        self.write(self.mod, {"common/units/equipment/tanks.txt": (
            "duplicate_archetypes = { heavy_gun = { archetype = heavy build_cost_ic = 9 } } "
            "equipments = { heavy = { is_archetype = yes build_cost_ic = 5 } heavy_1 = { archetype = heavy year = 1936 } }")})
        equipment = self.play()["equipment"]
        self.assertEqual((equipment["heavy_gun"]["cost"], equipment["heavy_gun_1"]["of"], equipment["heavy_gun_1"]["like"]), (9, "heavy_gun", "heavy_1"))

    def test_equipment_units_and_armies_are_read(self):
        self.write(self.mod, {
            "common/units/equipment/guns.txt": "@price = 0.5\nequipments = { rifle = { is_archetype = yes is_buildable = no type = infantry build_cost_ic = @price resources = { steel = 2 } } "
                                               "rifle_1 = { archetype = rifle year = 1936 active = yes } free_rifle = { archetype = rifle parent = rifle_1 build_cost_ic = 0 resources = { } } "
                                               "boat = { is_archetype = yes interface_category = interface_category_screen_ships module_slots = { front = { } } } }",
            "common/units/equipment/modules/m.txt": "equipment_modules = { cannon = { add_stats = { build_cost_ic = 40 } multiply_stats = { build_cost_ic = 0.1 } build_cost_resources = { steel = 1 } } }",
            "common/units/foot.txt": "sub_units = { foot = { manpower = 1000 training_time = 90 need = { rifle = 100 } } }",
            "history/units/TST_1936.txt": 'division_template = { name = "Guard" regiments = { foot = { x = 0 y = 0 } } } '
                                          'units = { division = { division_template = "Guard" location = 1 } division = { division_template = "Guard" } } instant_effect = { add_stability = 0.1 }',
            "history/countries/TST - Test.txt": 'capital = 1\nset_oob = "TST_1936"\n',
            "common/defines/mod.lua": "NDefines.NProduction.BASE_FACTORY_SPEED_MIL = 6 -- was 4.5\n-- NDefines.NProduction.BASE_FACTORY_SPEED_NAV = 9\n--[[ BASE_FACTORY_SPEED = 1\n]]\nNDefines.NOther.UNKNOWN = 3\n",
        })
        self.write(self.game, {"common/defines/00_defines.lua": "NDefines = { NProduction = { BASE_FACTORY_SPEED_MIL = 4.5, BASE_FACTORY_SPEED = 5, }, }"})
        play = self.play()
        kit = play["equipment"]
        self.assertEqual((kit["rifle"]["cost"], kit["rifle"]["res"], kit["rifle"]["arch"], kit["rifle_1"]["of"], kit["rifle_1"]["on"]), (0.5, {"steel": 2}, 1, "rifle", 1))
        self.assertNotIn("cost", kit["rifle_1"])  # it has the price of its archetype...
        self.assertEqual((kit["free_rifle"]["cost"], kit["free_rifle"]["res"], kit["free_rifle"]["from"]), (0, {}, "rifle_1"))  # ...this one a price of its own
        self.assertEqual((kit["boat"]["sea"], kit["boat"]["parts"], kit["cannon"]), (1, 1, {"mod": 1, "cost": 40, "times": 0.1, "res": {"steel": 1}}))
        self.assertEqual(play["units"], {"foot": {"mp": 1000, "days": 90, "need": {"rifle": 100}}})
        self.assertEqual((play["orders"]["TST_1936"]["divisions"], play["orders"]["TST_1936"]["run"].strip()), ({"Guard": 2}, "add_stability = 0.1"))
        self.assertEqual(play["defines"], {"BASE_FACTORY_SPEED_MIL": 6, "BASE_FACTORY_SPEED": 5})

    def test_a_changed_file_is_seen(self):
        self.assertIn("0.5", self.play()["ideas"]["shared_spirit"]["body"])
        self.write(self.mod, {"common/ideas/a.txt": "ideas = { country = { shared_spirit = { modifier = { stability_factor = 0.75 } } } }"})
        self.assertIn("0.75", self.play()["ideas"]["shared_spirit"]["body"])
        self.write(self.mod, {"common/ideas/new.txt": "ideas = { country = { old_spirit = { } } }"})
        self.assertIn("old_spirit", self.play()["ideas"])

    def test_a_tree_takes_in_shared_focuses_of_another_file_and_a_file_can_hold_many_trees(self):
        focus = lambda name, more="", kind="focus": f"{kind} = {{ id = {name} x = 1 y = 1 cost = 1 {more} }}\n"
        tree = lambda name, country, body: f"focus_tree = {{\nid = {name}\ncountry = {{ factor = 0 modifier = {{ add = 10 {country} }} }}\n{body}}}\n"
        folder = self.mod / "common/national_focus"
        (folder / "a_shared.txt").write_text(
            focus("SH_root", kind="shared_focus") + focus("SH_next", "prerequisite = { focus = SH_root } relative_position_id = SH_root", "shared_focus")
            + focus("SH_other", kind="shared_focus") + focus("JO_root", kind="joint_focus"), encoding="utf-8")
        (folder / "many.txt").write_text(
            tree("one", "tag = AAA", focus("AAA_x", "relative_position_id = SH_root") + "shared_focus = SH_root\njoint_focus = JO_root\n")
            + tree("two", "OR = { tag = BBB original_tag = CCC }", focus("BBB_x")) + tree("later", "tag = BBB has_country_flag = turned", focus("BBB_y")), encoding="utf-8")
        trees = server.build_ref_bundle("WORKTREE", "WORKTREE")["trees"]
        ids = {k: [f["id"] for f in t["focuses"]] for k, t in trees.items()}
        self.assertEqual(ids["AAA"], ["AAA_x", "SH_root", "JO_root", "SH_next"])
        self.assertEqual({f["id"]: (f["x"], f["y"], f.get("kind", "")) for f in trees["AAA"]["focuses"]},
                         {"AAA_x": (2, 2, ""), "SH_root": (1, 1, "shared_focus"), "JO_root": (1, 1, "joint_focus"), "SH_next": (2, 2, "shared_focus")})
        self.assertEqual((ids["BBB"], ids["CCC"], trees["CCC"]["like"], trees["BBB"]["tag"]), (["BBB_x"], ["BBB_x"], "BBB", "BBB"))
        self.assertEqual([f.get("from", "") for f in trees["AAA"]["focuses"]], ["", *["common/national_focus/a_shared.txt"] * 3])
        self.assertIn(["BBB_y"], ids.values())
        self.assertIn(["SH_other"], ids.values())  # nobody takes it in: shown by itself
        self.assertIn("TST_a", ids["TST"])
        bundle = server.build_ref_bundle("WORKTREE", "WORKTREE")
        issues = server.check_mod("WORKTREE", bundle, server.file_versions("WORKTREE", server.CHECKED_FOLDERS))["issues"]
        self.assertEqual([i[2:] for i in issues if i[1] == "no-tree"], [["common/national_focus/a_shared.txt", 3, "SH_other"]])

    def test_a_tree_goes_back_to_its_place_when_shared_focuses_stay_behind(self):
        self.write(self.mod, {
            "common/national_focus/a_shared.txt": "shared_focus = { id = SH_1 x = 4 y = 0 }\nshared_focus = { id = SH_2 x = -11 y = 1 relative_position_id = SH_1 prerequisite = { focus = SH_1 } }\n",
            "common/national_focus/AAA_focus.txt": "focus_tree = { id = AAA_tree country = { factor = 0 modifier = { add = 10 tag = AAA } } shared_focus = SH_1\n focus = { id = AAA_1 x = 0 y = 0 } focus = { id = AAA_2 x = 4 y = 0 } }\n",
        })
        tree = server.build_ref_bundle("WORKTREE", "WORKTREE")["trees"]["AAA"]
        self.assertEqual({f["id"]: f["x"] for f in tree["focuses"]}, {"AAA_1": 7, "AAA_2": 11, "SH_1": 11, "SH_2": 0})
        self.assertEqual(tree["shift"], [7, 0])

    def test_a_country_gets_the_tree_that_is_meant_most_for_it(self):
        tree = lambda name, country: f"focus_tree = {{ id = {name} country = {{ factor = 0 {country} }} focus = {{ id = {name}_f x = 0 y = 0 }} }}\n"
        self.write(self.mod, {
            "common/national_focus/BBB_focus.txt": tree("own", "modifier = { add = 5 tag = BBB }"), "common/national_focus/CCC_focus.txt": tree("small", "modifier = { add = 5 tag = CCC }"),
            "common/national_focus/ZZZ_focus.txt": tree("large", "modifier = { add = 20 OR = { tag = ZZZ tag = BBB } } modifier = { add = 5 tag = CCC }"),
        })
        trees = server.build_ref_bundle("WORKTREE", "WORKTREE")["trees"]
        self.assertEqual([(server.tree_id(trees[t]["head"]), trees[t].get("like", "")) for t in ("ZZZ", "BBB", "CCC")], [("large", ""), ("large", "ZZZ"), ("small", "")])
        self.assertIn("own", [server.tree_id(t["head"]) for t in trees.values()])  # still there, under another name

    def test_the_checker_knows_people_tags_with_a_dot_and_capitals_and_reads_histories(self):
        self.write(self.mod, {
            "common/characters/c.txt": "characters = { AAA_dude = { name = AAA_dude } }\n",
            "common/ideas/caps.txt": "ideas = { country = { loud = { modifier = { STABILITY_FACTOR = 0.1 MONTHLY_POPULATION = 0.1 no_such_thing = 1 } } } }\n",
            "history/countries/AAA - A.txt": "country_event = q.22\n",
            "events/q.txt": "add_namespace = q\n" + "".join(f"country_event = {{ id = q.{n} is_triggered_only = yes title = a option = {{ name = a }} }}\n" for n in (22, 23, 24, 25)),
            "common/scripted_effects/e.txt": """try_all = {
\tAAA_dude = { add_trait = { trait = x } no_such_command = yes }
\tAAA_nobody = { set_country_flag = x }
\tGER.overlord = { add_political_power = 1 }
\tevery_country_with_original_tag = { original_tag_to_check = GER add_political_power = 1 }
\tstart_border_war = { attacker = { state = 1 on_win = q.23 on_lose = q.24 } defender = { state = 2 on_win = q.99 on_cancel = q.24 } }
}
""",
        })
        bundle = server.build_ref_bundle("WORKTREE", "WORKTREE")
        issues = [i for i in server.check_mod("WORKTREE", bundle, server.file_versions("WORKTREE", server.CHECKED_FOLDERS))["issues"]]
        self.assertEqual(sorted((i[1], i[3], i[4]) for i in issues if i[2].endswith("effects/e.txt")), [("no-command", 2, "no_such_command"), ("no-command", 3, "AAA_nobody"), ("unknown", 6, "event")])
        self.assertEqual([i[4] for i in issues if i[1] == "no-modifier"], ["no_such_thing"])
        self.assertEqual([i[4] for i in issues if i[1] == "not-called" and i[4].startswith("q.")], ["q.25"])

    def test_the_continuous_focuses_of_a_country_reach_the_page(self):
        self.write(self.mod, {"common/continuous_focus/c.txt": """continuous_focus_palette = {
\tid = ours country = { factor = 0 modifier = { add = 5 original_tag = TST } }
\tfocus = { id = TST_drill daily_cost = 1 modifier = { army_attack_factor = 0.1 no_such_thing = 1 } select_effect = { no_such_command = yes } }
}
continuous_focus_palette = { id = theirs country = { factor = 0 modifier = { add = 5 original_tag = AAA } } focus = { id = AAA_drill } }
"""})
        bundle = server.build_ref_bundle("WORKTREE", "WORKTREE")
        found = server.build_play_data("WORKTREE", bundle, "TST", "en")["palettes"]
        self.assertEqual([p.split()[2] for p in found], ["ours"])
        issues = server.check_mod("WORKTREE", bundle, server.file_versions("WORKTREE", server.CHECKED_FOLDERS))["issues"]
        self.assertEqual({(i[1], i[3], i[4]) for i in issues if i[2].endswith("continuous_focus/c.txt")},
                         {("no-modifier", 3, "no_such_thing"), ("no-command", 3, "no_such_command"), ("no-text", 3, "TST_drill"), ("no-text", 5, "AAA_drill")})

    def test_a_file_saved_during_a_build_is_not_missed(self):
        parse, path = server.read_focus_file, self.mod / "common/national_focus/t.txt"

        def saved_meanwhile(*args):
            path.write_text(path.read_text(encoding="utf-8").replace("cost = 1 ", "cost = 22 "), encoding="utf-8")
            return parse(*args)
        with mock.patch.object(server, "read_focus_file", saved_meanwhile):
            first = server.build_ref_bundle("WORKTREE", "WORKTREE")
        self.assertEqual(str(first["trees"]["TST"]["focuses"][0]["cost"]), "1")
        again = server.build_ref_bundle("WORKTREE", "WORKTREE")
        self.assertEqual(str(again["trees"]["TST"]["focuses"][0]["cost"]), "22")

    def test_old_versions_of_a_file_do_not_pile_up(self):
        for i in range(20):
            self.write(self.mod, {"localisation/english/b_l_english.yml": f'l_english:\n TST_a:0 "Title {i} {"x" * i}"\n'})
            bundle = server.build_ref_bundle("WORKTREE", "WORKTREE")
        self.assertEqual(bundle["trees"]["TST"]["focuses"][0]["title"], f'Title 19 {"x" * 19}')
        self.assertLessEqual(max(map(len, server._PARSED.values())), server.PARSED_VERSIONS)

    def test_a_branch_is_read_from_git(self):
        def git(*args):
            subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=self.mod, check=True, capture_output=True)
        git("init", "-b", "main")
        git("add", "-A")
        git("commit", "-m", "first")
        self.configure({"gamePath": str(self.game)})
        self.write(self.mod, {"common/ideas/a.txt": "ideas = { country = { shared_spirit = { modifier = { stability_factor = 0.9 } } } }"})
        commit = subprocess.run(["git", "rev-parse", "main"], cwd=self.mod, check=True, capture_output=True, text=True).stdout.strip()
        self.assertIn("0.5", self.play("local/main", commit)["ideas"]["shared_spirit"]["body"])
        self.assertIn("0.9", self.play()["ideas"]["shared_spirit"]["body"])


class ReadyWorldTest(unittest.TestCase):
    """The play tab without the game: the studio's own world, and the mod over it."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(self.tmp.cleanup)
        self.mod, data = Path(self.tmp.name) / "mod", Path(self.tmp.name) / "data"
        self.mod.mkdir()
        server.configure({"gamePath": False}, self.mod, data, data / ".studio_token")
        patch = mock.patch.object(server, "_BUNDLE_CHECK_SECONDS", 0)
        patch.start()
        self.addCleanup(patch.stop)

    def bundle(self):
        return server.build_ref_bundle("WORKTREE", "WORKTREE")

    def play(self, tag="TUR", lang="tr", extra=True, **more):
        return server.build_play_data("WORKTREE", self.bundle(), tag, lang, extra=extra, **more)

    def test_a_mod_is_not_mixed_with_the_ready_made_content(self):
        for full in (False, True):
            play = self.play(extra=False, full=full)
            self.assertEqual((play["tree"], play["history"], play["events"], play["decisions"], play["onActions"], play.get("trees", {})), (None, [], [], [], [], {}))
            self.assertEqual([i for i, idea in play["ideas"].items() if not idea["law"] and idea["cat"] != "country"], [])
            self.assertTrue(play["states"] and play["techs"] and any(idea["law"] for idea in play["ideas"].values()))  # the rules stay
        with mock.patch.object(server, "MOD_ROOT", self.mod.parent / server.NO_MOD_FOLDER):
            self.assertFalse(server.only_the_mod(False))  # without a mod there is nothing else to play with

    def test_every_country_can_be_played_without_any_mod(self):
        found = server.ready_countries("WORKTREE", self.bundle(), "tr")
        self.assertEqual([date.split(".")[0] for date, _name in found["dates"]], ["1936", "1939"])
        countries = {c["tag"]: c for c in found["countries"]}
        self.assertGreater(len(countries), 75)
        self.assertEqual((countries["TUR"]["name"], countries["TUR"]["own"], countries["SWE"]["own"]), ("Türkiye", True, False))
        self.assertEqual(len(countries["AUS"]["at"]), 1)  # Austria is gone in 1939
        self.assertTrue(all(c["colour"] and at[0] and at[5] for c in countries.values() for at in c["at"].values()))
        play = self.play()
        self.assertEqual((play["hasGame"], play["readyMade"]), (False, True))
        ids = {f["id"] for f in play["tree"]["focuses"]}
        self.assertTrue(ids and all(p in ids for f in play["tree"]["focuses"] for group in f["prereqs"] for p in group))
        self.assertTrue(play["history"] and all(day["t"] != "TUR" for day in play["history"]))
        full = self.play(full=True)["history"]
        self.assertGreater(len(full), len(play["history"]) + 5)  # some days are only for a world where all play their trees
        self.assertEqual(len({(f["x"], f["y"]) for f in play["tree"]["focuses"]}), len(ids))
        for section in ("techs", "equipment", "units", "ideas", "nations", "armies"):
            self.assertTrue(play[section], section)
        states = {str(s["id"]) for s in play["states"]}
        self.assertEqual(states, {str(s[0]) for s in server.map_info("WORKTREE", self.bundle(), "tr")["states"]})

    def test_doctrines_commanders_ships_planes_and_seas_are_there(self):
        play = self.play("GER")
        doctrines = {k: t for k, t in play["techs"].items() if t.get("doc")}
        self.assertEqual({t["doc"] for t in doctrines.values()}, {"army", "navy", "air"})
        self.assertTrue(all(t["xp"] > 0 and play["loc"].get(k) for k, t in doctrines.items()))
        roles = " ".join(play["characters"].values())
        for role in ("corps_commander", "field_marshal", "navy_leader"):
            self.assertIn(role, roles)
        army = play["orders"]["GER_1936"]
        for kind in ("ships", "planes"):
            self.assertTrue(sum(army[kind].values()) > 20 and all(word in play["equipment"] for key in army[kind] for word in key.split()[-1:]), kind)
        info = server.map_info("WORKTREE", self.bundle(), "tr")
        self.assertGreater(len(info["seas"]), 40)
        self.assertTrue(all(name and len(points) >= 2 and len(points) % 2 == 0 and all(-0.01 < x < 1.01 for x in points) for name, *points in info["seas"]))
        names = [name for name, *_points in server.map_info("WORKTREE", self.bundle(), "en")["seas"]]
        self.assertFalse([n for n in names if n.startswith("WORLD_")])
        self.assertEqual(len(names), len(set(names)))

    def test_only_a_doctrine_is_a_doctrine(self):
        text = '''technologies = {
            radar = { research_cost = 1.5 start_year = 1936 xp_research_type = navy xp_boost_cost = 25 xp_research_bonus = 1.0 }
            free_way = { doctrine = yes xp_research_type = air xp_unlock_cost = 0 infantry = { supply_consumption = -0.1 } }
            old_way = { doctrine = yes }
        }'''
        techs = server.parse_technologies(text, "")
        self.assertEqual([(techs[k].get("doc"), techs[k].get("xp")) for k in ("radar", "free_way", "old_way")], [(None, None), ("air", 0), ("army", 100)])
        self.assertIn("supply_consumption_factor = -0.1", techs["free_way"]["mods"])

    def test_the_names_follow_the_language(self):
        names = [next(c["name"] for c in server.ready_countries("WORKTREE", self.bundle(), lang)["countries"] if c["tag"] == "GER") for lang in ("tr", "en")]
        self.assertEqual(names, ["Almanya", "Germany"])

    def test_the_states_of_a_mod_are_laid_on_the_ready_made_map(self):
        def state(sid, name, owner, more=""):
            return f'state = {{ id = {sid} name = "{name}" manpower = 777 state_category = city history = {{ owner = {owner} add_core_of = {owner} {more} }} provinces = {{ 1 2 }} }}'
        before = len(self.play()["states"])
        GameFolderTest.write(self.mod, {
            "common/country_tags/t.txt": 'TST = "countries/t.txt"', "common/countries/t.txt": "color = { 1 2 3 }",
            "history/states/49-Turkey.txt": state(49, "STATE_49", "TST"), "history/states/3000-Nowhere.txt": state(3000, "STATE_3000", "TST"),
            "history/countries/TST - Test.txt": "capital = 49 set_politics = { ruling_party = neutrality } oob = TST_army", "history/units/TST_army.txt":
                'division_template = { name = "Guard" regiments = { infantry = { x = 0 y = 0 } } } units = { division = { location = 2 division_template = "Guard" } }',
            "localisation/english/t_l_english.yml": '\ufeffl_english:\n VICTORY_POINTS_11:0 "Elsewhere"\n',
        })
        play = self.play("TST")
        self.assertEqual(len(play["states"]), before + 1)  # its own number has no land, but scripts can work with it
        mine = [s for s in play["states"] if s["owner"] == "TST"]
        self.assertEqual([(s["id"], s["mp"], s.get("ours")) for s in mine], [(49, 777, None), (3000, 777, None)])
        self.assertTrue(all(s.get("ours") for s in play["states"] if s["owner"] != "TST"))
        self.assertEqual(play["orders"]["TST_army"]["at"], {3000: {"Guard": 1}})  # by the provinces that the mod lists
        info = server.map_info("WORKTREE", self.bundle(), "tr")
        ground = {s[0]: s[1] for s in info["states"]}
        self.assertTrue(ground[49] and not ground[3000])
        self.assertNotIn("Elsewhere", [t[2] for t in info["towns"]])  # that is a town of the game's map and not of ours
        self.assertEqual([c["at"]["1936.1.1.12"][0] for c in server.ready_countries("WORKTREE", self.bundle(), "tr")["countries"] if c["tag"] == "TST"], [2])

    def test_every_state_number_of_the_game_is_on_the_ready_made_map(self):
        states = {s["id"]: s for s in self.play()["states"]}
        self.assertEqual(sorted(states), list(range(1, 1082)))
        self.assertEqual({n: states[n]["owner"] for n in (49, 64, 126, 16, 114, 361, 613)}, {49: "TUR", 64: "GER", 126: "ENG", 16: "FRA", 114: "ITA", 361: "USA", 613: "CHI"})
        info = server.map_info("WORKTREE", self.bundle(), "tr")
        self.assertTrue(all(provinces for _sid, provinces in info["states"]))
        names = {s["name"]: s["id"] for s in states.values()}
        self.assertEqual(names["STATE_49"], 49)

    def test_a_mod_with_its_own_map_keeps_only_its_own_states(self):
        server.configure({"gamePath": False}, DEMO, Path(self.tmp.name) / "data", Path(self.tmp.name) / "data" / ".studio_token")
        play = self.play("DMO")
        self.assertEqual((len(play["states"]), play["history"], sorted(play["tags"])), (5, [], ["DMN", "DMO"]))
        self.assertEqual({c["tag"] for c in server.ready_countries("WORKTREE", self.bundle(), "tr")["countries"]}, {"DMO", "DMN"})

    def test_it_can_be_turned_off(self):
        data = Path(self.tmp.name) / "data"
        server.configure({"gamePath": False, "readyWorld": False}, self.mod, data, data / ".studio_token")
        self.assertEqual(server.ready_countries("WORKTREE", self.bundle(), "tr"), {"dates": [], "countries": []})
        self.assertEqual((self.play()["states"], self.play().get("readyMade")), ([], None))


class InstitutionsTest(unittest.TestCase):
    """Organizations, special projects, the agency and what factions want, as the page gets them."""
    def play(self, tag):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            server.configure({"gamePath": False}, DEMO, Path(tmp), Path(tmp) / ".studio_token")
            return server.build_play_data("WORKTREE", server.build_ref_bundle("WORKTREE", ""), tag)

    def test_a_country_gets_what_it_may_have(self):
        mine, other = self.play("DMO"), self.play("DMN")
        self.assertEqual(set(mine["orgs"]), {"DMO_harbour_works_organization", "DMO_hill_foundry_organization"})
        self.assertEqual(set(mine["projects"]), {"DMO_storm_signals", "DMO_mountain_guns"})
        self.assertEqual((other["orgs"], other["projects"]), ({}, {}))
        for kind in ("orgPolicies", "rewards", "specs", "agency", "alliances"):
            self.assertTrue(mine[kind] and mine[kind] == other[kind], kind)

    def test_a_tree_that_a_script_loads_brings_what_it_needs(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            mod = Path(tmp) / "mod"
            tree = lambda name, fid, reward: f"focus_tree = {{ id = {name} focus = {{ id = {fid} x = 0 y = 0 cost = 1 completion_reward = {{ {reward} }} }} }}"
            for rel, text in {
                "common/national_focus/TST_focus.txt": tree("first_tree", "TST_a", "country_event = tst.1"),
                "common/national_focus/OTH_focus.txt": tree("second_tree", "OTH_a", "add_ideas = only_there"),
                "common/national_focus/UNU_focus.txt": tree("third_tree", "UNU_a", "add_ideas = nobody_asks"),
                "events/t.txt": "add_namespace = tst\ncountry_event = { id = tst.1 is_triggered_only = yes option = { name = a load_focus_tree = { tree = second_tree } } }",
                "common/ideas/i.txt": "ideas = { country = { only_there = { modifier = { stability_factor = 0.1 } } nobody_asks = { } } }",
            }.items():
                (mod / rel).parent.mkdir(parents=True, exist_ok=True)
                (mod / rel).write_text(text, encoding="utf-8")
            server.configure({"gamePath": False, "readyWorld": False}, mod, Path(tmp), Path(tmp) / ".studio_token")
            play = server.build_play_data("WORKTREE", server.build_ref_bundle("WORKTREE", ""), "TST")
        self.assertIn("second_tree", play["loads"])
        self.assertNotIn("third_tree", play["loads"])
        self.assertEqual([i for i in ("only_there", "nobody_asks") if i in play["ideas"]], ["only_there"])

    def test_the_constants_of_a_file_are_put_in(self):
        body = self.play("DMO")["orgs"]["DMO_harbour_works_organization"]
        self.assertNotIn("@", body)
        self.assertRegex(body, r"soft_attack\s*=\s*0\.05")
        ideas = server.blocks_in("@one = 3\n@two = 0.5\nthing = { a = @one b = @two c = @three }\n")
        self.assertEqual([" ".join(body.split()) for name, body in ideas if name == "thing"], ["a = 3 b = 0.5 c = @three"])
        (focus,), _head = server.parse_focus_tree_text("@col = 3\nfocus_tree = { id = t focus = { id = A x = @col y = 1 cost = @col completion_reward = { add_political_power = @col } } }", {}, {})
        self.assertEqual((focus["x"], focus["cost"], focus["reward"]), (3, 3, "add_political_power = 3"))
        (event,) = server.parse_events_text("@one = 0.1\ncountry_event = { id = t.1 option = { name = a add_stability = @one } }", {}, "events/t.txt")
        self.assertEqual(event["options"][0]["effect"], "add_stability = 0.1")


class ModCheckTest(unittest.TestCase):
    """What modcheck.py finds in the files of a mod, with its file and line."""
    FOCUS = """focus_tree = {
	id = tst_tree
	focus = {
		id = TST_one
		x = 1
		y = 0
		cost = 5
		completion_reward = { country_event = tst.1 }
	}
	focus = {
		id = TST_two
		x = 2
		y = 0
		cost = 5
		prerequisite = { focus = TST_onee }
	}
}
"""
    EVENTS = """add_namespace = tst
country_event = {
	id = tst.1
	title = tst.1.t
	desc = tst.1.d
	is_triggered_only = yes
	option = { name = tst.1.a }
}
"""
    TEXTS = 'l_english:\n TST_one: "One"\n TST_one_desc: "."\n TST_two: "Two"\n TST_two_desc: "."\n tst.1.t: "T"\n tst.1.d: "D"\n tst.1.a: "A"\n'

    def check(self, *more, focus=FOCUS, events=EVENTS, texts=TEXTS, bom=True):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            mod = Path(tmp) / "mod"
            for rel, text in [("common/national_focus/tst.txt", focus), ("events/tst.txt", events), *more]:
                (mod / rel).parent.mkdir(parents=True, exist_ok=True)
                (mod / rel).write_text(text, encoding="utf-8")
            loc = mod / "localisation/english/tst_l_english.yml"
            loc.parent.mkdir(parents=True)
            loc.write_text(texts, encoding="utf-8-sig" if bom else "utf-8")
            server.configure({"gamePath": False, "readyWorld": False}, mod, Path(tmp), Path(tmp) / ".studio_token")
            return self.issues()

    @staticmethod
    def issues():
        found = server.check_mod("WORKTREE", server.build_ref_bundle("WORKTREE", ""), server.file_versions("WORKTREE", server.CHECKED_FOLDERS))
        return [tuple(i) for i in found["issues"]]

    def test_a_wrong_name_is_found_with_its_line_and_the_right_one(self):
        self.assertIn(("bad", "unknown", "common/national_focus/tst.txt", 15, "focus", "TST_onee", "TST_one"), self.check())

    def test_a_good_mod_has_no_mistakes(self):
        self.assertEqual([i for i in self.check(focus=self.FOCUS.replace("onee", "one")) if i[0] != "maybe"], [])
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            server.configure({"gamePath": False}, DEMO, Path(tmp), Path(tmp) / ".studio_token")
            self.assertEqual([i for i in self.issues() if i[0] == "bad"], [])

    def test_brackets_quotes_and_ids(self):
        codes = lambda **more: {(i[1], i[3]) for i in self.check(**more) if i[0] == "bad"}
        self.assertIn(("open", 2), codes(events=self.EVENTS.rstrip()[:-1]))
        self.assertIn(("extra", 9), codes(events=self.EVENTS + "}\n"))
        self.assertIn(("twice", 10), codes(events=self.EVENTS + self.EVENTS.split("\n", 1)[1]))
        self.assertIn(("namespace", 3), codes(events=self.EVENTS.replace("= tst\n", "= other\n")))
        self.assertIn(("bom", 1), codes(bom=False))
        self.assertIn(("loc-quote", 9), codes(texts=self.TEXTS + ' TST_x: "open\n'))

    def test_the_parts_of_organizations_projects_and_factions_are_looked_up(self):
        org = """TST_works = {
	trait = { token = TST_first }
	trait = {
		token = TST_second
		any_parent = { TST_frist }
		mutually_exclusive = { TST_first }
		parent = { traits = { TST_first TST_nowhere } num_parents_needed = 1 }
	}
	trait = { token = TST_second }
}
TST_more = {
	include = TST_works
	add_trait = { token = TST_third any_parent = { TST_first } }
}
"""
        project = "TST_ship = {\n\tspecialization = TST_sea\n\tspecial_project_parent = { TST_boat }\n\tbreakthrough_cost = { TST_seas = 1 }\n}\n"
        got = self.check(("common/military_industrial_organization/organizations/o.txt", org), ("common/special_projects/projects/p.txt", project),
                         ("common/special_projects/specialization/s.txt", "TST_sea = { }\n"), ("common/factions/templates/t.txt", "TST_pact = {\n\tgoals = { TST_goal }\n}\n"),
                         ("common/intelligence_agency_upgrades/a.txt", "branch = {\n\tTST_codes = { level = { } }\n}\n"),
                         ("common/scripted_effects/e.txt", "TST_do = {\n\tupgrade_intelligence_agency = TST_codes\n\tcomplete_special_project = sp:TST_shipp\n}\n"),
                         focus=self.FOCUS.replace("onee", "one"))
        found = {(i[1], i[3], *i[4:]) for i in got if i[2].startswith("common/") and i[1] != "no-text"}
        self.assertEqual(found, {
            ("no-trait", 5, "TST_second", "TST_frist", "TST_first"), ("no-trait", 7, "TST_second", "TST_nowhere", ""), ("trait-twice", 9, "TST_second"),
            ("unknown", 3, "project", "TST_boat", ""), ("unknown", 4, "spec", "TST_seas", "TST_sea"), ("unknown", 2, "goal", "TST_goal", ""),
            ("unknown", 3, "project", "TST_shipp", "TST_ship")})

    def test_the_code_itself_is_read_with_its_scope_and_the_kind_of_its_block(self):
        effects = """TST_do = {
	add_politcal_power = 10
	has_war = yes
	every_owned_state = {
		limit = { is_core_of = ROOT add_stability = 0.1 }
		add_stability = 0.1
		add_extra_state_shared_building_slots = 1
		owner = { add_stability = 0.1 }
	}
	random_list = {
		50 = { modifier = { factor = 2 has_war = yes } TST_other = yes }
		50 = { nothing_like_it = yes }
	}
	if = { limit = { TST_asked = yes democratic > 0.5 industrial_complex > 2 } } else = { TST_other = yes }
}
TST_other = { }
"""
        actions = "on_actions = {\n\ton_startup = {\n\t\teffect = {\n\t\t\tadd_stability = 0.1\n\t\t\tTST = { add_stability = 0.1 }\n\t\t}\n\t}\n\ton_daily_TST = { effect = { add_stability = 0.1 } }\n\ton_dayly = { effect = { } }\n\ton_war = { random_events = { 100 = tst.2 100 = 0 } }\n}\n"
        ideas = "ideas = {\n\tcountry = {\n\t\tTST_calm = {\n\t\t\tmodifier = {\n\t\t\t\tstability_factr = 0.1\n\t\t\t\tstability_factor = 0.1\n\t\t\t\tproduction_speed_dockyard_factor = 0.1\n\t\t\t\tTST_own_modifier = 1\n\t\t\t}\n\t\t}\n\t}\n}\n"
        events = self.EVENTS + "country_event = {\n\tid = tst.3\n\thidden = yes\n\tis_triggered_only = yes\n\tmean_time_to_happen = { days = 5 }\n}\n"
        focus = self.FOCUS.replace("onee", "one").replace("id = TST_one\n", "id = TST_one\n\t\tmutually_exclusive = { focus = TST_two }\n", 1)
        got = self.check(("common/scripted_effects/e.txt", effects), ("common/scripted_triggers/t.txt", "TST_asked = { has_war = yes }\n"), ("common/on_actions/a.txt", actions),
                         ("common/ideas/i.txt", ideas), ("common/modifier_definitions/m.txt", "TST_own_modifier = { color_type = good value_type = number }\n"), events=events, focus=focus)
        kinds = {"no-command", "misplaced", "scope", "no-moment", "no-modifier", "one-sided", "not-called", "mtth-idle"}
        self.assertEqual({(i[1], i[3], *i[4:6]) for i in got if i[1] in kinds} - {("not-called", 3, "tst.1")}, {
            ("no-command", 2, "add_politcal_power", "effect"), ("misplaced", 3, "has_war", "effect"), ("misplaced", 5, "add_stability", "trigger"), ("scope", 6, "add_stability", "effect"),
            ("no-command", 12, "nothing_like_it", "effect"), ("scope", 4, "add_stability", "effect"), ("no-moment", 9, "on_dayly", "on_daily"), ("no-modifier", 5, "stability_factr", "stability_factor"),
            ("one-sided", 5, "TST_one", "TST_two"), ("not-called", 10, "tst.3"), ("mtth-idle", 13, "tst.3")})
        self.assertIn(("unknown", 10, "event", "tst.2"), {(i[1], i[3], *i[4:6]) for i in got})
        self.assertIn("add_political_power", next(i for i in got if i[1] == "no-command" and i[3] == 2))

    def test_the_moments_the_server_keeps_are_those_the_engine_calls(self):
        source = (ROOT / "sim.js").read_text(encoding="utf-8")
        heard = re.search(r"const HEARD = new Set\(`([^`]*)`", source)[1].split()
        self.assertEqual({f"on_{name}" for name in server.MOMENTS}, set(heard))

    def test_every_rule_the_engine_asks_for_is_read_from_the_defines(self):
        asked = set(re.findall(r"RULE\('([A-Z_0-9]+)'", (ROOT / "sim.js").read_text(encoding="utf-8")))
        self.assertEqual(asked - server.DEFINES, set())
        self.assertEqual(server.parse_defines("NDefines.NCountry.BASE_STABILITY_WAR_FACTOR = -0.4\n-- MAX_SHARED_SLOTS = 3\n", ""), {"BASE_STABILITY_WAR_FACTOR": -0.4})

    def test_a_bracket_in_a_comment_or_a_text_counts_for_nothing(self):
        got = self.check(events=self.EVENTS + "# } } {\n", focus=self.FOCUS.replace("onee", "one"))
        self.assertEqual([i for i in got if i[0] == "bad"], [])

    def test_the_page_asks_for_mistakes_lines_and_changes(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            mod = Path(tmp) / "mod"
            shutil.copytree(DEMO, mod)
            server.configure({"gamePath": False}, mod, Path(tmp), Path(tmp) / ".studio_token")
            srv = server.QuietThreadingHTTPServer(("127.0.0.1", 0), server.StudioHandler)
            threading.Thread(target=srv.serve_forever, daemon=True).start()

            def get(path, token=True):
                headers = {"X-Studio-Token": server.STUDIO_TOKEN} if token else {}
                try:
                    with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{srv.server_address[1]}{path}", headers=headers), timeout=20) as res:
                        return res.status, json.loads(res.read())
                except urllib.error.HTTPError as exc:
                    with exc:
                        return exc.code, None
            try:
                focuses = mod / "common/national_focus/DMO_focus.txt"
                version = get("/api/version?ref=WORKTREE")[1]["version"]
                self.assertEqual(get("/api/trees?ref=WORKTREE")[1]["version"], version)
                self.assertEqual(get("/api/version?ref=WORKTREE")[1]["version"], version)
                self.assertEqual([i for i in get("/api/check?ref=WORKTREE")[1]["issues"] if i[0] == "bad"], [])
                text = focuses.read_text(encoding="utf-8")
                focuses.write_text(text.replace("add_political_power", "add_politcal_power", 1), encoding="utf-8")
                self.assertNotEqual(get("/api/version?ref=WORKTREE")[1]["version"], version)
                line = text[:text.index("add_political_power")].count("\n") + 1
                found = get("/api/find?ref=WORKTREE&word=add_politcal_power&word=nowhere_to_be_seen&word=.*")[1]
                self.assertEqual(found, {"add_politcal_power": [["common/national_focus/DMO_focus.txt", line]], "nowhere_to_be_seen": []})
                # every place of a name, with the blocks around it; a longer name that holds it is not one
                where = get("/api/where?ref=WORKTREE&word=DMO_events.1")[1]
                self.assertEqual([(p[0], p[3]) for p in where["places"]], [
                    ("common/national_focus/DMO_focus.txt", ["focus_tree DMO_focus", "focus DMO_new_constitution", "completion_reward", "country_event DMO_events.1"]),
                    ("events/DMO_events.txt", ["country_event DMO_events.1"])])
                rel, line, code, _around = where["places"][1]
                self.assertEqual((mod / rel).read_text(encoding="utf-8").splitlines()[line - 1].strip(), code)
                self.assertEqual(where["more"], 0)
                self.assertTrue(any(p[0].endswith(".yml") for p in get("/api/where?ref=WORKTREE&word=DMO_state_industry")[1]["places"]))
                # with a scope before it or behind it, and on a line that is longer than what is shown
                extra = mod / "common" / "scripted_effects" / "zz_where.txt"
                extra.parent.mkdir(parents=True, exist_ok=True)
                extra.write_text("zz = {\n\tset_variable = { global.zz_gold = 5 }\n\tvar:zz_gold.owner = { add_stability = 0.1 }\n\t" + "add_stability = 0.1 " * 40
                                 + "zz_gold = 1\n\tzz_gold_rate = 1 zz_gold.7 = 1\n\t" + "x" * 60000 + "\n}\n", encoding="utf-8")
                places = get("/api/where?ref=WORKTREE&word=zz_gold")[1]["places"]
                self.assertEqual([p[1] for p in places], [2, 3, 4])
                self.assertTrue(all("zz_gold" in p[2] for p in places))
                extra.unlink()
                for word in (".*", "", "a%20b", "nowhere_to_be_seen"):
                    self.assertEqual(get(f"/api/where?ref=WORKTREE&word={word}")[1], {"places": [], "more": 0}, word)
                for path in ("/api/version", "/api/check", "/api/find", "/api/where"):
                    self.assertGreaterEqual(get(f"{path}?ref=WORKTREE", token=False)[0], 400, path)
            finally:
                srv.shutdown()
                srv.server_close()

    def test_names_from_the_documentation_of_the_game(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            game = Path(tmp) / "game"
            (game / "common").mkdir(parents=True)
            (game / "documentation").mkdir()
            (game / "documentation/effects_documentation.md").write_text("# Effects\n" + "".join(f"## made_up_effect_{n}\nText\n" for n in range(60)), encoding="utf-8", newline="\r\n")
            (game / "documentation/triggers_documentation.md").write_text("# Too few\n## one_trigger\n", encoding="utf-8")
            server.configure({"gamePath": str(game)}, DEMO, Path(tmp), Path(tmp) / ".studio_token")
            words = server.game_words()
            self.assertEqual((len(words["effect"]), "trigger" in words), (60, False))
            server.configure({"gamePath": False}, DEMO, Path(tmp), Path(tmp) / ".studio_token")
            self.assertEqual(server.game_words(), {})


class DdsTest(unittest.TestCase):
    def pixels(self, data):
        w, h, rgba = server.dds_bytes_to_rgba(data)
        self.assertEqual(len(rgba), w * h * 4)
        return [tuple(rgba[i:i + 4]) for i in range(0, len(rgba), 4)]

    def test_compressed_textures(self):
        # One 4x4 block: red and blue as the two end colours; the first row picks each of the four.
        colors = struct.pack("<HHI", 0xF800, 0x001F, 0b11100100)
        self.assertEqual(self.pixels(dds(colors, fourcc=b"DXT1"))[:5],
                         [(255, 0, 0, 255), (0, 0, 255, 255), (170, 0, 85, 255), (85, 0, 170, 255), (255, 0, 0, 255)])
        see_through = struct.pack("<HHI", 0x001F, 0xF800, 0b11100100)
        self.assertEqual(self.pixels(dds(see_through, fourcc=b"DXT1"))[3], (0, 0, 0, 0))
        self.assertEqual(self.pixels(dds(b"\x8f" + bytes(7) + colors, fourcc=b"DXT3"))[:2], [(255, 0, 0, 255), (0, 0, 255, 136)])
        self.assertEqual(self.pixels(dds(b"\x80\x10" + b"\x08" + bytes(5) + colors, fourcc=b"DXT5"))[:2],
                         [(255, 0, 0, 128), (0, 0, 255, 16)])
        # A size that is no multiple of 4 is cut from whole blocks.
        self.assertEqual(self.pixels(dds(colors * 2, size=(5, 2), fourcc=b"DXT1"))[4:7],
                         [(255, 0, 0, 255), (255, 0, 0, 255), (255, 0, 0, 255)])
        self.assertIsNone(server.dds_bytes_to_rgba(dds(colors[:4], fourcc=b"DXT1")))
        self.assertIsNone(server.dds_bytes_to_rgba(dds(colors * 4, fourcc=b"ATI2")))

    def test_channel_order_and_missing_alpha(self):
        blue_first, red_first = bytes([10, 20, 30, 0]) * 16, bytes([30, 20, 10, 0]) * 16
        self.assertEqual(set(self.pixels(dds(blue_first))), {(30, 20, 10, 255)})
        self.assertEqual(set(self.pixels(dds(red_first, masks=(0xFF, 0xFF00, 0xFF0000, 0)))), {(30, 20, 10, 255)})
        with_alpha = dds(bytes([10, 20, 30, 40]) * 16, flags=0x41, masks=(0xFF0000, 0xFF00, 0xFF, 0xFF000000))
        self.assertEqual(set(self.pixels(with_alpha)), {(30, 20, 10, 40)})
        self.assertEqual(set(self.pixels(dds(bytes([10, 20, 30]) * 16, bits=24))), {(30, 20, 10, 255)})


class StartTest(unittest.TestCase):
    def test_a_port_in_use_is_explained(self):
        with socket.socket() as busy, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            busy.bind(("127.0.0.1", 0))
            busy.listen()
            port = busy.getsockname()[1]
            run = subprocess.run([sys.executable, str(ROOT / "server.py"), "--mod", str(DEMO), "--data", tmp,
                                  "--config", str(Path(tmp) / "none.json"), "--port", str(port)],
                                 capture_output=True, text=True, encoding="utf-8", timeout=30)
        self.assertEqual(run.returncode, 2, run.stderr)
        self.assertIn(f"--port {port + 1}", run.stderr)
        self.assertNotIn("Traceback", run.stderr)

    def test_the_repository_carries_no_pictures_or_sounds_but_its_own(self):
        """A file of the game must never slip in. A new picture or sound of our own is added to this list by hand."""
        try:
            files = subprocess.run(["git", "-c", "core.quotePath=false", "ls-files"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout.split("\n")
        except (OSError, subprocess.CalledProcessError):
            self.skipTest("not a git checkout")
        media = re.compile(r"\.(dds|png|jpe?g|tga|bmp|gif|webp|ico|psd|ttf|otf|woff2?|fnt|ogg|wav|mp3|bank|mesh|anim|shader|gz|zip|7z|rar)$", re.I)
        own = re.compile(r"examples/demo_mod/(gfx/.*/DMO[^/]*|map/provinces\.bmp|music/DMO_lake_song\.ogg|sound/DMO_dice_cup\.wav)|world/map/provinces\.gz")
        self.assertEqual([f for f in files if media.search(f) and not own.fullmatch(f)], [])

    def test_it_starts_without_a_mod(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            port = free.getsockname()[1]
            free.close()
            run = subprocess.Popen([sys.executable, str(ROOT / "server.py"), "--no-mod", "--data", tmp, "--config", str(Path(tmp) / "none.json"),
                                    "--port", str(port)], stdout=subprocess.PIPE, text=True, encoding="utf-8")
            try:
                self.assertIn(str(port), run.stdout.readline())
                self.assertEqual(run.stdout.readline().split(":")[1].strip(), "-")
            finally:
                run.terminate()
                run.communicate()


if __name__ == "__main__":
    unittest.main()
