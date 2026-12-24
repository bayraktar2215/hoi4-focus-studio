"""The mod from GitHub, new versions of the studio, and the launcher. A small server on this computer stands in for GitHub."""
import base64
import contextlib
import http.client
import http.server
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.parse
import zipfile
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import colab_studio  # noqa: E402
import github  # noqa: E402
import launch  # noqa: E402
import server  # noqa: E402

KEY = "ghp_" + "a1B2" * 9
OTHER_KEY = "ghp_" + "zZ9y" * 9


def run(*args, cwd):
    env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_AUTHOR_NAME": "T", "GIT_AUTHOR_EMAIL": "t@example.com",
           "GIT_COMMITTER_NAME": "T", "GIT_COMMITTER_EMAIL": "t@example.com"}
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True).stdout.strip()


def has_backend() -> bool:
    if not shutil.which("git"):
        return False
    where = Path(run("--exec-path", cwd=ROOT))
    return any((where / name).is_file() for name in ("git-http-backend", "git-http-backend.exe"))


class FakeGitHub(http.server.BaseHTTPRequestHandler):
    """Serves the repositories in `folder` as git does over HTTP. Private ones answer like GitHub does without a key."""
    folder: Path
    keys: dict[str, str] = {}      # repository -> the key that opens it
    seen: list[tuple] = []         # (path, authorization)
    pages: dict[str, bytes] = {}   # other addresses

    def log_message(self, *args):
        pass

    def answer(self, code, body=b"", headers=()):
        self.send_response(code)
        for name, value in headers:
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if self.path in self.pages:
            self.answer(200, self.pages[self.path])
            return
        auth = self.headers.get("Authorization", "")
        self.seen.append((url.path, auth))
        repo = "/".join(url.path.split("/")[1:3]).removesuffix(".git")
        key = self.keys.get(repo)
        if key and auth != "Basic " + base64.b64encode(f"x-access-token:{key}".encode()).decode():
            self.answer(401 if not auth else 404, b"Repository not found.", [("WWW-Authenticate", 'Basic realm="GitHub"')])
            return
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        env = {**os.environ, "GIT_PROJECT_ROOT": str(self.folder), "GIT_HTTP_EXPORT_ALL": "1", "REQUEST_METHOD": self.command,
               "PATH_INFO": url.path, "QUERY_STRING": url.query, "CONTENT_TYPE": self.headers.get("Content-Type", ""),
               "CONTENT_LENGTH": str(len(body)), "HTTP_CONTENT_ENCODING": self.headers.get("Content-Encoding", ""),
               "GIT_PROTOCOL": self.headers.get("Git-Protocol", ""), "GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "safe.directory", "GIT_CONFIG_VALUE_0": "*"}
        out = subprocess.run(["git", "http-backend"], env=env, input=body, capture_output=True, check=False).stdout
        head, _, rest = out.partition(b"\r\n\r\n")
        headers = [tuple(line.split(": ", 1)) for line in head.decode().split("\r\n") if ": " in line]
        code = next((int(v.split()[0]) for k, v in headers if k == "Status"), 200)
        self.answer(code, rest, [(k, v) for k, v in headers if k not in ("Status", "Content-Length")])

    do_POST = do_GET


@unittest.skipUnless(has_backend(), "git with its HTTP server is not installed")
class WithGitHub(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        FakeGitHub.folder, FakeGitHub.keys, FakeGitHub.seen, FakeGitHub.pages = self.tmp / "hub", {}, [], {}
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeGitHub)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        self.hub = f"http://127.0.0.1:{srv.server_address[1]}"
        for name, value in (("GITHUB", self.hub), ("API", self.hub + "/api"), ("MODS_DIR", self.tmp / "mods"), ("KEY_FILE", self.tmp / ".github_key")):
            old = getattr(github, name)
            setattr(github, name, value)
            self.addCleanup(setattr, github, name, old)

    def repo(self, name, files, key=None):
        """A repository on the stand-in, and the folder it is pushed from."""
        bare, work = self.tmp / "hub" / f"{name}.git", self.tmp / "work" / name
        bare.mkdir(parents=True)
        work.mkdir(parents=True)
        run("init", "-q", "--bare", "-b", "main", cwd=bare)
        run("init", "-q", "-b", "main", cwd=work)
        run("remote", "add", "origin", str(bare), cwd=work)
        self.push(work, files, "first")
        if key:
            FakeGitHub.keys[name] = key
        return work

    def push(self, work, files, message, *options):
        for rel, text in files.items():
            (work / rel).parent.mkdir(parents=True, exist_ok=True)
            (work / rel).write_bytes(text if isinstance(text, bytes) else text.encode())
        run("add", "-A", cwd=work)
        run("commit", "-q", "-m", message, *[o for o in options if o == "--amend"], cwd=work)
        run("push", "-q", *[o for o in options if o != "--amend"], "origin", "HEAD", cwd=work)
        return run("rev-parse", "HEAD", cwd=work)


class ModLinkTest(WithGitHub):
    FILES = {"descriptor.mod": 'name="M"\n', "events/a.txt": "one\n"}

    def trouble(self, text, call, *args):
        with self.assertRaises(github.Trouble) as caught:
            call(*args)
        self.assertIn(text, caught.exception.text)
        return caught.exception

    def test_a_private_repository_needs_its_key(self):
        work = self.repo("ada/mod", self.FILES, key=KEY)
        run("checkout", "-q", "-b", "alpha", cwd=work)
        self.push(work, {"events/b.txt": "b\n"}, "branch")
        link = github.ModLink()
        self.trouble("Depo bulunamadı", link.look, "ada/mod")
        self.trouble("Depo bulunamadı", link.look, "ada/mod", OTHER_KEY)
        self.trouble("anahtarına benzemiyor", link.look, "ada/mod", "my password")
        self.trouble("GitHub depo adresi değil", link.look, "https://example.com/ada/mod")
        found = link.look(self.hub.replace(self.hub, "https://github.com") + "/ada/mod/tree/alpha", KEY)
        self.assertEqual(found, {"repo": "ada/mod", "branches": ["main", "alpha"], "branch": "alpha"})

        self.assertEqual(link.connect("ada/mod", key=KEY), {"repo": "ada/mod", "branch": "main", "auto": True})
        self.assertEqual((link.mod_folder() / "events" / "a.txt").read_text(), "one\n")
        state = link.state()
        self.assertEqual((state["connected"], state["branch"], state["hasKey"], state["head"]["subject"]), (True, "main", True, "first"))
        self.assertEqual(sorted(state["branches"]), ["alpha", "main"])
        # The key stands in its own file and nowhere else.
        self.assertEqual(github.KEY_FILE.read_text().strip(), KEY)
        if os.name != "nt":
            self.assertEqual(github.KEY_FILE.stat().st_mode & 0o777, 0o600)
        secret = base64.b64encode(f"x-access-token:{KEY}".encode()).decode()
        for text in [json.dumps(state), *(p.read_text(errors="replace") for p in (link.copy / ".git").rglob("*") if p.is_file())]:
            self.assertNotIn(KEY, text)
            self.assertNotIn(secret, text)

    def test_the_key_opens_no_other_repository(self):
        self.repo("ada/mod", self.FILES, key=KEY)
        self.repo("ada/diary", self.FILES, key=KEY)
        self.repo("bob/open", self.FILES)
        link = github.ModLink()
        link.connect("ada/mod", key=KEY)
        FakeGitHub.seen.clear()
        self.trouble("Depo bulunamadı", link.look, "ada/diary")
        self.trouble("Depo bulunamadı", link.connect, "ada/diary")
        self.assertEqual({auth for _, auth in FakeGitHub.seen}, {""})
        self.assertEqual(link.repo, "ada/mod", "a failure leaves the connection as it was")
        self.assertFalse(link.update())
        link.connect("bob/open")
        self.assertFalse(github.KEY_FILE.exists(), "the key was for the repository before")

    def test_updates_follow_github_but_keep_own_work(self):
        work = self.repo("ada/mod", self.FILES)
        link = github.ModLink()
        link.connect("ada/mod")
        self.assertFalse(link.update())
        a = link.copy / "events" / "a.txt"
        self.push(work, {"events/a.txt": "two\n"}, "second")
        self.assertTrue(link.update())
        self.assertEqual(a.read_text(), "two\n")
        # Somebody rewrote the history on GitHub.
        self.push(work, {"events/a.txt": "three\n"}, "second again", "--amend", "--force")
        self.assertTrue(link.update())
        self.assertEqual(a.read_text(), "three\n")
        # Own work in another file does not stand in the way; in the same file it is kept.
        (link.copy / "events" / "mine.txt").write_text("mine")
        self.push(work, {"events/a.txt": "four\n"}, "fourth")
        self.assertTrue(link.update())
        self.assertEqual((a.read_text(), (link.copy / "events" / "mine.txt").read_text()), ("four\n", "mine"))
        a.write_bytes(b"my own\n")
        self.push(work, {"events/a.txt": "five\n"}, "fifth")
        self.trouble("senin değişikliklerin var", link.update)
        self.assertEqual(a.read_text(), "my own\n")
        self.assertIsNotNone(link.error)
        a.write_bytes(b"four\n")
        self.assertTrue(link.update())
        self.assertEqual((a.read_text(), link.error), ("five\n", None))

    def test_files_that_differ_from_the_start_do_not_stop_an_update(self):
        work = self.repo("ada/mod", {**self.FILES, "events/crlf.txt": "x\r\n"})
        self.push(work, {".gitattributes": "* text=auto eol=lf\n"}, "line ends")
        link = github.ModLink()
        link.connect("ada/mod")
        crlf = link.copy / "events" / "crlf.txt"
        self.push(work, {"events/crlf.txt": "y\n"}, "changed")
        self.assertTrue(link.update())
        self.assertEqual(crlf.read_text(), "y\n")

    def test_the_mod_may_stand_in_a_folder_of_the_repository(self):
        self.repo("ada/nested", {"README.md": "x", "mymod/descriptor.mod": 'name="M"\n'})
        self.repo("ada/notes", {"README.md": "x"})
        link = github.ModLink()
        link.connect("ada/nested")
        self.assertEqual(link.mod_folder().name, "mymod")
        self.trouble("HOI4 modu bulunamadı", link.connect, "ada/notes")
        self.assertEqual(link.repo, "ada/nested")
        self.assertFalse((github.MODS_DIR / "ada--notes").exists())

    def test_an_interrupted_copy_is_made_again(self):
        self.repo("ada/mod", self.FILES)
        link = github.ModLink()
        link.connect("ada/mod")
        run("config", "--unset", "studio.ready", cwd=link.copy)
        (link.copy / "events" / "a.txt").unlink()
        self.assertFalse(link.ready())
        link.connect("ada/mod")
        self.assertTrue((link.copy / "events" / "a.txt").is_file())

    def test_only_a_studio_in_use_asks_github(self):
        link = github.ModLink()
        self.assertFalse(link.due())
        link.settings = {"repo": "ada/mod", "branch": "main", "auto": True}
        self.assertFalse(link.due(), "nobody is there")
        link.seen = time.time()
        self.assertTrue(link.due())
        link.checked = time.time()
        self.assertFalse(link.due(), "asked just now")
        link.checked = 0.0
        link.settings["auto"] = False
        self.assertFalse(link.due())


class AddressTest(unittest.TestCase):
    def test_addresses(self):
        for text, want in {"https://github.com/ada/my.mod": ("ada/my.mod", None), "https://github.com/ada/my.mod.git": ("ada/my.mod", None),
                           " github.com/ada/mod/ ": ("ada/mod", None), "git@github.com:ada/mod.git": ("ada/mod", None), "ada/mod": ("ada/mod", None),
                           "https://github.com/ada/mod/tree/feature/x": ("ada/mod", "feature/x"), "https://www.github.com/ada/mod?tab=readme#top": ("ada/mod", None)}.items():
            self.assertEqual(github.parse_repo(text), want, text)
        for text in ("", "mod", "https://github.com/ada", "https://github.com.evil.example/ada/mod", "https://x@github.com/ada/mod", "file:///ada/mod",
                     "--upload-pack=x/y", "ada/../mod", "../mod", "ada/-mod", "ada/mod/issues", "https://gitlab.com/ada/mod"):
            with self.assertRaises(github.Trouble, msg=text):
                github.parse_repo(text)


class PageApiTest(WithGitHub):
    def setUp(self):
        super().setUp()
        (self.tmp / "config.json").write_text('{"gamePath": false, "language": "tr"}')
        self.addCleanup(setattr, server, "CONFIG_PATH", None)
        self.addCleanup(setattr, server, "LINK", server.LINK)
        self.addCleanup(setattr, server, "OPEN_DOOR", False)
        server.LINK, server.CONFIG_PATH = github.ModLink(), self.tmp / "config.json"
        server.configure({"gamePath": False, "language": "tr"}, ROOT / "examples" / "demo_mod", self.tmp / "data", self.tmp / ".studio_token")
        srv = server.QuietThreadingHTTPServer(("127.0.0.1", 0), server.StudioHandler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        self.port = srv.server_address[1]

    def ask(self, path, body=None, headers=None, key=True):
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        head = {**({"X-Studio-Token": server.STUDIO_TOKEN} if key else {}), "Cookie": "studio_lang=tr", **(headers or {})}
        con.request("GET" if body is None else "POST", path, None if body is None else json.dumps(body), head)
        res = con.getresponse()
        raw = res.read()
        con.close()
        self.headers = res.headers
        try:
            return res.status, json.loads(raw)
        except ValueError:
            return res.status, raw

    def connected(self):
        for _ in range(300):
            state = self.ask("/api/link")[1]
            if not state["job"]:
                return state
            time.sleep(0.05)
        self.fail("the copy was never finished")

    def test_connecting_a_mod_while_the_studio_runs(self):
        focus = "focus_tree = { id = t country = { factor = 0 modifier = { add = 10 tag = ADA } } focus = { id = ADA_new x = 0 y = 0 cost = 1 } }"
        self.repo("ada/mod", {"descriptor.mod": 'name="M"\n', "common/national_focus/t.txt": focus}, key=KEY)
        self.assertEqual(self.ask("/api/link", key=False)[0], 401)
        self.assertEqual(self.ask("/api/link")[1]["connected"], False)
        self.assertEqual(self.ask("/api/link/connect", {"repo": "https://example.com/ada/mod"})[0], 400)
        self.assertEqual(self.ask("/api/link/connect", {"repo": "ada/mod", "key": OTHER_KEY})[0], 202)
        self.assertIn("Depo bulunamadı", self.connected()["error"])
        self.assertEqual(self.ask("/api/link/connect", {"repo": "ada/mod", "branch": "main", "key": KEY})[0], 202)
        state = self.connected()
        self.assertEqual((state["connected"], state["repo"], state.get("error")), (True, "ada/mod", None))
        self.assertNotIn(KEY, json.dumps(state))
        self.assertIn("ADA_new", json.dumps(self.ask("/api/trees?ref=WORKTREE")[1]))
        kept = json.loads((self.tmp / "config.json").read_text(encoding="utf-8"))
        self.assertEqual(kept, {"gamePath": False, "language": "tr", "modRepo": {"repo": "ada/mod", "branch": "main", "auto": True}})
        # "Fetch from GitHub" uses the key too.
        self.push(self.tmp / "work" / "ada/mod", {"common/national_focus/t.txt": focus.replace("ADA_new", "ADA_newer")}, "second")
        self.assertEqual(self.ask("/api/sync", {})[0], 200)
        self.assertIn("ADA_newer", json.dumps(self.ask("/api/trees?ref=WORKTREE")[1]))
        self.assertIn("ADA_newer", json.dumps(self.ask("/api/trees?ref=origin/main")[1]))
        self.ask("/api/link/auto", {"auto": False})
        self.assertEqual(self.ask("/api/link")[1]["auto"], False)
        self.assertEqual(self.ask("/api/link/forget", {})[0], 200)
        self.assertNotIn("modRepo", (self.tmp / "config.json").read_text(encoding="utf-8"))
        self.assertEqual((self.ask("/api/link")[1]["connected"], github.KEY_FILE.exists()), (False, False))
        self.assertNotIn("ADA_newer", json.dumps(self.ask("/api/trees?ref=WORKTREE")[1]))

    def test_a_notebook_needs_no_key_but_other_websites_get_nothing(self):
        server.OPEN_DOOR = True
        self.assertEqual(self.ask("/", key=False)[0], 200)
        for site, want in (("same-origin", 200), ("cross-site", 401), ("same-site", 401)):
            self.assertEqual(self.ask("/api/link", key=False, headers={"Sec-Fetch-Site": site})[0], want, site)
        self.assertEqual(self.ask("/api/link/forget", {}, key=False, headers={"Sec-Fetch-Site": "cross-site"})[0], 401)

    def test_the_cookie_is_only_sent_encrypted_behind_https(self):
        self.ask(f"/?token={server.STUDIO_TOKEN}", key=False)
        self.assertNotIn("Secure", self.headers["Set-Cookie"])
        self.ask(f"/?token={server.STUDIO_TOKEN}", key=False, headers={"X-Forwarded-Proto": "https"})
        self.assertIn("; Secure", self.headers["Set-Cookie"])


GOOD = '''import sys, pathlib
import github
print("version {n}", flush=True)
github.Updates(pathlib.Path(__file__).resolve().parent).settle()
sys.exit({code})
'''


class UpdateTest(WithGitHub):
    def studio(self, code=2, files=None):
        """A studio on the stand-in, reduced to what an update needs, and a clone of it."""
        self.work = self.repo("ada/studio", {"server.py": GOOD.format(n=1, code=code), "app.html": "1", "version.txt": "$Format:%H$\n",
                                            ".gitattributes": (ROOT / ".gitattributes").read_text(encoding="utf-8"), **(files or {})})
        run("clone", "-q", str(self.tmp / "hub" / "ada/studio.git"), str(self.tmp / "studio"), cwd=self.tmp)
        return github.Updates(self.tmp / "studio", "ada/studio")

    def start(self, updates, patience=30):
        """What launch.py does until the server ends with a code that is not 75; returns what was written."""
        old = launch.SERVER
        launch.SERVER = updates.folder / "server.py"
        shutil.copy(ROOT / "github.py", updates.folder)
        with tempfile.TemporaryFile("w+", encoding="utf-8") as out:
            try:
                while (code := launch.run_once([], out, updates, patience)) == launch.RESTART:
                    pass
            finally:
                launch.SERVER = old
            out.seek(0)
            return code, out.read()

    def test_a_clone_is_updated(self):
        updates = self.studio()
        now = updates.current()
        self.assertEqual(updates.state(), {"how": "git", "now": now, "new": "", "changes": [], "failed": False, "last": {}})
        with self.assertRaises(github.Trouble):
            updates.install()
        new = self.push(self.work, {"server.py": GOOD.format(n=2, code=2), "app.html": "2"}, "Better maps")
        (updates.folder / "drafts").mkdir()
        (updates.folder / "drafts" / "ADA.json").write_text("{}")
        self.assertEqual(updates.state(force=True)["changes"], ["Better maps"])
        updates.install()
        self.assertEqual((updates.current(), updates.pending()["from"]), (new, now))
        self.assertIn("version 2", self.start(updates)[1])
        self.assertEqual((updates.pending(), updates.state()["last"]["ok"]), ({}, True))
        self.assertTrue((updates.folder / "drafts" / "ADA.json").is_file())

    def test_a_version_that_does_not_start_is_taken_back(self):
        for broken, why, patience in (("def (", "SyntaxError", 30), ("import time; time.sleep(60)", "No answer", 1)):
            with self.subTest(why):
                for folder in ("hub", "work", "studio"):
                    github.remove_folder(self.tmp / folder)
                updates = self.studio()
                now, bad = updates.current(), self.push(self.work, {"server.py": broken}, "Oops")
                updates.install()
                code, text = self.start(updates, patience)
                self.assertEqual((code, updates.current(), updates.pending()), (2, now, {}))
                self.assertIn("version 1", text)
                state = updates.state()
                self.assertEqual((state["new"], state["failed"], state["last"]["ok"]), (bad, True, False))
                self.assertIn(why, state["last"]["why"])
                good = self.push(self.work, {"server.py": GOOD.format(n=3, code=2)}, "Repaired")
                state = updates.state(force=True)
                self.assertEqual((state["new"], state["failed"]), (good, False))

    def test_changed_files_of_the_studio_are_kept(self):
        updates = self.studio()
        (updates.folder / "app.html").write_text("mine")
        now = updates.current()
        self.push(self.work, {"app.html": "2"}, "New")
        with self.assertRaises(github.Trouble) as caught:
            updates.install()
        self.assertIn("senin değişikliklerin var", caught.exception.text)
        self.assertEqual(((updates.folder / "app.html").read_text(), updates.current(), updates.pending()), ("mine", now, {}))

    def test_another_branch_is_left_alone(self):
        updates = self.studio()
        run("checkout", "-q", "-b", "my-work", cwd=updates.folder)
        self.push(self.work, {"app.html": "2"}, "New")
        self.assertEqual(updates.state(force=True)["new"], "")

    def packed(self, files):
        raw = io.BytesIO()
        with zipfile.ZipFile(raw, "w") as z:
            z.writestr("studio-x/", "")
            for name, text in files.items():
                z.writestr(f"studio-x/{name}", text)
        return raw.getvalue()

    def offer(self, version, files, *before):
        commits = [{"sha": sha, "parents": [{}], "commit": {"message": text}} for sha, text in ((version, "Newest\n\nmore"), *before)]
        FakeGitHub.pages["/api/repos/ada/studio/commits?sha=main&per_page=30"] = json.dumps(commits).encode()
        FakeGitHub.pages[f"/ada/studio/archive/{version}.zip"] = self.packed(files)

    def test_a_studio_from_the_zip_file_is_updated_and_taken_back(self):
        folder, one, two = self.tmp / "zip", "1" * 40, "2" * 40
        folder.mkdir()
        for name, text in {"server.py": GOOD.format(n=1, code=2), "app.html": "1", "version.txt": one + "\n", "config.json": "mine"}.items():
            (folder / name).write_text(text)
        updates = github.Updates(folder, "ada/studio")
        files = {"server.py": "broken broken", "app.html": "2", "version.txt": two + "\n", "new/thing.js": "new", "config.json": "theirs"}
        self.offer(two, files, (one, "Old"))
        self.assertEqual({k: updates.state()[k] for k in ("how", "now", "new", "changes")}, {"how": "zip", "now": one, "new": two, "changes": ["Newest"]})
        updates.install()
        self.assertEqual((updates.current(), (folder / "app.html").read_text(), (folder / "config.json").read_text()), (two, "2", "mine"))
        self.assertIn("version 1", self.start(updates)[1])
        self.assertEqual((updates.current(), (folder / "app.html").read_text(), (folder / "new/thing.js").exists()), (one, "1", False))
        self.assertTrue(updates.state(force=True)["failed"])
        three = "3" * 40
        self.offer(three, {**files, "server.py": GOOD.format(n=3, code=2), "version.txt": three + "\n"}, (two, "Oops"), (one, "Old"))
        self.assertEqual(updates.state(force=True)["changes"], ["Newest", "Oops"])
        updates.install()
        self.assertIn("version 3", self.start(updates)[1])
        self.assertEqual((updates.current(), (folder / "new/thing.js").read_text(), (updates.notes / "old").exists()), (three, "new", False))

    def test_a_damaged_zip_changes_nothing(self):
        folder = self.tmp / "zip"
        folder.mkdir()
        for name, text in {"server.py": "1", "app.html": "1", "version.txt": "1" * 40}.items():
            (folder / name).write_text(text)
        updates = github.Updates(folder, "ada/studio")
        whole = {"server.py": "2", "app.html": "2", "version.txt": "2" * 40}
        for files in ({"server.py": "2"}, {**whole, "../outside.txt": "x"}, {**whole, "a/../../outside.txt": "x"}):
            self.offer("2" * 40, files)
            with self.assertRaises(github.Trouble):
                updates.install()
            self.assertEqual(((folder / "server.py").read_text(), updates.pending(), list(self.tmp.glob("outside*"))), ("1", {}, []))


class ColabTest(WithGitHub):
    def test_the_notebook_opens_the_studio(self):
        """The cell of colab.ipynb, with stand-ins for what Colab offers, for a private repository."""
        self.repo("ada/mod", {"descriptor.mod": 'name="M"\n', "common/national_focus/t.txt": "focus_tree = { id = t }"}, key=KEY)
        shown = []

        class Missing(Exception):
            pass

        def show(port, height):
            """What the person's browser would ask through Colab."""
            for _ in range(200):
                con = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
                con.request("GET", "/api/link", headers={"Sec-Fetch-Site": "same-origin"})
                state = json.loads(con.getresponse().read())
                con.close()
                if not state["job"]:
                    break
                time.sleep(0.05)
            shown.append((height, state))
            raise KeyboardInterrupt  # the person stops the cell

        colab = types.ModuleType("google.colab")
        colab.drive = types.SimpleNamespace(mount=lambda where: shown.append(where))
        colab.output = types.SimpleNamespace(serve_kernel_port_as_iframe=show)
        colab.userdata = types.SimpleNamespace(get=lambda name: {"GITHUB_KEY": KEY}[name], SecretNotFoundError=Missing, NotebookAccessError=Missing)
        google = types.ModuleType("google")
        google.colab = colab
        # The studio runs as a program of its own; this makes it ask the stand-in instead of github.com.
        site = self.tmp / "site"
        site.mkdir()
        (site / "sitecustomize.py").write_text(f"import sys\nsys.path.insert(0, {str(ROOT)!r})\nimport github, pathlib\ngithub.GITHUB = {self.hub!r}\n"
                                               f"github.API = {self.hub!r}\ngithub.MODS_DIR = pathlib.Path({str(self.tmp / 'mods')!r})\n"
                                               f"github.KEY_FILE = pathlib.Path({str(self.tmp / 'no_key')!r})\n")
        home, port = self.tmp / "home", colab_studio.PORT
        whole = colab_studio.command
        with mock.patch.dict(sys.modules, {"google": google, "google.colab": colab}), mock.patch.dict(os.environ, {"PYTHONPATH": str(site)}), \
                mock.patch.object(colab_studio, "PORT", 20000 + os.getpid() % 2000), mock.patch.object(Path, "mkdir"), \
                contextlib.redirect_stdout(io.StringIO()) as told, \
                mock.patch.object(colab_studio, "command", lambda mod, branch, _home, _cache: whole(mod, branch, home, self.tmp / "cache")):
            colab_studio.run("ada/mod", "main", True, 700)
        self.assertIn("MyDrive", told.getvalue())
        self.assertNotIn(KEY, told.getvalue())
        self.assertEqual(shown[0], "/content/drive")
        height, state = shown[1]
        self.assertEqual((height, state["connected"], state["branch"], state.get("error")), ("700", True, "main", None))
        self.assertEqual(port, 8765)
        self.assertNotIn(KEY, (home / "config.json").read_text())
        self.assertFalse((self.tmp / "no_key").exists(), "a lent key is not written down")

    def test_what_the_notebook_starts(self):
        home = self.tmp / "home"
        home.mkdir()
        self.assertIn("--no-mod", colab_studio.command("", "", home, home))
        self.assertEqual(colab_studio.command("a/b", "dev", home, home)[-4:], ["--mod-repo", "a/b", "--mod-branch", "dev"])
        (home / "config.json").write_text('{"modRepo": {"repo": "a/b"}}')
        self.assertEqual(colab_studio.command("", "", home, home)[-2], "--cache")
        cell = json.loads((ROOT / "colab.ipynb").read_text(encoding="utf-8"))["cells"][1]
        compile("".join(cell["source"]), "colab.ipynb", "exec")


class LauncherTest(unittest.TestCase):
    def test_a_mod_connected_on_the_page_outlives_the_one_of_the_start(self):
        self.assertEqual(launch.without_mod(["--mod", "a b", "--port", "1", "--no-mod", "--mod=x", "--mod-repo", "a/b", "--open"]), ["--port", "1", "--open"])

    def test_the_launcher_runs_the_real_studio(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            port = 18000 + os.getpid() % 2000
            log = Path(tmp) / "studio.log"
            proc = subprocess.Popen([sys.executable, str(ROOT / "launch.py"), "--log", str(log), "--mod", str(ROOT / "examples" / "demo_mod"),
                                     "--config", str(Path(tmp) / "none.json"), "--data", tmp, "--port", str(port)])
            try:
                for _ in range(200):
                    if log.is_file() and "token=" in log.read_text(encoding="utf-8"):
                        break
                    time.sleep(0.1)
                text = log.read_text(encoding="utf-8")
                self.assertIn(f":{port}/?token=", text)
                self.assertIsNone(proc.poll())
            finally:
                if os.name == "nt":  # there a program cannot be asked to end; install_vds.ps1 ends both too
                    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, check=False)
                else:
                    proc.terminate()
                proc.wait(10)
            time.sleep(0.2)
            with self.assertRaises(OSError, msg="the server ends with its launcher"):
                socket.create_connection(("127.0.0.1", port), timeout=2)


if __name__ == "__main__":
    unittest.main()
