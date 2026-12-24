"""What the studio does with GitHub: a copy of the mod's repository, and new versions of the studio itself.

- `ModLink` clones a repository into `mods/` and keeps that copy up to date. It only reads: nothing is ever pushed.
- `Updates` looks for a newer studio, installs it, and puts the old one back if the new one does not start
  (`launch.py` decides that). Works for a git clone and for the ZIP file that GitHub offers.

A GitHub key never appears in an address, on a command line, in a log or in an answer to the browser. It reaches git
through the environment, and only for github.com.
"""

import base64
import json
import os
import re
import shutil
import stat
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

GITHUB = "https://github.com"
API = "https://api.github.com"
STUDIO_DIR = Path(__file__).resolve().parent
MODS_DIR = STUDIO_DIR / "mods"
KEY_FILE = STUDIO_DIR / ".github_key"
KEY_VARIABLE = "STUDIO_GITHUB_KEY"  # a key that is only lent for this run, as the Colab notebook does

_REPO_RE = re.compile(
    r"(?:https?://(?:www\.)?github\.com/|git@github\.com:|github\.com/)?"
    r"([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9_][\w.-]{0,99}?)(?:\.git)?(?:/tree/(\S+?))?/?", re.A)
_KEY_RE = re.compile(r"[A-Za-z0-9_]{20,255}")
_PROGRESS_RE = re.compile(r"(Receiving objects|Resolving deltas|Updating files):\s+(\d+)%")
_STAGES = {"Receiving objects": (0, 85), "Resolving deltas": (85, 5), "Updating files": (90, 10)}  # start and share of the whole, in percent
OWN_WORK_RE = re.compile(r"overwritten|not possible to fast-forward|resolve your current index|diverg|commit your changes|Aborting", re.I)
MOD_SIGNS = ("descriptor.mod", "common", "events", "history", "interface", "localisation", "gfx", "map")


class Trouble(Exception):
    """Something the person has to know: a text in Turkish, translated where it is shown, and what fills its {0}."""

    def __init__(self, text: str, *args: object):
        super().__init__(text, *args)
        self.text, self.fill = text, args


def parse_repo(text: str) -> tuple[str, str | None]:
    """("owner/name", branch or None) from an address, however it was copied."""
    m = _REPO_RE.fullmatch(str(text or "").strip().split("?")[0].split("#")[0])
    if not m:
        raise Trouble("Bu bir GitHub depo adresi değil. Örnek: https://github.com/sahip/depo")
    return f"{m[1]}/{m[2]}", m[3]


# ------------------------------------------------------------------------- git

def git_program() -> str:
    """git, also where a program that Windows starts by itself does not have it on its path yet."""
    found = shutil.which("git")
    if not found and os.name == "nt":  # install_vds.ps1 puts one beside the studio
        for place in (STUDIO_DIR.parent / "git", Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Git"):
            if (place / "cmd" / "git.exe").is_file():
                return str(place / "cmd" / "git.exe")
    return found or "git"


def git_environment(folder: Path | None = None, key: str = "") -> dict[str, str]:
    """The settings for one git run. They go through the environment, which other users of the computer cannot see."""
    settings = [("core.symlinks", "false"),    # a link in a repository must not lead out of its folder
                ("core.longpaths", "true"), ("core.autocrlf", "false"), ("gc.auto", "0"), ("advice.detachedHead", "false")]
    if folder:
        settings.append(("safe.directory", folder.resolve().as_posix()))  # who installed the studio may not be who runs it
    if key:
        basic = base64.b64encode(f"x-access-token:{key}".encode()).decode()
        settings += [(f"http.{GITHUB}/.extraHeader", f"Authorization: Basic {basic}"), ("credential.helper", "")]
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never", "LC_ALL": "C", "LANGUAGE": "C"}
    env.pop(KEY_VARIABLE, None)
    first = int(env.get("GIT_CONFIG_COUNT") or 0)
    for i, (name, value) in enumerate(settings, first):
        env[f"GIT_CONFIG_KEY_{i}"], env[f"GIT_CONFIG_VALUE_{i}"] = name, value
    env["GIT_CONFIG_COUNT"] = str(first + len(settings))
    return env


def git(args: list[str], folder: Path | None = None, key: str = "", timeout: float = 120, progress=None) -> str:
    """Runs git and returns what it wrote; raises Trouble when it failed. `progress` is called with a percentage."""
    try:
        proc = subprocess.Popen([git_program(), *args], cwd=folder, env=git_environment(folder, key),
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except FileNotFoundError:
        raise Trouble("Bunun için git gerekiyor. https://git-scm.com adresinden kur ve stüdyoyu yeniden başlat.") from None
    stopped = threading.Event()

    def stop() -> None:
        stopped.set()
        proc.kill()
    clock = threading.Timer(timeout, stop)
    clock.start()
    errors: list[str] = []

    def listen() -> None:
        line = b""
        while byte := proc.stderr.read1(4096):
            *done, line = re.split(rb"[\r\n]+", line + byte)
            for text in (part.decode("utf-8", errors="replace").strip() for part in done):
                m = _PROGRESS_RE.search(text)
                if m and progress:
                    start, share = _STAGES[m[1]]
                    progress(start + int(m[2]) * share // 100)
                elif text and not m:
                    errors.append(text)
        if line.strip():
            errors.append(line.decode("utf-8", errors="replace").strip())
    listener = threading.Thread(target=listen, daemon=True)
    listener.start()
    try:
        out = proc.stdout.read()
        code = proc.wait()
        listener.join(5)
    finally:
        clock.cancel()
        proc.stdout.close()
        proc.stderr.close()
    if stopped.is_set():
        raise Trouble("GitHub çok uzun süre yanıt vermedi, sonra yeniden dene")
    if code:
        raise git_trouble("\n".join(errors[-6:]))
    return out.decode("utf-8", errors="replace").strip()


def git_trouble(text: str) -> Trouble:
    """What git's complaint means for the person."""
    low = text.lower()
    if re.search(r"could not read (username|password)|authentication failed|invalid username|repository .*not found|"
                 r"error: 40[134]|access denied|write access to repository not granted", low):
        return Trouble("Depo bulunamadı veya anahtarın onu görmüyor. Adresi ve GitHub anahtarını kontrol et.")
    if re.search(r"could not resolve host|failed to connect|connection (timed out|refused|reset)|unable to access", low):
        return Trouble("GitHub'a ulaşılamadı, internet bağlantısını kontrol et")
    if "no space left" in low:
        return Trouble("Diskte yer kalmadı")
    return Trouble("git işi tamamlayamadı: {0}", " ".join(text.split())[-300:] or "?")


def remove_folder(folder: Path) -> None:
    def writable(func, path, _exc):  # git marks its files as read-only, which stops Windows from deleting them
        os.chmod(path, stat.S_IWRITE)
        func(path)
    if folder.exists():
        shutil.rmtree(folder, onerror=writable)


# ------------------------------------------------------------------- the key

def write_private(path: Path, text: str) -> None:
    """Replaces a file that only this user may read."""
    handle, tmp = tempfile.mkstemp(dir=path.parent, prefix=f"{path.name}.", suffix=".tmp")  # made with 0600
    with os.fdopen(handle, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)


def stored_key() -> str:
    try:
        return KEY_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def clean_key(text: object) -> str:
    key = str(text or "").strip()
    if key and not _KEY_RE.fullmatch(key):
        raise Trouble("Bu bir GitHub anahtarına benzemiyor. Anahtarlar ghp_ veya github_pat_ ile başlar.")
    return key


# ------------------------------------------------------------------- the mod

class ModLink:
    """The repository that the mod comes from. `settings` is config["modRepo"]: {"repo", "branch", "auto"}."""

    CHECK_EVERY = 300   # seconds between two looks at GitHub while somebody uses the studio
    ACTIVE_FOR = 180    # ... which is somebody who asked for something this many seconds ago

    def __init__(self):
        self.settings: dict = {}
        self.job: dict | None = None   # {"percent"} while a copy is being made
        self.error: Trouble | None = None
        self.checked = 0.0             # when GitHub was last asked, by the clock of the world
        self.seen = 0.0                # when somebody last used the studio
        self._lock = threading.RLock()  # one git run on the copy at a time

    @property
    def repo(self) -> str:
        return str(self.settings.get("repo") or "")

    @property
    def branch(self) -> str:
        return str(self.settings.get("branch") or "")

    @property
    def copy(self) -> Path:
        return MODS_DIR / self.repo.replace("/", "--")

    def ready(self) -> bool:
        """Is there a whole copy? One that was interrupted has no mark."""
        if not self.repo or not (self.copy / ".git").is_dir():
            return False
        try:
            return git(["config", "--get", "studio.ready"], self.copy) == "yes"
        except Trouble:
            return False

    def mod_folder(self) -> Path:
        """The mod in the copy: the repository itself, or the only folder in it that looks like one."""
        def is_mod(folder: Path) -> bool:
            return any((folder / name).exists() for name in MOD_SIGNS)
        if is_mod(self.copy):
            return self.copy
        inside = [d for d in self.copy.iterdir() if d.is_dir() and d.name != ".git" and is_mod(d)]
        if len(inside) != 1:
            raise Trouble("Bu depoda bir HOI4 modu bulunamadı: common, events veya localisation klasörü yok")
        return inside[0]

    # -- asking GitHub

    def key_for(self, repo: str) -> str:
        """The stored key opens only the repository it was given for: whoever may use this studio must not reach the
        others with it. A key that was lent for this run belongs to the person who started the studio."""
        return (stored_key() if repo.lower() == self.repo.lower() else "") or os.environ.get(KEY_VARIABLE, "").strip()

    def look(self, address: str, key: str = "") -> dict:
        """The branches of a repository, the default one first."""
        repo, wanted = parse_repo(address)
        out = git(["ls-remote", "--symref", f"{GITHUB}/{repo}.git", "HEAD", "refs/heads/*"], key=clean_key(key) or self.key_for(repo), timeout=40)
        names = re.findall(r"^[0-9a-f]{40,64}\trefs/heads/([^\s-]\S*)$", out, re.M)
        if not names:
            raise Trouble("Bu depo boş, içinde hiç dal yok")
        head = re.search(r"^ref: refs/heads/(\S+)\tHEAD$", out, re.M)
        first = head[1] if head and head[1] in names else names[0]
        names.sort(key=lambda n: (n != first, n.lower()))
        return {"repo": repo, "branches": names, "branch": wanted if wanted in names else first}

    def connect(self, address: str, branch: str = "", key: str = "", auto: bool = True) -> dict:
        """Makes or completes the copy and checks out the branch. Returns the settings to keep. Takes as long as it takes."""
        with self._lock:
            self.job, self.error = {"percent": 0}, None
            try:
                key = clean_key(key)
                found = self.look(address, key)
                if branch and branch not in found["branches"]:
                    raise Trouble("Depoda böyle bir dal yok: {0}", branch)
                use = key or self.key_for(found["repo"])
                before, self.settings = self.settings, {"repo": found["repo"], "branch": branch or found["branch"], "auto": auto}
                had = self.ready()
                try:
                    self._copy(use)
                    self.mod_folder()
                except BaseException:
                    if not had:
                        remove_folder(self.copy)
                    self.settings = before
                    raise
                if key:
                    write_private(KEY_FILE, key + "\n")
                elif found["repo"].lower() != str(before.get("repo") or "").lower():
                    KEY_FILE.unlink(missing_ok=True)  # it was for the other repository
                return self.settings
            except Trouble as exc:
                self.error = exc
                raise
            finally:
                self.job, self.checked = None, time.time()

    def _copy(self, key: str) -> None:
        if self.ready():
            self._fetch(key)
            self._check_out()
            return
        remove_folder(self.copy)
        MODS_DIR.mkdir(parents=True, exist_ok=True)

        def progress(percent: int) -> None:
            self.job = {"percent": percent}
        # Every branch, but only its newest state: the studio compares branches and never needs their past.
        git(["clone", "--progress", "--depth", "1", "--no-single-branch", "--no-tags", "--branch", self.branch,
             f"{GITHUB}/{self.repo}.git", str(self.copy)], key=key, timeout=3600, progress=progress)
        self._mark()
        git(["config", "studio.ready", "yes"], self.copy)

    # -- the copy

    def _fetch(self, key: str) -> None:
        git(["fetch", "--prune", "--no-tags", "origin"], self.copy, key, timeout=900)
        self.checked = time.time()

    def _rev(self, name: str) -> str:
        try:
            return git(["rev-parse", "--verify", "--quiet", f"{name}^{{commit}}"], self.copy)
        except Trouble:
            return ""

    def _dirt(self) -> str:
        """The files that differ from the branch, and when they were written. Some differ from the start, for example
        by their line ends."""
        found = []
        for entry in git(["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"], self.copy).split("\0"):
            if entry:
                try:
                    st = (self.copy / entry.lstrip()[2:].lstrip()).stat()
                    entry += f" {st.st_mtime_ns} {st.st_size}"
                except OSError:
                    pass
                found.append(entry)
        return "\n".join(sorted(found))

    def _mark(self) -> None:
        """Remembers what the studio itself put there, to tell it from what the person did in the copy."""
        git(["update-ref", f"refs/studio/{self.branch}", "HEAD"], self.copy)
        (self.copy / ".git" / "studio-dirt").write_text(self._dirt(), encoding="utf-8")

    def _check_out(self) -> bool:
        """Brings the files to the newest state of the branch; returns whether anything changed. Own work in the copy is kept."""
        target = self._rev(f"refs/remotes/origin/{self.branch}")
        if not target:
            raise Trouble("Depoda böyle bir dal yok: {0}", self.branch)
        here, mine = self._rev(f"refs/heads/{self.branch}"), self._rev(f"refs/studio/{self.branch}")
        current = git(["symbolic-ref", "--quiet", "--short", "HEAD"], self.copy)
        if current == self.branch and here == target:
            return False
        try:
            as_left = (self.copy / ".git" / "studio-dirt").read_text(encoding="utf-8")
        except OSError:
            as_left = ""
        try:
            if here and here != mine:  # commits made here
                if current != self.branch:
                    git(["checkout", self.branch], self.copy)
                git(["merge", "--ff-only", target], self.copy)
            else:
                force = ["-f"] if self._dirt() == as_left else []
                git(["checkout", *force, "-B", self.branch, "--track", f"origin/{self.branch}"], self.copy, timeout=900)
        except Trouble as exc:
            if not OWN_WORK_RE.search(str(exc.fill)):
                raise
            raise Trouble("Modun kopyasında senin değişikliklerin var, bu yüzden güncellenmedi: {0}", self.copy) from exc
        self._mark()
        return True

    def update(self) -> bool:
        """Takes over what is new on GitHub. Returns whether files changed."""
        with self._lock:
            try:
                self._fetch(self.key_for(self.repo))
                changed = self._check_out()
            except Trouble as exc:
                self.error = exc
                raise
            self.error = None
            return changed

    def head(self) -> dict:
        try:
            sha, date, subject = git(["log", "-1", "--format=%h%x09%cI%x09%s"], self.copy).split("\t", 2)
        except (Trouble, ValueError):
            return {}
        return {"commit": sha, "date": date, "subject": subject}

    def branches(self) -> list[str]:
        out = git(["for-each-ref", "--sort=-committerdate", "--format=%(refname:lstrip=3)", "refs/remotes/origin"], self.copy)
        return [name for name in out.splitlines() if name and name != "HEAD"]

    def state(self) -> dict:
        """What the page shows."""
        about: dict = {"repo": self.repo, "branch": self.branch, "auto": self.settings.get("auto", True) is not False, "hasKey": bool(self.repo and self.key_for(self.repo)),
                       "checked": self.checked, "job": self.job}
        if self.repo and not self.job and self.ready():
            about.update(connected=True, head=self.head(), branches=self.branches())
        return about

    def forget(self) -> None:
        """Ends the connection and forgets the key. The copy stays: there may be work in it."""
        with self._lock:
            self.settings, self.error = {}, None
            KEY_FILE.unlink(missing_ok=True)

    def due(self) -> bool:
        now = time.time()
        return bool(self.repo) and self.settings.get("auto", True) is not False and not self.job \
            and now - self.seen < self.ACTIVE_FOR and now - self.checked >= self.CHECK_EVERY

    def keep_up(self, changed=lambda: None, connect=lambda: None) -> None:
        """Runs beside the server: looks at GitHub every few minutes while the studio is in use. `connect` is called
        when there is no whole copy yet, for example because the network came up later than the studio."""
        while True:
            time.sleep(5)
            if self.due():
                try:
                    if not self.ready():
                        connect()
                    elif self.update():
                        changed()
                except Trouble:
                    self.checked = time.time()  # the page shows the error; asked again after the usual time
                except Exception:  # noqa: BLE001 - this thread must not end
                    self.checked = time.time()


# ---------------------------------------------------------------- the studio

class Updates:
    """New versions of the studio. `folder` is where it lives; what a person makes there is never touched."""

    OWN = ("config.json", "drafts", "mods", ".studio_token", ".github_key", ".update", ".git")
    KEEP = 3600  # seconds that an answer about a new version stays good

    def __init__(self, folder: Path = STUDIO_DIR, source: str = "bayraktar2215/hoi4-focus-studio", branch: str = "main"):
        self.folder, self.source, self.branch = folder, source, branch
        self.notes = folder / ".update"
        self._known: tuple[float, dict] | None = None
        self._lock = threading.RLock()

    # -- the notes that launch.py and the server leave each other

    def note(self, name: str) -> dict:
        try:
            found = json.loads((self.notes / f"{name}.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return found if isinstance(found, dict) else {}

    def _write(self, name: str, value: dict) -> None:
        self.notes.mkdir(exist_ok=True)
        tmp = self.notes / f"{name}.tmp"
        tmp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.notes / f"{name}.json")

    def pending(self) -> dict:
        """The update whose first start is still to come."""
        return self.note("pending")

    def settle(self) -> None:
        """The new version runs."""
        done = self.pending()
        if done:
            self._write("last", {"ok": True, "from": done["from"], "to": done["to"], "at": time.time()})
            (self.notes / "pending.json").unlink(missing_ok=True)
            shutil.rmtree(self.notes / "old", ignore_errors=True)

    # -- which version

    def how(self) -> str:
        if (self.folder / ".git").exists():
            return "git"
        return "zip" if (self.folder / "version.txt").is_file() else ""

    def current(self) -> str:
        if self.how() == "git":
            return self._git("rev-parse", "HEAD")
        try:
            text = (self.folder / "version.txt").read_text(encoding="utf-8").strip()  # GitHub writes the commit into it when it packs the ZIP
        except OSError:
            return ""
        return text if re.fullmatch(r"[0-9a-f]{40}", text) else ""

    def _git(self, *args: str, timeout: float = 120) -> str:
        return git(list(args), self.folder, timeout=timeout)

    def _get(self, url: str, limit: int) -> bytes:
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "focus-studio"}), timeout=60) as res:
                raw = res.read(limit + 1)
        except (OSError, urllib.error.URLError) as exc:
            raise Trouble("GitHub'a ulaşılamadı, internet bağlantısını kontrol et") from exc
        if len(raw) > limit:
            raise Trouble("İndirilen dosya beklenenden büyük")
        return raw

    def look(self, force: bool = False) -> dict:
        """{"now", "new", "changes"}: the version that runs, the newest one, and what came between them."""
        with self._lock:
            if self._known and not force and time.monotonic() - self._known[0] < self.KEEP:
                return self._known[1]
            how, found = self.how(), {"how": "", "now": "", "new": "", "changes": []}
            if how == "git":
                found = {**found, "how": how, "now": self.current()}
                # Somebody who works on the studio itself has other branches and does not want them moved.
                if self._git("rev-parse", "--abbrev-ref", "HEAD") == self.branch:
                    self._git("fetch", "--no-tags", "origin", f"+refs/heads/{self.branch}:refs/remotes/origin/{self.branch}", timeout=300)
                    newest = self._git("rev-parse", f"refs/remotes/origin/{self.branch}")
                    ahead = self._git("rev-list", "--count", f"{newest}..HEAD") != "0"
                    if newest != found["now"] and not ahead:
                        subjects = self._git("log", "--no-merges", "--format=%s", "-30", f"HEAD..{newest}")
                        found.update(new=newest, changes=subjects.splitlines())
            elif how == "zip":
                found = {**found, "how": how, "now": self.current()}
                raw = self._get(f"{API}/repos/{self.source}/commits?sha={self.branch}&per_page=30", 4 * 1024 * 1024)
                try:
                    commits = [(c["sha"], len(c["parents"]), c["commit"]["message"].strip().partition("\n")[0]) for c in json.loads(raw)]
                    newest = commits[0][0]
                except (ValueError, KeyError, TypeError, IndexError) as exc:
                    raise Trouble("GitHub'a ulaşılamadı, internet bağlantısını kontrol et") from exc
                if re.fullmatch(r"[0-9a-f]{40}", newest) and newest != found["now"]:
                    found["new"] = newest
                    here = next((i for i, c in enumerate(commits) if c[0] == found["now"]), None if found["now"] else 0)
                    found["changes"] = [text for _, parents, text in commits[:here] if parents < 2]
            self._known = (time.monotonic(), found)
            return found

    # -- installing

    def install(self) -> dict:
        """Puts the newest version in place. It runs after the next start; until then the old one goes on."""
        with self._lock:
            found = self.look(force=True)
            if not found["new"]:
                raise Trouble("Stüdyo zaten güncel")
            if found["how"] == "git":
                try:
                    self._git("merge", "--ff-only", found["new"], timeout=300)
                except Trouble as exc:
                    if not OWN_WORK_RE.search(str(exc.fill)):
                        raise
                    raise Trouble("Stüdyonun dosyalarında senin değişikliklerin var, bu yüzden güncellenmedi: {0}", self.folder) from exc
                made: list[str] = []
            else:
                made = self._unpack(found["new"])
            self._write("pending", {"how": found["how"], "from": found["now"], "to": found["new"], "made": made})
            self._known = None
            return found

    def _unpack(self, version: str) -> list[str]:
        """Lays the files of a ZIP over the studio's. The ones they replace wait in .update/old. Returns the files that are new."""
        old, new = self.notes / "old", self.notes / "new"
        for folder in (old, new):
            shutil.rmtree(folder, ignore_errors=True)
            folder.mkdir(parents=True)
        package = self.notes / "new.zip"
        package.write_bytes(self._get(f"{GITHUB}/{self.source}/archive/{version}.zip", 200 * 1024 * 1024))
        files: list[str] = []
        try:
            with zipfile.ZipFile(package) as z:
                for item in z.infolist():
                    rel = item.filename.partition("/")[2]  # the first folder is named after the version
                    parts = rel.split("/")
                    if item.is_dir() or not rel or parts[0] in self.OWN:
                        continue
                    if any(p in ("", ".", "..") for p in parts) or re.search(r'[\\:*?"<>|]', rel):
                        raise Trouble("İndirilen sürüm bozuk, stüdyo değiştirilmedi")
                    (new / rel).parent.mkdir(parents=True, exist_ok=True)
                    (new / rel).write_bytes(z.read(item))
                    files.append(rel)
        except (zipfile.BadZipFile, OSError) as exc:
            raise Trouble("İndirilen sürüm bozuk, stüdyo değiştirilmedi") from exc
        finally:
            package.unlink(missing_ok=True)
        if not {"server.py", "app.html", "version.txt"} <= set(files):
            raise Trouble("İndirilen sürüm bozuk, stüdyo değiştirilmedi")
        made = [rel for rel in files if not (self.folder / rel).exists()]
        moved: list[str] = []
        try:
            for rel in files:
                there = self.folder / rel
                if there.exists():
                    if there.read_bytes() == (new / rel).read_bytes():
                        continue
                    (old / rel).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(there, old / rel)
                there.parent.mkdir(parents=True, exist_ok=True)
                moved.append(rel)
                os.replace(new / rel, there)
        except OSError as exc:
            self._put_back(made)
            raise Trouble("Dosya yazılamadı: {0}", exc.strerror) from exc
        shutil.rmtree(new, ignore_errors=True)
        return made

    def _put_back(self, made: list[str]) -> None:
        old = self.notes / "old"
        for path in old.rglob("*"):
            if path.is_file():
                shutil.copy2(path, self.folder / path.relative_to(old))
        for rel in made:
            (self.folder / rel).unlink(missing_ok=True)

    def roll_back(self, why: str = "") -> bool:
        """Puts the version from before the last update back, because the new one did not start."""
        done = self.pending()
        if not done:
            return False
        (self.notes / "pending.json").unlink(missing_ok=True)  # first, so that a failure here is not repeated for ever
        self._write("last", {"ok": False, "from": done["from"], "to": done["to"], "why": why[-1500:], "at": time.time()})
        if done.get("how") == "git":
            self._git("reset", "--keep", done["from"], timeout=300)  # leaves alone what the person changed in other files
        else:
            self._put_back(done.get("made") or [])
        return True

    def last(self) -> dict:
        """How the last update ended."""
        note = self.note("last")
        return {k: note[k] for k in ("ok", "to", "why", "at") if k in note}

    def state(self, force: bool = False) -> dict:
        found, last = self.look(force), self.last()
        # A version that did not start is not offered again; the next one is.
        return {**found, "failed": last.get("ok") is False and last.get("to") == found["new"], "last": last}
