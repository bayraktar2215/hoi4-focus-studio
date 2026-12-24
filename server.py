#!/usr/bin/env python3
"""HOI4 Focus Studio: mobile/tablet focus tree editor server (Python 3.10+, stdlib only).

Serves an installable PWA + REST API for one Hearts of Iron IV mod folder:
- Reads focus trees, events, localisation and `.dds` icons live from disk or from any git branch
- Decodes `.dds` icons & leader portraits to PNG/WebP on the fly with RAM + disk caching
- Keeps drafts in `drafts/<TAG>.json`, never inside the mod folder, behind token auth

Pillow is optional: it adds WebP output and PNG/JPG -> DDS conversion.
"""

import argparse
import base64
import colorsys
import functools
import gzip
import hashlib
import http.client
import http.cookies
import json
import io
import math
import mmap
import os
import re
import secrets
import shutil
import struct
import subprocess
import sys
import textwrap
import threading
import time
import unicodedata
import urllib.parse
import webbrowser
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import github

try:
    from PIL import Image as _PIL_Image
    _HAS_PIL = True
except Exception:
    _PIL_Image = None
    _HAS_PIL = False

STUDIO_DIR = Path(__file__).resolve().parent
APP_HTML = STUDIO_DIR / "app.html"
SW_JS = STUDIO_DIR / "sw.js"
SCRIPTS = {"/sim.js": STUDIO_DIR / "sim.js", "/map.js": STUDIO_DIR / "map.js", "/super.js": STUDIO_DIR / "super.js", "/film.js": STUDIO_DIR / "film.js"}

# One draft can hold a whole tree plus the snapshot it is compared with.
MAX_DRAFT_BYTES = 16 * 1024 * 1024

# HOI4 country tags: a letter, then two letters or digits.
TAG_PATTERN = r"[A-Z][A-Z0-9]{2}"

CONFIG: dict = {}
MOD_ROOT = STUDIO_DIR
MOD_HAS_GIT = False
NO_MOD, NO_MOD_FOLDER = Path(), ".no_mod"  # playing without a mod, and the empty folder that takes its place
GAME_ROOT: Path | None = None  # the installed game: only read, for what the mod does not contain
WORLD_ROOT = STUDIO_DIR / "world"  # the studio's own countries, map and rules, for when the game is not installed
READY_MADE = False  # GAME_ROOT is WORLD_ROOT
STUDIO_TOKEN = ""
CONFIG_PATH: Path | None = None  # where choices made on the page are kept; None: nowhere
LINK = github.ModLink()     # the repository on GitHub that the mod comes from
UPDATES = github.Updates()  # new versions of the studio
OPEN_DOOR = False  # no access key: only for a server that nobody but its owner can reach, as in a Colab notebook
RESTART_CODE, RELINK_CODE = 75, 76  # tell launch.py to start the server again; see there
RESTARTING = threading.Event()


# ---------------------------------------------------------------------- languages
# Texts are written in Turkish in the code. lang/<code>.json maps each of them to another
# language; app.html uses the same files.

LANG_DIR = STUDIO_DIR / "lang"
OS_LANG = ""


def load_languages() -> dict[str, dict[str, str]]:
    found = {}
    for path in sorted(LANG_DIR.glob("*.json")):
        try:
            texts = json.loads(path.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError) as exc:
            print(f"{path.name}: {exc}", file=sys.stderr)
            continue
        if re.fullmatch(r"[a-z]{2}", path.stem) and isinstance(texts, dict):
            found[path.stem] = {str(k): str(v) for k, v in texts.items()}
    return found


LANGS = load_languages()


def pick_language(*wanted: str | None) -> str:
    """The first supported language among the given codes ("en-US,tr;q=0.8" also works)."""
    for item in wanted:
        for part in str(item or "").split(","):
            code = part.strip()[:2].lower()
            if code == "tr" or code in LANGS:
                return code
    return "en" if "en" in LANGS else "tr"


def tr(lang: str, text: str, *args: object) -> str:
    text = LANGS.get(lang, {}).get(text, text)
    return re.sub(r"\{(\d+)\}", lambda m: str(args[int(m[1])]) if int(m[1]) < len(args) else m[0], text)


def say(text: str, *args: object) -> str:
    """A text for the terminal, in the language of the config or of the computer."""
    return tr(pick_language(CONFIG.get("language"), OS_LANG), text, *args)


def os_language() -> str:
    if sys.platform == "win32":
        import ctypes
        import locale
        return locale.windows_locale.get(ctypes.windll.kernel32.GetUserDefaultUILanguage(), "")
    return os.environ.get("LC_ALL") or os.environ.get("LC_MESSAGES") or os.environ.get("LANG") or ""


def load_config(path: Path) -> dict:
    if not path.is_file():
        return {}
    try:
        cfg = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        raise SystemExit(say("Ayar dosyası okunamadı: {0}", path) + f"\n  {exc}")
    if not isinstance(cfg, dict):
        raise SystemExit(say("Ayar dosyası bir JSON nesnesi olmalı: {0}", path))
    return cfg


def configure(config: dict, mod_root: Path, data_dir: Path, token_file: Path, cache_dir: Path | None = None) -> None:
    """Point the server at a mod folder and a data folder. Must run before serving."""
    global CONFIG, MOD_ROOT, MOD_HAS_GIT, STUDIO_TOKEN, GAME_ROOT, READY_MADE
    global DRAFTS_DIR, DRAFT_ICONS_DIR, ICON_DISK_CACHE_DIR, SNAPSHOTS_DIR
    global EXPORTS_DIR, EVENT_DRAFTS_DIR, SCENARIOS_DIR, EVENT_PICS_DIR, FAVORITES_FILE
    CONFIG = config
    _PARSED.clear()
    _TREE_CACHE.clear()
    MOD_ROOT = mod_root
    MOD_HAS_GIT = is_git_root(mod_root)
    GAME_ROOT = find_game(config.get("gamePath", ""))
    READY_MADE = GAME_ROOT is None and config.get("readyWorld", True) is not False and (WORLD_ROOT / "common").is_dir()
    if READY_MADE:
        GAME_ROOT = WORLD_ROOT
    DRAFTS_DIR = data_dir
    DRAFT_ICONS_DIR = DRAFTS_DIR / "icons"
    ICON_DISK_CACHE_DIR = cache_dir or DRAFTS_DIR / ".icon_cache"
    SNAPSHOTS_DIR = DRAFTS_DIR / ".snapshots"
    EXPORTS_DIR = DRAFTS_DIR / "exports"
    EVENT_DRAFTS_DIR = DRAFTS_DIR / ".events"
    SCENARIOS_DIR = DRAFTS_DIR / ".scenarios"
    EVENT_PICS_DIR = DRAFTS_DIR / "event_pics"
    FAVORITES_FILE = DRAFTS_DIR / ".favorites.json"
    for folder in (
        DRAFTS_DIR, DRAFT_ICONS_DIR, ICON_DISK_CACHE_DIR, SNAPSHOTS_DIR,
        EXPORTS_DIR, EVENT_DRAFTS_DIR, SCENARIOS_DIR, EVENT_PICS_DIR,
    ):
        folder.mkdir(parents=True, exist_ok=True)
    STUDIO_TOKEN = get_or_create_token(token_file)


def use_mod(mod_root: Path) -> None:
    """Another mod while the server runs."""
    global MOD_ROOT, MOD_HAS_GIT, _REFS_CACHE, _APP_HTML_CACHE
    has_git = is_git_root(mod_root)
    with _LOCK:
        MOD_ROOT, MOD_HAS_GIT = mod_root, has_git
        for cache in (_PARSED, _TREE_CACHE, _PNG_CACHE, _JSON_RESP_CACHE, _IMAGE_SIZES):
            cache.clear()
        _REFS_CACHE, _APP_HTML_CACHE = (0.0, None), (None, b"")


def save_config(key: str, value: object) -> None:
    """Keeps one setting that was chosen on the page; None takes it out. The rest of the file stays as it is."""
    try:
        kept = load_config(CONFIG_PATH) if CONFIG_PATH else {}
    except SystemExit:  # somebody is in the middle of editing it
        raise github.Trouble("Ayar dosyası okunamadı: {0}", CONFIG_PATH) from None
    for config in (CONFIG, kept):
        if value is None:
            config.pop(key, None)
        else:
            config[key] = value
    if CONFIG_PATH:
        write_atomic(CONFIG_PATH, (json.dumps(kept, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def empty_mod() -> Path:
    """The empty folder that takes the place of a mod."""
    folder = DRAFTS_DIR / NO_MOD_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def mod_without_link() -> Path:
    """The mod that is open when none comes from GitHub."""
    if CONFIG.get("modPath"):
        folder = ((CONFIG_PATH.parent if CONFIG_PATH else STUDIO_DIR) / str(CONFIG["modPath"])).resolve()
        if folder.is_dir():
            return folder
    return empty_mod()


def link_in_use() -> bool:
    return bool(LINK.repo) and (MOD_ROOT == LINK.copy or MOD_ROOT.parent == LINK.copy)


def connect_mod(address: str, branch: str = "", key: str = "", auto: bool = True) -> None:
    """Fetches the mod from GitHub and opens it. The page asks for the state meanwhile."""
    try:
        settings = LINK.connect(address, branch, key, auto)
        save_config("modRepo", settings)
        use_mod(LINK.mod_folder())
    except github.Trouble as exc:
        LINK.error = exc
    except Exception as exc:  # the page would wait for ever
        LINK.error = github.Trouble("Beklenmeyen hata: {0}", exc)


def mod_files_changed() -> None:
    """After an update of the copy. Changed files are noticed by themselves; the branches have new commits."""
    global _REFS_CACHE
    if link_in_use():
        folder = LINK.mod_folder()
        if folder != MOD_ROOT:
            use_mod(folder)
        _REFS_CACHE = (0.0, None)


def restart_soon(srv: ThreadingHTTPServer) -> None:
    """Ends the server after the answer that is on its way; launch.py starts it again."""
    def run() -> None:
        time.sleep(0.6)
        RESTARTING.set()
        srv.shutdown()
    threading.Thread(target=run, daemon=True).start()


def client_config() -> dict:
    """The part of the config the browser needs (never the mod path or the token)."""
    keys = ("title", "countries", "defaultTag", "defaultDraftTag", "defaultEventTag",
            "iconFilters", "promptRules", "storageKey", "language", "localLabel")
    return {**{k: CONFIG[k] for k in keys if k in CONFIG}, **({"readyWorld": True} if READY_MADE else {}), **({"noMod": True} if MOD_ROOT.name == NO_MOD_FOLDER else {}),
            "modKey": hashlib.sha256(str(MOD_ROOT).encode("utf-8", errors="replace")).hexdigest()[:10]}  # tells mods apart without naming them


def studio_title() -> str:
    return str(CONFIG.get("title") or "HOI4 Focus Studio")


# --------------------------------------------------------------------- documents
# Drafts are saved from several devices at once, so every write is atomic, runs under a
# per-file lock, and names the version it was based on.

_DOC_LOCKS: dict[str, threading.Lock] = {}
_DOC_LOCKS_GUARD = threading.Lock()


def doc_lock(path: Path) -> threading.Lock:
    with _DOC_LOCKS_GUARD:
        return _DOC_LOCKS.setdefault(str(path), threading.Lock())


def doc_version(raw: bytes) -> str:
    return hashlib.blake2b(raw, digest_size=8).hexdigest()


def encode_doc(obj: object) -> bytes:
    # A cut-off emoji reaches us as a lone surrogate, which UTF-8 cannot encode.
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8", errors="replace")


def write_atomic(dest: Path, raw: bytes) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f".{dest.name}.{secrets.token_hex(4)}.tmp")
    tmp.write_bytes(raw)
    try:
        for attempt in range(12):
            try:
                os.replace(tmp, dest)
                return
            except PermissionError:
                # Windows: an antivirus scan or another reader may hold the file briefly.
                if attempt == 11:
                    raise
                time.sleep(0.02 * (attempt + 1))
    finally:
        tmp.unlink(missing_ok=True)


# Raw bytes by path, valid while the file keeps its time and size. An antivirus scans each file on
# the first read after a write, which made every save slow down the reads that followed it.
_DOC_CACHE: dict[str, tuple[int, int, bytes]] = {}


def _read_raw(path: Path) -> bytes | None:
    """Call with the file's lock held."""
    try:
        st = path.stat()
    except FileNotFoundError:
        return None
    hit = _DOC_CACHE.get(str(path))
    if hit and hit[:2] == (st.st_mtime_ns, st.st_size):
        return hit[2]
    raw = path.read_bytes()
    _DOC_CACHE[str(path)] = (st.st_mtime_ns, st.st_size, raw)
    return raw


def _write_raw(path: Path, raw: bytes) -> None:
    """Call with the file's lock held."""
    write_atomic(path, raw)
    st = path.stat()
    _DOC_CACHE[str(path)] = (st.st_mtime_ns, st.st_size, raw)


def read_doc(path: Path) -> tuple[dict | None, str]:
    """Returns (document, version); version is "none" when there is no file."""
    with doc_lock(path):
        raw = _read_raw(path)
    if raw is None:
        return None, "none"
    try:
        obj = json.loads(raw.decode("utf-8-sig"))
    except ValueError:
        obj = None
    return (obj if isinstance(obj, dict) else None), doc_version(raw)


def load_all_docs(folder: Path) -> tuple[dict, dict]:
    docs, versions = {}, {}
    for path in sorted(folder.glob("*.json")):
        if not re.fullmatch(TAG_PATTERN, path.stem):
            continue
        obj, version = read_doc(path)
        if obj is None:
            continue
        if not obj.get("updatedAt"):
            obj["updatedAt"] = int(path.stat().st_mtime * 1000)
        docs[path.stem] = obj
        versions[path.stem] = version
    return docs, versions


def save_doc(path: Path, data: dict, base: str | None, backup_as: str | None = None) -> dict:
    """Write a draft unless it changed since `base`.

    base=None means the client sent no version (an old cached page): then only a save that is
    older than the stored draft is refused. backup_as names the snapshot folder that keeps the
    stored draft before it is replaced.
    """
    raw = encode_doc(data)
    with doc_lock(path):
        current = _read_raw(path)
        cur_version = doc_version(current) if current is not None else "none"
        cur_obj = None
        if current is not None:
            try:
                cur_obj = json.loads(current.decode("utf-8-sig"))
            except ValueError:
                cur_obj = None
        if current is not None and raw != current:
            if base is None:
                stale = isinstance(cur_obj, dict) and _ts(cur_obj) > _ts(data)
            else:
                stale = base != cur_version
            if stale:
                return {"ok": False, "conflict": True, "version": cur_version, "doc": cur_obj}
            if backup_as and isinstance(cur_obj, dict):
                save_snapshot(backup_as, cur_obj, "Otomatik: üzerine yazılmadan önce", auto=True)
        _write_raw(path, raw)
    return {"ok": True, "version": doc_version(raw)}


def doc_size(doc: dict) -> int:
    return len(doc.get("nodes") or doc.get("events") or [])


def _ts(obj: dict) -> float:
    try:
        return float(obj.get("updatedAt") or 0)
    except (TypeError, ValueError):
        return 0.0


def save_snapshot(folder: str, doc: dict, label: str, auto: bool = False) -> str:
    sdir = SNAPSHOTS_DIR / folder
    sdir.mkdir(parents=True, exist_ok=True)
    suffix = "-auto" if auto else ""
    ts_ms = int(time.time() * 1000)
    while (sdir / f"{ts_ms}{suffix}.json").exists():
        ts_ms += 1
    snap_id = f"{ts_ms}{suffix}"
    write_atomic(sdir / f"{snap_id}.json", encode_doc(
        {"id": snap_id, "label": label, "createdAt": ts_ms, "auto": auto, "draft": doc}
    ))
    # Keep the last 20 of each kind, so automatic backups never push out the user's own.
    same_kind = sorted(p for p in sdir.glob("*.json") if p.stem.endswith("-auto") == auto)
    for old in same_kind[:-20]:
        old.unlink(missing_ok=True)
    return snap_id


_EVENT_PICS_CACHE: tuple[float, dict[str, Path]] = (0.0, {})


def list_event_pics(force: bool = False) -> dict[str, Path]:
    global _EVENT_PICS_CACHE
    now = time.monotonic()
    if not force and _EVENT_PICS_CACHE[1] and (now - _EVENT_PICS_CACHE[0]) < _WORKTREE_CACHE_TTL:
        return _EVENT_PICS_CACHE[1]
    pics: dict[str, Path] = {}
    if not EVENT_PICS_DIR.is_dir():
        return pics
    for p in sorted(EVENT_PICS_DIR.iterdir()):
        if not p.is_file() or p.suffix.lower() not in _DRAFT_ICON_MIME:
            continue
        stem = p.stem
        if not re.match(r"^[A-Za-z0-9_]+$", stem):
            continue
        sprite = stem if stem.startswith("GFX_") else f"GFX_{stem}"
        pics[sprite] = p
    _EVENT_PICS_CACHE = (now, pics)
    return pics


_BRACE_RE = re.compile(r'"(?:\\.|[^"\\\n])*"|[{}]')
_ENTRY_RE = re.compile(
    r'([A-Za-z0-9_.:@^\[\]\-]+)\s*(<=|>=|!=|=|<|>)\s*(\{|"(?:\\.|[^"\\\n])*"|[^\s{}"]+)'
)


def find_block_end(text: str, start: int) -> int:
    """`start` is just after a `{`; returns the index just after its matching `}`."""
    depth = 1
    for m in _BRACE_RE.finditer(text, start):
        ch = m.group()
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return m.end()
    return len(text) + 1


def iter_entries(blk: str):
    """Yield (key, operator, value, is_block) for the direct children of a script block."""
    pos = 0
    while True:
        m = _ENTRY_RE.search(blk, pos)
        if not m:
            return
        key, op, val = m.groups()
        if val == "{":
            end = find_block_end(blk, m.end())
            yield key, op, blk[m.end() : end - 1], True
            pos = end
        else:
            yield key, op, val, False
            pos = m.end()


def tidy_block(body: str) -> str:
    lines = [ln.rstrip() for ln in body.splitlines() if ln.strip()]
    if not lines:
        return ""
    if len(lines) > 1 and body[: len(body) - len(body.lstrip())].count("\n") == 0:
        # `{ first = 1` on the opening line: dedent the rest on its own.
        return "\n".join([lines[0].strip(), textwrap.dedent("\n".join(lines[1:]))])
    return textwrap.dedent("\n".join(lines)).strip()


def raw_entry(key: str, op: str, val: str, is_block: bool) -> str:
    if not is_block:
        return f"{key} {op} {val}"
    body = tidy_block(val)
    if "\n" not in body:
        return f"{key} {op} {{ {body} }}" if body else f"{key} {op} {{ }}"
    return f"{key} {op} {{\n" + textwrap.indent(body, "\t") + "\n}"


def script_number(val: str, default: float) -> int | float:
    try:
        num = float(val)
    except ValueError:
        return default
    return int(num) if num.is_integer() else num


def parse_events_text(text: str, loc: dict, file_rel: str) -> list[dict]:
    """Event definitions are top-level blocks; the same keyword nested deeper is an effect call."""
    events = []
    for ev_type, _op, blk, is_block in iter_entries(with_constants(strip_comments(text))):
        if not is_block or ev_type not in ("country_event", "news_event"):
            continue
        scalar: dict[str, str] = {}
        options = []
        extra = []
        for key, op, val, sub_block in iter_entries(blk):
            if key == "option" and sub_block:
                name, effects = "", []
                for okey, oop, oval, oblock in iter_entries(val):
                    if okey == "name" and not oblock and not name:
                        name = oval.strip('"')
                    else:
                        effects.append(raw_entry(okey, oop, oval, oblock))
                options.append({
                    "key": name,
                    "label": loc.get(name, name) if name else "",
                    "effect": "\n".join(effects),
                })
            elif key in ("id", "title", "desc", "picture", "is_triggered_only", "fire_only_once") \
                    and not sub_block and key not in scalar:
                scalar[key] = val.strip('"')
            else:
                extra.append(raw_entry(key, op, val, sub_block))
        eid = scalar.get("id")
        if not eid:
            continue
        t_key, d_key = scalar.get("title", ""), scalar.get("desc", "")
        tag = eid.split("_")[0].upper() if "_" in eid else Path(file_rel).stem.split("_")[0].upper()
        events.append({
            "id": eid,
            "type": ev_type,
            "tag": tag[:3],
            "file": file_rel,
            "titleKey": t_key,
            "title": loc.get(t_key, t_key or eid),
            "descKey": d_key,
            "desc": loc.get(d_key, d_key),
            "picture": scalar.get("picture", ""),
            "isTriggeredOnly": scalar.get("is_triggered_only") == "yes",
            "fireOnlyOnce": scalar.get("fire_only_once") == "yes",
            "options": options,
            "extra": extra,
        })
    return events


def image_bytes_to_dds_100x88(raw_bytes: bytes) -> bytes | None:
    """Center-crop & resize any image to 100x88 uncompressed BGRA32 DDS (HOI4 goal icon format)."""
    if not _HAS_PIL:
        return None
    img = _PIL_Image.open(io.BytesIO(raw_bytes)).convert("RGBA")
    tw, th = 100, 88
    iw, ih = img.size
    if iw == 0 or ih == 0:
        return None
    scale = min(tw / iw, th / ih)
    nw, nh = max(1, int(round(iw * scale))), max(1, int(round(ih * scale)))
    resized = img.resize((nw, nh), _PIL_Image.Resampling.LANCZOS)
    canvas = _PIL_Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    canvas.paste(resized, ((tw - nw) // 2, (th - nh) // 2))
    rgba = canvas.tobytes()
    bgra = bytearray(len(rgba))
    bgra[0::4] = rgba[2::4]
    bgra[1::4] = rgba[1::4]
    bgra[2::4] = rgba[0::4]
    bgra[3::4] = rgba[3::4]
    header = bytearray(128)
    header[0:4] = b"DDS "
    struct.pack_into("<I", header, 4, 124)       # dwSize
    struct.pack_into("<I", header, 8, 0x100F)    # CAPS | HEIGHT | WIDTH | PIXELFORMAT
    struct.pack_into("<I", header, 12, th)       # dwHeight
    struct.pack_into("<I", header, 16, tw)       # dwWidth
    struct.pack_into("<I", header, 20, tw * 4)   # dwPitchOrLinearSize
    struct.pack_into("<I", header, 76, 32)       # ddspf.dwSize
    struct.pack_into("<I", header, 80, 0x41)     # DDPF_RGB | DDPF_ALPHAPIXELS
    struct.pack_into("<I", header, 88, 32)       # dwRGBBitCount
    struct.pack_into("<I", header, 92, 0x00FF0000)
    struct.pack_into("<I", header, 96, 0x0000FF00)
    struct.pack_into("<I", header, 100, 0x000000FF)
    struct.pack_into("<I", header, 104, 0xFF000000)
    struct.pack_into("<I", header, 108, 0x1000)  # DDSCAPS_TEXTURE
    return bytes(header) + bytes(bgra)


def load_favorites() -> list[str]:
    try:
        if FAVORITES_FILE.is_file():
            obj = json.loads(FAVORITES_FILE.read_text(encoding="utf-8"))
            if isinstance(obj, list):
                return sorted({str(x) for x in obj if x})
    except Exception:
        pass
    return []


def save_favorites(favs: list[str]) -> list[str]:
    clean = sorted({str(x) for x in favs if x})
    with doc_lock(FAVORITES_FILE):
        write_atomic(FAVORITES_FILE, encode_doc(clean))
    return clean


_DRAFT_ICONS_CACHE: tuple[float, dict[str, Path]] = (0.0, {})
_DRAFT_ICONS_SIG = ""
_WORKTREE_CACHE_TTL = 15.0
_BUNDLE_CHECK_SECONDS = 2.0  # how often the files of the mod are looked at for changes
_REFS_CACHE: tuple[float, dict | None] = (0.0, None)
_REFS_CACHE_TTL = 10.0
_REFS_BUILD_LOCK = threading.Lock()
_APP_HTML_CACHE: tuple[tuple[int, int] | None, bytes] = (None, b"")
_JSON_RESP_CACHE: dict[tuple, tuple[bytes, bytes, str]] = {}  # key -> (raw, gzip, etag)


def get_app_html_bytes() -> bytes:
    global _APP_HTML_CACHE
    st = APP_HTML.stat()
    sig = (st.st_mtime_ns, st.st_size)
    if _APP_HTML_CACHE[0] != sig:
        page = APP_HTML.read_text(encoding="utf-8")
        for marker, value in (("/*STUDIO_CONFIG*/{}", client_config()), ("/*STUDIO_LANGS*/{}", LANGS)):
            # "<" is escaped so that a country name can never close the script element.
            text = json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
            page = page.replace(marker, text, 1)
        _APP_HTML_CACHE = (sig, page.encode("utf-8"))
    return _APP_HTML_CACHE[1]


_DRAFT_ICON_MIME = {
    ".dds": "image/png",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}


def list_draft_icons(force: bool = False) -> dict[str, Path]:
    global _DRAFT_ICONS_CACHE, _DRAFT_ICONS_SIG
    now = time.monotonic()
    if not force and _DRAFT_ICONS_CACHE[1] and (now - _DRAFT_ICONS_CACHE[0]) < _WORKTREE_CACHE_TTL:
        return _DRAFT_ICONS_CACHE[1]
    icons: dict[str, Path] = {}
    sig = hashlib.blake2b(digest_size=6)
    if not DRAFT_ICONS_DIR.is_dir():
        return icons
    for p in sorted(DRAFT_ICONS_DIR.rglob("*")):
        if not p.is_file() or p.suffix.lower() not in _DRAFT_ICON_MIME:
            continue
        stem = p.stem
        if not re.match(r"^[A-Za-z0-9_]+$", stem):
            continue
        sprite = stem if stem.startswith("GFX_") else f"GFX_{stem}"
        icons[sprite] = p
        st = p.stat()
        sig.update(f"{sprite}|{st.st_mtime_ns}|{st.st_size}\n".encode("utf-8"))
    _DRAFT_ICONS_SIG = sig.hexdigest()
    _DRAFT_ICONS_CACHE = (now, icons)
    return icons

_FOCUS_SCALAR_KEYS = {"id", "icon", "x", "y", "cost", "relative_position_id"}
_FOCUS_BLOCK_KEYS = {
    "prerequisite", "mutually_exclusive", "available", "bypass",
    "completion_reward", "ai_will_do", "search_filters",
}

_LOCK = threading.Lock()
FOREVER = "private, max-age=31536000, immutable"  # for addresses that name the version of what they give
_BUILD_LOCKS: dict[str, threading.Lock] = {}
_TREE_CACHE = {}   # (ref, commit) -> {"trees": ..., "spriteMap": ..., "icons": ..., "leaders": ...}
_PNG_CACHE = {}    # (ref_or_commit, kind, key) -> bytes
_APP_ICON_192 = None

def country_label(tag: str) -> str:
    return str((CONFIG.get("countries") or {}).get(tag) or tag)


def leader_crop(tag: str) -> tuple[int, int, int, int]:
    crop = (CONFIG.get("leaderCrops") or {}).get(tag)
    if isinstance(crop, list) and len(crop) == 4:
        return tuple(int(v) for v in crop)
    return (20, 10, 136, 126)


def get_or_create_token(token_file: Path) -> str:
    if token_file.is_file():
        tok = token_file.read_text(encoding="utf-8").strip()
        if len(tok) >= 6:
            return tok
    tok = secrets.token_urlsafe(18)
    token_file.write_text(tok + "\n", encoding="utf-8")
    return tok


def token_matches(candidate: str | None) -> bool:
    # Compared as bytes: compare_digest raises on non-ASCII text.
    return bool(candidate) and secrets.compare_digest(
        candidate.strip().encode("utf-8", errors="replace"), STUDIO_TOKEN.encode("utf-8")
    )


def git_env(folder: Path) -> dict | None:
    """The copy from GitHub may belong to another account of this computer than the one that runs the studio."""
    return github.git_environment(LINK.copy) if LINK.repo and folder.is_relative_to(LINK.copy) else None


def is_git_root(folder: Path) -> bool:
    """False too for a subfolder of a repository, whose branches hold other paths than the mod's."""
    try:
        res = subprocess.run([github.git_program(), "rev-parse", "--show-prefix"], cwd=folder, env=git_env(folder), capture_output=True, check=False)
    except FileNotFoundError:
        return False
    return res.returncode == 0 and not res.stdout.strip()


def run_git_bytes(args: list, stdin: bytes | None = None) -> tuple[int, bytes, str]:
    if not MOD_HAS_GIT:
        return 128, b"", "Mod klasörü bir git deposunun kökü değil"
    try:
        res = subprocess.run([github.git_program(), *args], cwd=MOD_ROOT, env=git_env(MOD_ROOT), input=stdin, capture_output=True, check=False)
    except FileNotFoundError:
        return 127, b"", "git bulunamadı"
    return res.returncode, res.stdout, res.stderr.decode("utf-8", errors="replace")


def git_rev_for_ref(ref: str) -> str:
    if ref.startswith("local/"):
        return f"refs/heads/{ref[6:]}"
    return ref


def list_source_refs(force: bool = False) -> dict:
    with _REFS_BUILD_LOCK:  # one git run at a time; parallel requests share its result
        if not force and _REFS_CACHE[1] is not None and (time.monotonic() - _REFS_CACHE[0]) < _REFS_CACHE_TTL:
            return _REFS_CACHE[1]
        return _list_source_refs_uncached()


def _list_source_refs_uncached() -> dict:
    global _REFS_CACHE
    # 1. GitHub remote branches (origin/*)
    rc, out, _ = run_git_bytes([
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname:short)\t%(objectname:short)\t%(subject)\t%(committerdate:short)",
        "refs/remotes/origin",
    ])
    github_refs = []
    if rc == 0:
        for line in out.decode("utf-8", errors="replace").splitlines():
            parts = line.split("\t")
            if len(parts) < 4:
                continue
            rname, sha, subj, dt = parts[0], parts[1], parts[2], parts[3]
            if rname in ("origin", "origin/HEAD") or not rname.startswith("origin/"):
                continue
            github_refs.append({
                "source": "github",
                "ref": rname,
                "label": f"{rname} ({sha})",
                "commit": sha,
                "subject": subj,
                "date": dt,
            })
    github_refs.sort(key=lambda r: (r["ref"] not in ("origin/main", "origin/master"), r["ref"]))

    # 2. Live working tree + local branches (refs/heads/*)
    _, head_sha, _ = run_git_bytes(["rev-parse", "--short", "HEAD"])
    _, br_out, _ = run_git_bytes(["rev-parse", "--abbrev-ref", "HEAD"])
    _, st_out, _ = run_git_bytes(["status", "--porcelain"])
    head_s = head_sha.decode("utf-8", errors="replace").strip()
    br_s = br_out.decode("utf-8", errors="replace").strip()
    dirty_lines = [ln for ln in st_out.decode("utf-8", errors="replace").splitlines() if ln.strip()]
    dirty_count = len(dirty_lines)

    # A mod folder without git still works: it only has the live files. The page writes the labels.
    local_refs = [{
        "source": "local",
        "ref": "WORKTREE",
        "commit": "WORKTREE",
        "branch": br_s,
        "head": head_s,
        "dirtyCount": dirty_count,
    }]

    rc_l, out_l, _ = run_git_bytes([
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname:short)\t%(objectname:short)\t%(subject)\t%(committerdate:short)",
        "refs/heads",
    ])
    local_branches = []
    if rc_l == 0:
        for line in out_l.decode("utf-8", errors="replace").splitlines():
            parts = line.split("\t")
            if len(parts) < 4:
                continue
            bname, sha, subj, dt = parts[0], parts[1], parts[2], parts[3]
            local_branches.append({
                "source": "local",
                "ref": f"local/{bname}",
                "branch": bname,
                "commit": sha,
                "subject": subj,
                "date": dt,
            })
    local_branches.sort(key=lambda r: (0 if r["branch"] == br_s else 1, r["branch"]))
    local_refs.extend(local_branches)

    result = {"github": github_refs, "local": local_refs}
    _REFS_CACHE = (time.monotonic(), result)
    return result


def validate_ref(ref: str) -> tuple[bool, str, str]:
    sources = list_source_refs()
    for src_name in ("github", "local"):
        for item in sources[src_name]:
            if item["ref"] == ref:
                return True, item["commit"], src_name
    return False, "", ""


def file_versions(ref: str, folders: list[str]) -> dict[str, str]:
    """path -> something that changes with the content: the blob of a branch, or time and size on disk."""
    found: dict[str, str] = {}
    if ref == "WORKTREE":
        skip = len(str(MOD_ROOT)) + 1
        todo = [str(MOD_ROOT / folder) for folder in folders]
        while todo:
            try:
                with os.scandir(todo.pop()) as entries:
                    for entry in entries:
                        if entry.is_dir():
                            todo.append(entry.path)
                        elif entry.is_file():
                            st = entry.stat()
                            found[entry.path[skip:].replace("\\", "/")] = f"{st.st_mtime_ns}-{st.st_size}"
            except OSError:
                continue
        return found
    rc, out, _ = run_git_bytes(["ls-tree", "-r", "-z", git_rev_for_ref(ref), "--", *folders])
    for line in out.decode("utf-8", errors="replace").split("\0") if rc == 0 else []:
        info, _, rel = line.partition("\t")
        if rel:
            found[rel] = info.split()[2]
    return found


def list_ref_files(ref: str, subdirs: list[str]) -> list[str]:
    return sorted(file_versions(ref, subdirs))


def read_ref_bytes(ref: str, rel_path: str) -> bytes | None:
    rel_clean = rel_path.replace("\\", "/").lstrip("/")
    if ref == "WORKTREE":
        target = (MOD_ROOT / rel_clean).resolve()
        if MOD_ROOT.resolve() not in target.parents and target != MOD_ROOT.resolve():
            return None
        if target.is_file():
            return target.read_bytes()
        return None
    git_rev = git_rev_for_ref(ref)
    rc, out, _ = run_git_bytes(["show", f"{git_rev}:{rel_clean}"])
    return out if rc == 0 else None


FROM_GAME = "game"  # the version of a file that comes from the installed game
_PARSED: dict[tuple, dict] = {}  # (kind, path) -> {(version, context): what was read from that file}
PARSED_VERSIONS = 6  # kept of each file: the disk and the branches somebody is looking at


def read_many(ref: str, files: list[tuple[str, str]]) -> list[bytes]:
    """The content of (path, version) pairs. A branch costs one git process, not one per file."""
    blobs: dict[str, bytes] = {}
    wanted = [version for _rel, version in files if version != FROM_GAME] if ref != "WORKTREE" else []
    if wanted:
        _rc, out, _ = run_git_bytes(["cat-file", "--batch"], stdin="\n".join(wanted).encode() + b"\n")
        pos = 0
        for version in wanted:
            end = out.find(b"\n", pos)
            if end < 0:
                break
            size = int(out[pos:end].split()[-1])
            blobs[version] = out[end + 1 : end + 1 + size]
            pos = end + size + 2
    return [(read_game_bytes(rel) if version == FROM_GAME else blobs.get(version) if wanted else read_ref_bytes(ref, rel)) or b""
            for rel, version in files]


def parse_files(ref: str, kind: str, files, parse, context: str = "", raw_bytes: bool = False) -> list[tuple[str, object]]:
    """[(path, parse(text, path))]. A file is read again only when it changes, on every branch that has it."""
    result, new = {}, []
    for rel, version in files:
        known = _PARSED.get((kind, rel), {})
        result[rel] = known.get((version, context))
        if result[rel] is None:
            new.append((rel, version))
    for (rel, version), raw in zip(new, read_many(ref, new)):
        result[rel] = parse(raw if raw_bytes else raw.decode("utf-8-sig", errors="replace"), rel)
        with _LOCK:
            known = _PARSED.setdefault((kind, rel), {})
            known[version, context] = result[rel]
            while len(known) > PARSED_VERSIONS:  # oldest first: every save of a file leaves one behind
                del known[next(iter(known))]
    return list(result.items())


def encode_png_rgba(w: int, h: int, rgba: bytes | bytearray) -> bytes:
    rows = [b"\x00" + bytes(rgba[y * w * 4 : (y + 1) * w * 4]) for y in range(h)]
    raw = b"".join(rows)

    def chunk(tag: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body))
            + tag
            + body
            + struct.pack(">I", zlib.crc32(tag + body) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def encode_webp_rgba(w: int, h: int, rgba: bytes | bytearray, quality: int = 85) -> bytes | None:
    if not _HAS_PIL:
        return None
    img = _PIL_Image.frombytes("RGBA", (w, h), bytes(rgba))
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=quality, method=4)
    return buf.getvalue()


# Raise when dds_bytes_to_rgba changes its output, so that stored icons are made again.
DECODER_VERSION = 2


def _disk_cache_path(key: tuple, ext: str) -> Path:
    digest = hashlib.blake2b(repr((DECODER_VERSION, key)).encode("utf-8"), digest_size=12).hexdigest()
    return ICON_DISK_CACHE_DIR / f"{digest}.{ext}"


def encode_icon_with_cache(cache_key: tuple, w: int, h: int, rgba: bytes | bytearray, want_webp: bool) -> tuple[str, bytes]:
    fmt = "webp" if (want_webp and _HAS_PIL) else "png"
    ctype = "image/webp" if fmt == "webp" else "image/png"
    mem_key = cache_key + (fmt,)
    with _LOCK:
        cached = _PNG_CACHE.get(mem_key)
    if cached is not None:
        return ctype, cached
    dp = _disk_cache_path(cache_key, fmt)
    if dp.is_file():
        data = dp.read_bytes()
        with _LOCK:
            if len(_PNG_CACHE) > 2500:
                _PNG_CACHE.clear()
            _PNG_CACHE[mem_key] = data
        return ctype, data
    if fmt == "webp":
        data = encode_webp_rgba(w, h, rgba, quality=85) or encode_png_rgba(w, h, rgba)
    else:
        data = encode_png_rgba(w, h, rgba)
    try:
        dp.write_bytes(data)
    except Exception:
        pass
    with _LOCK:
        if len(_PNG_CACHE) > 2500:
            _PNG_CACHE.clear()
        _PNG_CACHE[mem_key] = data
    return ctype, data


def decode_dxt(px: bytes, w: int, h: int, kind: int) -> bytearray | None:
    """Pixels of a DXT1, DXT3 or DXT5 texture (`kind` is that number) as RGBA."""
    step = 8 if kind == 1 else 16
    across, down = (w + 3) // 4, (h + 3) // 4
    if len(px) < across * down * step:
        return None
    stride = across * 16
    out = bytearray(stride * down * 4)  # whole 4x4 blocks, cut to size at the end
    for n in range(across * down):
        at = n * step
        alpha = None
        if kind == 3:
            bits = int.from_bytes(px[at:at + 8], "little")
            alpha = bytes((bits >> (4 * i) & 15) * 17 for i in range(16))
        elif kind == 5:
            a, b = px[at], px[at + 1]
            if a > b:
                ramp = [a, b] + [((7 - i) * a + i * b) // 7 for i in range(1, 7)]
            else:
                ramp = [a, b] + [((5 - i) * a + i * b) // 5 for i in range(1, 5)] + [0, 255]
            bits = int.from_bytes(px[at + 2:at + 8], "little")
            alpha = bytes(ramp[bits >> (3 * i) & 7] for i in range(16))
        c0, c1, picks = struct.unpack_from("<HHI", px, at + step - 8)
        first, last = (((c >> 11) * 255 // 31, (c >> 5 & 63) * 255 // 63, (c & 31) * 255 // 31) for c in (c0, c1))
        if kind == 1 and c0 <= c1:
            mixed = [bytes((x + y) // 2 for x, y in zip(first, last)) + b"\xff", b"\0\0\0\0"]
        else:
            mixed = [bytes((2 * x + y) // 3 for x, y in zip(first, last)) + b"\xff",
                     bytes((x + 2 * y) // 3 for x, y in zip(first, last)) + b"\xff"]
        colors = [bytes(first) + b"\xff", bytes(last) + b"\xff", *mixed]
        for row in range(4):
            o = (n // across * 4 + row) * stride + n % across * 16
            out[o:o + 16] = b"".join(colors[picks >> (8 * row + 2 * i) & 3] for i in range(4))
            if alpha is not None:
                out[o + 3:o + 16:4] = alpha[row * 4:row * 4 + 4]
    if across * 4 != w:
        out = bytearray(b"".join(out[y * stride:y * stride + w * 4] for y in range(h)))
    return out[:w * h * 4]


def dds_bytes_to_rgba(data: bytes) -> tuple[int, int, bytearray] | None:
    if len(data) < 128 or data[:4] != b"DDS ":
        return None
    h, w = struct.unpack_from("<II", data, 12)
    flags, fourcc, bits, *masks = struct.unpack_from("<I4sI4I", data, 80)
    px = data[128:]
    if not w or not h:
        return None
    if fourcc != b"\0\0\0\0" and not flags & 0x40:  # 0x40: plain RGB, whatever the code says
        kind = {b"DXT1": 1, b"DXT3": 3, b"DXT5": 5}.get(fourcc)
        rgba = decode_dxt(px, w, h, kind) if kind else None
        return (w, h, rgba) if rgba is not None else None
    if bits not in (24, 32) or len(px) < w * h * bits // 8:
        return None
    if not any(masks[:3]):
        masks = [0xFF0000, 0xFF00, 0xFF, 0xFF000000 if bits == 32 else 0]
    places = {0xFF << (8 * i): i for i in range(bits // 8)}
    if not all(m in places for m in masks[:3]):
        return None
    size, end = bits // 8, w * h * bits // 8
    rgba = bytearray(w * h * 4)
    for channel in range(3):
        rgba[channel::4] = px[places[masks[channel]]:end:size]
    # Textures without an alpha channel leave the fourth byte at 0; the game shows them solid.
    alpha = px[places[masks[3]]:end:size] if masks[3] in places else b""
    rgba[3::4] = alpha if alpha and (flags & 1 or any(alpha)) else b"\xff" * (w * h)
    return w, h, rgba


def tga_bytes_to_rgba(data: bytes) -> tuple[int, int, bytearray] | None:
    """Flags are 24 or 32 bit TGA files, plain (2) or run-length encoded (10)."""
    if len(data) < 18 or data[2] not in (2, 10) or data[16] not in (24, 32):
        return None
    w, h = struct.unpack_from("<HH", data, 12)
    size, pos = data[16] // 8, 18 + data[0]
    need = w * h * size
    if not 0 < w * h <= 4096 * 4096:
        return None
    if data[2] == 2:
        px = data[pos : pos + need]
    else:
        px = bytearray()
        while len(px) < need and pos < len(data):
            count = (data[pos] & 127) + 1
            if data[pos] & 128:
                px += data[pos + 1 : pos + 1 + size] * count
                pos += 1 + size
            else:
                px += data[pos + 1 : pos + 1 + count * size]
                pos += 1 + count * size
    if len(px) < need:
        return None
    rgba = bytearray(b"\xff") * (w * h * 4)
    top_down = bool(data[17] & 32)
    for y in range(h):
        row = px[(y if top_down else h - 1 - y) * w * size :][: w * size]
        at = y * w * 4
        rgba[at : at + w * 4 : 4] = row[2::size]
        rgba[at + 1 : at + w * 4 : 4] = row[1::size]
        rgba[at + 2 : at + w * 4 : 4] = row[0::size]
        if size == 4:
            rgba[at + 3 : at + w * 4 : 4] = row[3::size]
    if size == 4 and not any(rgba[3::4]):  # no alpha was drawn: the picture is meant to be opaque
        rgba[3::4] = b"\xff" * (w * h)
    return w, h, rgba


def sample_bilinear(buf: bytearray, w: int, h: int, fx: float, fy: float) -> list[int]:
    fx = max(0.0, min(w - 1.0001, fx))
    fy = max(0.0, min(h - 1.0001, fy))
    x0, y0 = int(fx), int(fy)
    x1, y1 = min(w - 1, x0 + 1), min(h - 1, y0 + 1)
    tx, ty = fx - x0, fy - y0
    o00, o10 = (y0 * w + x0) * 4, (y0 * w + x1) * 4
    o01, o11 = (y1 * w + x0) * 4, (y1 * w + x1) * 4
    return [
        int(round(
            (buf[o00 + c] * (1 - tx) + buf[o10 + c] * tx) * (1 - ty)
            + (buf[o01 + c] * (1 - tx) + buf[o11 + c] * tx) * ty
        ))
        for c in range(4)
    ]


def build_pwa_icon_192() -> bytes:
    global _APP_ICON_192
    if _APP_ICON_192 is not None:
        return _APP_ICON_192
    w, h = 192, 192
    rgba = bytearray(w * h * 4)
    cx, cy = 95.5, 95.5
    for y in range(h):
        for x in range(w):
            o = (y * w + x) * 4
            dx, dy = (x - cx) / 88.0, (y - cy) / 88.0
            r = math.hypot(dx, dy)
            if r <= 1.0:
                # Gold ring around a two-tone badge
                if r >= 0.86:
                    rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3] = 212, 168, 72, 255
                elif r >= 0.80:
                    rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3] = 75, 52, 18, 255
                else:
                    # Diagonal split: claret and blue
                    if (dx + dy) < 0:
                        rgba[o], rgba[o + 1], rgba[o + 2] = 122, 18, 40
                    else:
                        rgba[o], rgba[o + 1], rgba[o + 2] = 36, 128, 196
                    # Subtle radial sheen
                    glow = max(0.0, 1.0 - r * 0.55)
                    rgba[o] = min(255, int(rgba[o] * (0.75 + 0.35 * glow)))
                    rgba[o + 1] = min(255, int(rgba[o + 1] * (0.75 + 0.35 * glow)))
                    rgba[o + 2] = min(255, int(rgba[o + 2] * (0.75 + 0.35 * glow)))
                    rgba[o + 3] = 255
                    # Stylized gold crown silhouette in center
                    in_crown_base = (-0.42 <= dx <= 0.42 and 0.14 <= dy <= 0.30)
                    in_spikes = (
                        0.15 >= dy >= -0.35 + abs(dx) * 0.65
                        and (abs(dx) <= 0.10 or abs(abs(dx) - 0.30) <= 0.09)
                    )
                    if in_crown_base or in_spikes:
                        rgba[o], rgba[o + 1], rgba[o + 2] = 244, 198, 92
    _APP_ICON_192 = encode_png_rgba(w, h, rgba)
    return _APP_ICON_192


def strip_comments(text: str) -> str:
    cleaned = []
    for line in text.splitlines():
        if "#" not in line:
            cleaned.append(line)
            continue
        if '"' not in line:
            cleaned.append(line.split("#", 1)[0])
            continue
        out = []
        in_str = False
        esc = False
        for ch in line:
            if esc:
                out.append(ch)
                esc = False
                continue
            if ch == "\\" and in_str:
                out.append(ch)
                esc = True
                continue
            if ch == '"':
                in_str = not in_str
                out.append(ch)
                continue
            if ch == "#" and not in_str:
                break
            out.append(ch)
        cleaned.append("".join(out))
    return "\n".join(cleaned)


_LOC_RE = re.compile(r'^[ \t]+([A-Za-z0-9_.-]+):\d*[ \t]+"(.*)"[ \t\r]*(?:#.*)?$', re.M)


def parse_loc(text: str, _rel: str = "") -> dict[str, str]:
    return {k: v.replace("\\n", "\n").replace('\\"', '"') if "\\" in v else v for k, v in _LOC_RE.findall(text)}


def asset_path(path: str) -> str:
    """gfx/a/b.dds, however the script writes it: gfx//a//b.dds and gfx\\\\a\\\\b.dds are common."""
    return re.sub(r"[\\/]+", "/", path).lstrip("/")


_TEXTURE_RE = re.compile(r'\btexturefile\d?\s*=\s*(?:"([^"\n]+)"|([^\s"}]+))', re.I)


def parse_textures(text: str, _rel: str = "") -> list[str]:
    return [asset_path(a or b) for a, b in _TEXTURE_RE.findall(strip_comments(text))]


def parse_gfx_sprites(text: str, _rel: str = "") -> dict[str, str]:
    sprites: dict[str, str] = {}
    text = strip_comments(text)
    pat = re.compile(r"\b[Ss]priteType\s*=\s*\{")
    pos = 0
    while m := pat.search(text, pos):
        pos = find_block_end(text, m.end())
        blk = text[m.end() : pos - 1]
        nm = re.search(r'name\s*=\s*"([^"]+)"', blk)
        tf = re.search(r'texturefile\s*=\s*"([^"]+)"', blk, re.I)
        if nm and tf:
            sname = nm.group(1)
            tpath = asset_path(tf.group(1))
            if not sname.endswith("_shine"):
                sprites[sname] = tpath
    return sprites


def parse_focus_tree_text(text: str, loc: dict, sprite_map: dict) -> tuple[list[dict], str]:
    """(focuses, head) of a text that holds one tree: `head` is the focus_tree block without its focuses."""
    trees, loose = read_focus_file(text, loc, sprite_map)
    return lay_out([f for _head, focuses in trees for f in focuses] + loose), trees[0][0] if trees else ""


def read_focus_file(text: str, loc: dict, sprite_map: dict) -> tuple[list[tuple[str, list[dict]]], list[dict]]:
    """([(head, focuses) of each tree], the focuses outside of them: shared and joint ones). Places are not worked out yet: see lay_out."""
    kinds = ("focus", "shared_focus", "joint_focus")
    trees, loose = [], []
    for key, _op, body, is_block in iter_entries(with_constants(strip_comments(text))):
        if is_block and key == "focus_tree":
            head, found = [], []
            for k2, op2, v2, b2 in iter_entries(body):
                if b2 and k2 in kinds:
                    found.append((k2, v2))
                else:
                    head.append(raw_entry(k2, op2, v2, b2))
            trees.append(("\n".join(head), read_focuses(found, loc, sprite_map)))
        elif is_block and key in kinds:
            loose.append((key, body))
    return trees, read_focuses(loose, loc, sprite_map)


def read_focuses(found: list[tuple[str, str]], loc: dict, sprite_map: dict) -> list[dict]:
    """Everything a focus contains is kept: known fields under their own name, the rest verbatim in `extra`, so
    that a tree can be exported again without losing effects."""
    items = []
    for kind, blk in found:
        scalar: dict[str, str] = {}
        blocks: dict[str, list[str]] = {}
        extra = []
        for key, op, val, is_block in iter_entries(blk):
            if is_block and key in _FOCUS_BLOCK_KEYS:
                blocks.setdefault(key, []).append(val)
            elif not is_block and key in _FOCUS_SCALAR_KEYS and key not in scalar:
                scalar[key] = val.strip('"')
            else:
                extra.append(raw_entry(key, op, val, is_block))
                if key == "allow_branch" and is_block:
                    blocks[key] = [val]
        fid = scalar.get("id")
        if not fid:
            continue
        icon = scalar.get("icon") or "GFX_goal_generic_demand_territory"

        prereqs = []
        for body in blocks.get("prerequisite", []):
            grp = re.findall(r"focus\s*=\s*([A-Za-z0-9_.]+)", body)
            if grp:
                prereqs.append(grp)
        mutually = []
        for body in blocks.get("mutually_exclusive", []):
            mutually.extend(re.findall(r"focus\s*=\s*([A-Za-z0-9_.]+)", body))

        def joined(name: str) -> str:
            return "\n".join(t for t in (tidy_block(v) for v in blocks.get(name, [])) if t)

        ai_raw = joined("ai_will_do")
        ai_num = next((script_number(v, 1) for k, _o, v, b2 in iter_entries(ai_raw)
                       if not b2 and k in ("base", "factor")), None)
        allow_branch = blocks.get("allow_branch")
        highlights = []
        pp_vals = [int(v) for v in re.findall(r"add_political_power\s*=\s*(-?\d+)", blk)]
        if pp_vals:
            highlights.append(f"Politik Güç: {sum(pp_vals):+d}")
        for v in re.findall(r"add_stability\s*=\s*(-?[0-9.]+)", blk):
            highlights.append(f"İstikrar: {float(v)*100:+.0f}%")
        for v in re.findall(r"add_war_support\s*=\s*(-?[0-9.]+)", blk):
            highlights.append(f"Savaş Desteği: {float(v)*100:+.0f}%")
        for v in re.findall(r"add_research_slot\s*=\s*(\d+)", blk):
            highlights.append(f"Araştırma Slotu: +{v}")
        for iid in re.findall(r"add_ideas\s*=\s*([A-Za-z0-9_]+)", blk):
            highlights.append(f"Milli Ruh: {loc.get(iid, iid)}")
        for sw in re.findall(r"swap_ideas\s*=\s*\{([^}]*)\}", blk, re.S):
            aid_m = re.search(r"add_idea\s*=\s*([A-Za-z0-9_]+)", sw)
            if aid_m:
                aid = aid_m.group(1)
                highlights.append(f"Milli Ruh Değişimi: {loc.get(aid, aid)}")
        for rid in re.findall(r"remove_ideas\s*=\s*([A-Za-z0-9_]+)", blk):
            highlights.append(f"Milli Ruh Kaldır: {loc.get(rid, rid)}")
        for v in re.findall(r"army_experience\s*=\s*(-?\d+)", blk):
            highlights.append(f"Kara Tecrübesi: {int(v):+d}")
        for v in re.findall(r"navy_experience\s*=\s*(-?\d+)", blk):
            highlights.append(f"Deniz Tecrübesi: {int(v):+d}")
        for v in re.findall(r"air_experience\s*=\s*(-?\d+)", blk):
            highlights.append(f"Hava Tecrübesi: {int(v):+d}")
        for v in re.findall(r"add_manpower\s*=\s*(-?\d+)", blk):
            highlights.append(f"İnsan Gücü: {int(v):+d}")
        for btype, lvl in re.findall(r"add_offsite_building\s*=\s*\{[^}]*type\s*=\s*([a-z_]+)[^}]*level\s*=\s*(\d+)", blk, re.S):
            highlights.append(f"Dış Fabrika: +{lvl} {btype}")
        for eid in re.findall(r"id\s*=\s*([A-Za-z0-9_]+\.\d+)", blk):
            et = loc.get(eid + ".t", "")
            highlights.append(f"Event ({eid})" + (f": {et}" if et else ""))
        for tg in re.findall(r"create_wargoal\s*=\s*\{[^}]*target\s*=\s*([A-Z]{3})", blk, re.S):
            highlights.append(f"Savaş Sebebi: {tg}")
        for tg in re.findall(r"annex_country\s*=\s*\{[^}]*target\s*=\s*([A-Z]{3})", blk, re.S):
            highlights.append(f"İlhak: {tg}")
        for fn in re.findall(r'create_faction\s*=\s*"?([^"\n}]+)"?', blk):
            if fn.strip():
                highlights.append(f"İttifak Kur: {fn.strip()}")
        for party in re.findall(r"set_politics\s*=\s*\{[^}]*ruling_party\s*=\s*([a-z_]+)", blk, re.S):
            highlights.append(f"Yönetim: {party}")

        highlights = list(dict.fromkeys(highlights))[:10]

        obj = {
            "id": fid,
            "icon": icon,
            "hasCustomIcon": icon in sprite_map,
            "rawX": int(script_number(scalar.get("x", "0"), 0)),
            "rawY": int(script_number(scalar.get("y", "0"), 0)),
            "rel": scalar.get("relative_position_id"),
            "cost": script_number(scalar.get("cost", ""), 10),
            "prereqs": prereqs,
            "mutually": mutually,
            "hidden": bool(allow_branch),
            "hiddenCond": re.sub(r"\s+", " ", allow_branch[0]).strip() if allow_branch else "",
            "title": loc.get(fid, fid),
            "desc": loc.get(f"{fid}_desc", ""),
            "highlights": highlights,
            "available": joined("available"),
            "bypass": joined("bypass"),
            "reward": joined("completion_reward"),
        }
        filters = " ".join(blocks.get("search_filters", [])).split()
        # Left out when empty: this response goes to tablets over slow links.
        if filters:
            obj["searchFilters"] = filters
        if ai_raw:
            obj["ai"] = ai_raw
        if ai_num is not None:
            obj["aiWillDo"] = ai_num
        if extra:
            obj["extra"] = extra
        if kind != "focus":
            obj["kind"] = kind
        items.append(obj)
    return items


def lay_out(raw: list[dict]) -> list[dict]:
    """The same focuses with their places on the tree: some are given relative to another focus."""
    return placed(raw)[0]


def placed(raw: list[dict]) -> tuple[list[dict], list[int]]:
    """The focuses as lay_out gives them, and how far the tree was moved only because of shared focuses of other files."""
    items = [dict(f) for f in raw]
    by_id = {f["id"]: f for f in items}
    resolved = {}

    def resolve_xy(fid: str, seen: set | None = None) -> tuple[int, int]:
        if fid in resolved:
            return resolved[fid]
        if seen is None:
            seen = set()
        if fid in seen or fid not in by_id:
            return (0, 0)
        seen.add(fid)
        it = by_id[fid]
        if it["rel"] and it["rel"] in by_id:
            px, py = resolve_xy(it["rel"], seen)
            val = (px + it["rawX"], py + it["rawY"])
        else:
            val = (it["rawX"], it["rawY"])
        resolved[fid] = val
        return val

    for it in items:
        it["x"], it["y"] = resolve_xy(it["id"])
        del it["rawX"]
        del it["rawY"]
        del it["rel"]

    moved = [0, 0]
    for n, axis in enumerate("xy"):
        shift = max(0, -min((it[axis] for it in items), default=0))
        moved[n] = shift - max(0, -min((it[axis] for it in items if "from" not in it), default=0))
        for it in items:
            it[axis] += shift
    return items, moved


_SHARED_RE = re.compile(r"^\s*(?:shared|joint)_focus\s*=\s*\"?([\w.\-]+)\"?\s*$", re.M)


def with_shared(head: str, focuses: list[dict], shared: dict[str, tuple[str, dict]], file: str) -> list[dict]:
    """A tree with the shared focuses that its head names, and all that follow from those. `from`: the file they are in, if it is another."""
    have = {f["id"] for f in focuses}
    todo, found = _SHARED_RE.findall(head), []
    if not todo:
        return focuses
    followers: dict[str, list[str]] = {}
    for fid, (_home, f) in shared.items():
        for parent in {p for group in f["prereqs"] for p in group}:
            followers.setdefault(parent, []).append(fid)
    while todo:
        fid = todo.pop(0)
        if fid in shared and fid not in have:
            have.add(fid)
            home, f = shared[fid]
            found.append(f if home == file else {**f, "from": home})
            todo += followers.get(fid, [])
    return focuses + found


def tree_weight(head: str, tag: str) -> float:
    """How much a tree is meant for a country at the start of a game: its `country` block. What only the game can know counts as not so."""
    def holds(entries: str, either: bool = False) -> bool:
        said = []
        for k, _op, v, is_block in iter_entries(entries):
            if k in ("tag", "original_tag"):
                said.append(v == tag)
            elif is_block and k.upper() in ("OR", "AND"):
                said.append(holds(v, k.upper() == "OR"))
            elif is_block and k.upper() == "NOT":
                said.append(not holds(v, True))
            elif k not in ("factor", "add", "base"):
                said.append(False)
        return (any if either else all)(said) if said else True

    for key, _op, body, is_block in iter_entries(head):
        if key != "country" or not is_block:
            continue
        weight, seen = 1.0, False
        for k, _op2, v, sub in iter_entries(body):
            if k in ("factor", "base") and not sub:
                weight, seen = script_number(v, 1), True
            elif k == "modifier" and sub and holds(v):
                for k2, _op3, v2, _sub2 in iter_entries(v):
                    weight = weight + script_number(v2, 0) if k2 == "add" else weight * script_number(v2, 1) if k2 == "factor" else weight
        return weight if seen or weight != 1.0 else 0.0
    return 0.0


SOUND_TYPES = {".ogg": "audio/ogg", ".wav": "audio/wav", ".mp3": "audio/mpeg"}

# Everything the bundle and the play data are read from.
SOURCE_FOLDERS = ["common/national_focus", "events", "interface", "localisation/english", "gfx/leaders", "gfx/flags",
                  "gfx/interface/goals", "history/countries", "history/states", "common/ideas", "common/characters",
                  "common/scripted_effects", "common/scripted_triggers", "common/country_leader", "common/decisions",
                  "common/opinion_modifiers", "common/dynamic_modifiers", "common/ideologies", "common/country_tags",
                  "common/bookmarks", "common/on_actions", "common/idea_tags", "common/buildings", "common/state_category", "common/occupation_laws", "common/technologies",
                  "common/resources", "common/modifiers", "common/bop", "common/scripted_guis",
                  "common/scripted_localisation", "common/units", "common/defines", "history/units", "common/countries", "map",
                  "common/military_industrial_organization", "common/special_projects", "common/intelligence_agency_upgrades", "common/factions",
                  "common/operations", "common/operation_phases", "common/operation_tokens",
                  "common/equipment_groups", "common/game_rules", "common/scorers", "common/mtth", "common/autonomous_states", "common/continuous_focus", "common/collections", "common/script_constants",
                  "common/unit_leader", "common/ai_strategy", "common/technology_sharing", "common/peace_conference", "common/scripted_diplomatic_actions",
                  "music", "sound",
                  "descriptor.mod"]  # which stays the last one


def _cached_bundle(ref: str, commit_key: str) -> dict | None:
    with _LOCK:
        cached = _TREE_CACHE.get((ref, commit_key))
    if not cached or ref != "WORKTREE" or time.monotonic() - cached["_checkedAt"] < _BUNDLE_CHECK_SECONDS:
        return cached
    if worktree_signature(cached["textures"]) != cached["_signature"]:
        return None
    cached["_checkedAt"] = time.monotonic()
    return cached


def descriptor_time() -> int:
    descriptor = MOD_ROOT / SOURCE_FOLDERS[-1]
    return descriptor.stat().st_mtime_ns if descriptor.is_file() else 0


def worktree_signature(textures: list[str], files: dict | None = None, descriptor: int | None = None) -> tuple:
    """Changes with the mod on disk. A build passes what it has read, so that a file saved meanwhile counts as new."""
    if files is None:
        files = file_versions("WORKTREE", SOURCE_FOLDERS[:-1])
    return (hash(frozenset(files.items())), worktree_asset_signature(textures, files),
            descriptor_time() if descriptor is None else descriptor)


def build_ref_bundle(ref: str, commit_key: str, look: bool = False) -> dict:
    """What the mod holds. look: see now whether a file has changed, also when that was asked a moment ago."""
    if look:
        with _LOCK:
            if known := _TREE_CACHE.get((ref, commit_key)):
                known["_checkedAt"] = -_BUNDLE_CHECK_SECONDS
    cached = _cached_bundle(ref, commit_key)
    if cached:
        return cached
    with _LOCK:
        build_lock = _BUILD_LOCKS.setdefault(ref, threading.Lock())
    with build_lock:  # one build per ref; requests that waited reuse its result
        return _cached_bundle(ref, commit_key) or _build_ref_bundle(ref, commit_key)


def worktree_asset_signature(textures: list[str], files: dict) -> str:
    """Changes whenever a picture on disk changes, so browsers can cache it by this value."""
    h = hashlib.blake2b(repr(sorted((rel, v) for rel, v in files.items() if rel.startswith("gfx/"))).encode(), digest_size=8)
    for rel in textures:
        if rel in files:
            continue
        try:
            st = (MOD_ROOT / rel).stat()
        except OSError:
            continue
        h.update(f"{rel}|{st.st_mtime_ns}|{st.st_size}\n".encode("utf-8"))
    return h.hexdigest()


def asset_version(bundle: dict) -> str:
    list_draft_icons()
    return f"{bundle['assetSig']}.{DECODER_VERSION}-{_DRAFT_ICONS_SIG}"


_TAG_IN_HEAD_RE = re.compile(r"\b(?:original_)?tag\s*=\s*(" + TAG_PATTERN + r")\b")


def tree_tag(stem: str, head: str) -> str:
    """The country of a focus file: from a name such as GER_focus, or else from the tree itself."""
    prefix = stem.split("_")[0]
    if re.fullmatch(TAG_PATTERN, prefix):
        return prefix
    m = re.search(r"\b(?:original_)?tag\s*=\s*(" + TAG_PATTERN + r")\b", head)
    return m.group(1) if m else stem[:3].upper()


def tree_id(head: str) -> str:
    return next((v.strip('"') for k, _op, v, is_block in iter_entries(head) if k == "id" and not is_block), "")


def arrange_trees(files) -> dict[str, dict]:
    """The trees of all files: key -> tree. A country finds its own under its tag; its other trees go under their id or file name."""
    files = [(fp, trees, loose) for fp, (trees, loose) in files]
    home = {f["id"]: (fp, f) for fp, _trees, loose in files for f in loose if f.get("kind")}
    found = []  # (tag, file, head, focuses, weight, shift)
    used: set[str] = set()
    for fp, trees, loose in files:
        stem = Path(fp).stem
        # Shared focuses in the file of a tree are shown with it, also where the tree forgets to name them.
        named = [(head, with_shared(head, own, home, fp)) for head, own in trees]
        if len(named) == 1:
            have = {f["id"] for f in named[0][1]}
            named = [(named[0][0], named[0][1] + [f for f in loose if f["id"] not in have])]
        used |= {f["id"] for _head, own in named for f in own if f.get("kind")}
        for head, own in named:
            tag = tree_tag(stem if len(named) == 1 else "", head) if len(named) == 1 or _TAG_IN_HEAD_RE.search(head) else tree_tag(stem, head)
            if own:
                focuses, shift = placed(own)
                found.append((tag, fp, head, focuses, tree_weight(head, tag), shift))
    for fp, trees, loose in files:  # a file of shared focuses that no tree takes in is shown by itself
        if len(trees) != 1 and (left := [f for f in loose if f["id"] not in used]):
            found.append((tree_tag(Path(fp).stem, ""), fp, "", lay_out(left), -1.0, [0, 0]))
    best = {}
    for entry in found:
        if entry[0] not in best or entry[4] > best[entry[0]][4]:
            best[entry[0]] = entry
    # One tree can serve many countries: `country = { modifier = { add = 10 OR = { tag = A tag = B } } }`. The game takes
    # the one that is meant most for a country, also where that has one of its own.
    shared: dict[str, tuple] = {}  # country -> (weight, entry)
    for entry in found:
        for other in dict.fromkeys(_TAG_IN_HEAD_RE.findall(entry[2])):
            weight = tree_weight(entry[2], other) if other != entry[0] else 0
            if weight > max(0, best[other][4] if other in best else 0, shared[other][0] if other in shared else 0):
                shared[other] = weight, entry
    result: dict[str, dict] = {}
    for entry in found:
        tag, fp, head, focuses, _weight, shift = entry
        stem, first = Path(fp).stem, best[tag] is entry and tag not in shared
        key = tag if first else next(k for k in (stem, tree_id(head), *(f"{stem}_{n}" for n in range(2, 999))) if k and k not in result and k not in best)
        result[key] = {"tag": tag, "file": fp, "label": country_label(tag) if first else key, "head": head, "focuses": focuses, **({"shift": shift} if any(shift) else {})}
    for other, (_weight, entry) in shared.items():
        like = next(k for k, t in result.items() if t["focuses"] is entry[3])
        result[other] = {**result[like], "tag": other, "label": country_label(other), "like": like}
    return result


def _build_ref_bundle(ref: str, commit_key: str) -> dict:
    started = time.monotonic()
    descriptor = descriptor_time()
    files = file_versions(ref, SOURCE_FOLDERS)
    inside = lambda folder, ext: sorted((rel, v) for rel, v in files.items() if rel.startswith(folder + "/") and rel.endswith(ext))
    loc_files = inside("localisation/english", ".yml")
    gfx_files = [f for f in inside("interface", ".gfx") if not f[0].endswith("_shine.gfx")]
    loc, sprite_map = {}, {}
    for _rel, entries in parse_files(ref, "loc", loc_files, parse_loc):
        loc.update(entries)
    for _rel, entries in parse_files(ref, "gfx", gfx_files, parse_gfx_sprites):
        sprite_map.update(entries)

    leaders = {}
    for lp in sorted(files):
        if lp.startswith("gfx/leaders/") and lp.lower().endswith(".dds"):
            parts = lp.split("/")
            # gfx/leaders/<TAG>/x.dds; the game also has folders such as gfx/leaders/Europe
            if len(parts) >= 4 and re.fullmatch(TAG_PATTERN, parts[2]):
                leaders[parts[2]] = lp

    # Titles come from the localisation, so the trees are read again when that changes.
    context = hashlib.blake2b(repr((loc_files, gfx_files)).encode(), digest_size=8).hexdigest()
    trees = arrange_trees(parse_files(ref, "tree", inside("common/national_focus", ".txt"), lambda text, _rel: read_focus_file(text, loc, sprite_map), context))

    if ref == "WORKTREE":
        goal_icons = sorted(
            k for k, v in sprite_map.items()
            if "gfx/interface/goals/" in v.lower()
            and (MOD_ROOT / v.replace("\\", "/").lstrip("/")).is_file()
        )
    else:
        existing_goal_files = {rel.lower() for rel in files}
        goal_icons = sorted(
            k for k, v in sprite_map.items()
            if "gfx/interface/goals/" in v.lower()
            and v.replace("\\", "/").lstrip("/").lower() in existing_goal_files
        )

    bundle = {
        "ref": ref,
        "commit": commit_key,
        "trees": trees,
        "spriteMap": sprite_map,
        "goalIcons": goal_icons,
        "leaders": leaders,
        "loc": loc,
        "files": files,
        "context": context,
        "assetSig": commit_key,
        "_builtAt": started,
        "_checkedAt": started,
    }
    if ref == "WORKTREE":
        # Also those that are no plain sprites: backgrounds of windows and bars.
        bundle["textures"] = sorted({t for _rel, found in parse_files(ref, "textures", gfx_files, parse_textures) for t in found})
        bundle["_signature"] = worktree_signature(bundle["textures"], files, descriptor)
        bundle["assetSig"] = bundle["_signature"][1]
    with _LOCK:
        _TREE_CACHE[(ref, commit_key)] = bundle
    return bundle


# ------------------------------------------------------------------------- play
# What the play tab needs to run a tree without the game: the start of the country, its spirits,
# decisions, characters and states. Files of the mod come first and the installed game fills the gaps,
# in the way the game itself combines them (same path: the mod wins; replace_path: the folder is the mod's).

def find_game(wanted: object) -> Path | None:
    """The folder of the installed game. `gamePath: false` in the config turns the search off."""
    if wanted is False:
        return None
    if wanted:
        folder = Path(str(wanted))
        return folder.resolve() if (folder / "common").is_dir() else None
    home = Path.home()
    steam = [home / ".steam/steam", home / ".local/share/Steam",
             home / ".var/app/com.valvesoftware.Steam/.local/share/Steam",
             home / "Library/Application Support/Steam"]
    if sys.platform == "win32":
        import winreg
        steam = [Path("C:/Program Files (x86)/Steam")]
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as key:
                steam.insert(0, Path(winreg.QueryValueEx(key, "SteamPath")[0]))
        except OSError:
            pass
    for root in steam:
        libraries = [root]
        try:
            listed = (root / "steamapps/libraryfolders.vdf").read_text(encoding="utf-8", errors="replace")
            libraries += [Path(p.replace("\\\\", "\\")) for p in re.findall(r'"path"\s+"([^"]+)"', listed)]
        except OSError:
            pass
        for lib in libraries:
            folder = lib / "steamapps/common/Hearts of Iron IV"
            if (folder / "common").is_dir():
                return folder.resolve()
    return None


_GAME_CACHE: dict = {}  # (game folder, what) -> parsed content; the game's files do not change while we run
_GAME_LOCK = threading.RLock()


def from_game(what: str, build):
    with _GAME_LOCK:
        key = (GAME_ROOT, what)
        if key not in _GAME_CACHE:
            _GAME_CACHE[key] = build()
        return _GAME_CACHE[key]


def read_game_path(rel: str) -> Path | None:
    if GAME_ROOT is None:
        return None
    target = (GAME_ROOT / rel).resolve()
    return target if GAME_ROOT in target.parents and target.is_file() else None


def read_game_bytes(rel: str) -> bytes | None:
    target = read_game_path(rel)
    return target.read_bytes() if target else None


def game_files(folder: str) -> list[str]:
    if GAME_ROOT is None or not (GAME_ROOT / folder).is_dir():
        return []
    return from_game(f"files {folder}", lambda: sorted(
        p.relative_to(GAME_ROOT).as_posix() for p in (GAME_ROOT / folder).rglob("*") if p.is_file()))


def read_game_tables(folder: str, ext: str, parse) -> dict[str, str]:
    def build() -> dict[str, str]:
        table: dict[str, str] = {}
        for rel in game_files(folder):
            if rel.endswith(ext) and not rel.endswith("_shine.gfx"):
                table.update(parse(read_game_bytes(rel).decode("utf-8-sig", errors="replace")))
        return table
    return from_game(folder, build) if GAME_ROOT else {}


_DOC_NAME_RE = re.compile(r"^#{1,4}[ \t]+`?([a-z][a-z0-9_]+)`?[ \t\r]*$|<h\d[^>]*>\s*([a-z][a-z0-9_]+)\s*</h\d>", re.MULTILINE)


def game_words() -> dict[str, list[str]]:
    """The names of all effects and triggers, as the documentation folder of an installed game lists them."""
    def build() -> dict[str, list[str]]:
        found: dict[str, set[str]] = {"effect": set(), "trigger": set()}
        for rel in game_files("documentation"):
            name = rel.rsplit("/", 1)[1].lower()
            kind = "effect" if name.startswith("effect") else "trigger" if name.startswith("trigger") else ""
            if kind and name.endswith((".md", ".html")):
                text = read_game_bytes(rel).decode("utf-8", errors="replace")
                found[kind].update(a or b for a, b in _DOC_NAME_RE.findall(text))
        return {kind: sorted(names) for kind, names in found.items() if len(names) > 50}  # fewer: written in another way
    return from_game("words", build) if GAME_ROOT and not READY_MADE else {}


def game_sprites() -> dict[str, str]:
    return read_game_tables("interface", ".gfx", parse_gfx_sprites)


def game_localisation(lang: str = "en") -> dict[str, str]:
    """The texts of the game are read in English like those of the mod; the ready-made world has both languages."""
    return read_game_tables("localisation/turkish" if READY_MADE and lang == "tr" else "localisation/english", ".yml", parse_loc)


def game_goal_icons() -> list[str]:
    return sorted(k for k, v in game_sprites().items() if v.lower().startswith("gfx/interface/goals/"))


def replaced_folders(ref: str) -> set[str]:
    raw = read_ref_bytes(ref, "descriptor.mod") or b""
    text = raw.decode("utf-8-sig", errors="replace")
    return {p.strip("/").lower() for p in re.findall(r'^\s*replace_path\s*=\s*"([^"]+)"', text, re.M)}


def read_events(ref: str, bundle: dict) -> list[dict]:
    uploaded = list_event_pics()
    files = sorted((rel, v) for rel, v in bundle["files"].items() if rel.startswith("events/") and rel.endswith(".txt"))
    parsed = parse_files(ref, "events", files, lambda text, rel: parse_events_text(text, bundle["loc"], rel), bundle["context"])
    return [{**ev, "hasPic": bool(ev["picture"]) and (ev["picture"] in uploaded or ev["picture"] in bundle["spriteMap"])}
            for _rel, events in parsed for ev in events]


def squeeze(body: str) -> str:
    """One space for every gap outside quotes: the scripts are only read by the page's parser."""
    return re.sub(r'("(?:\\.|[^"\\\n])*")|\s+', lambda m: m[1] or " ", body).strip()


_CONSTANT_RE = re.compile(r"^\s*@(\w+)\s*=\s*([-\d.]+)", re.M)


def with_constants(text: str) -> str:
    """A script with the constants of its file in their places: `@small = 0.05`."""
    constants = dict(_CONSTANT_RE.findall(text)) if "@" in text else {}
    return re.sub(r"(?<![\w@])@(\w+)(?!\s*=)", lambda m: constants.get(m[1], m[0]), text) if constants else text


def blocks_in(text: str, wrapper: str = "") -> list[tuple[str, str]]:
    """(name, body) of the top-level blocks of a script, or of the blocks inside each `wrapper = { }`."""
    text = with_constants(strip_comments(text))
    top = [(key, body) for key, _op, body, is_block in iter_entries(text) if is_block]
    if not wrapper:
        return top
    return [(k, b) for key, body in top if key == wrapper for k, _op, b, sub in iter_entries(body) if sub]


def parse_sounds(text: str, rel: str) -> list[tuple[str, str, list[str], float]]:
    """(kind, name, files or names of sounds, volume) of what an .asset file has to be heard. A file lies next to it."""
    found = []
    for kind, body in blocks_in(text):
        if kind not in ("music", "sound", "soundeffect"):
            continue
        entries = list(iter_entries(body))
        fields = {k: v.strip('"') for k, _op, v, sub in entries if not sub}
        if kind == "soundeffect":
            what = [v.strip('"') for k, _op, v, sub in entries if sub and k == "sounds" for k2, _op2, v, sub2 in iter_entries(v) if not sub2 and k2 == "sound"]
        else:
            what = [f"{rel.rsplit('/', 1)[0]}/{fields['file']}"] if fields.get("file") else []
        if fields.get("name") and what:
            found.append((kind, fields["name"], what, script_number(fields.get("volume", "1"), 1.0)))
    return found


def parse_ideas(text: str, _rel: str) -> dict[str, dict]:
    ideas = {}
    for category, body in blocks_in(text, "ideas"):
        entries = list(iter_entries(body))
        kinds = {k for k, _op, v, sub in entries if not sub and v == "yes"}
        kind = {"designer": True} if "designer" in kinds else {}
        ideas.update((key, {"cat": category, "law": "law" in kinds, **kind, "body": squeeze(blk)})
                     for key, _op, blk, is_block in entries if is_block)
    return ideas


def parse_technologies(text: str, _rel: str) -> dict[str, dict]:
    """What the research screen needs of each technology. A doctrine (`doc`: army, navy or air) costs experience instead."""
    constants = dict(re.findall(r"^\s*(@\w+)\s*=\s*([-\d.]+)", text, re.M))
    techs = {}
    for name, body in blocks_in(text, "technologies"):
        tech: dict = {"cost": 1, "year": 0, "folder": "", "cats": [], "to": [], "needs": [], "xor": [], "gives": [], "mods": ""}
        numbers, doctrine, branch, troops = [], False, "army", {}
        for key, op, value, is_block in iter_entries(body):
            low = key.lower()
            if not is_block:
                value = constants.get(value, value)
                if low == "doctrine":
                    doctrine = value == "yes"
                elif low == "xp_research_type":  # ordinary technologies have it too: there experience only makes them cheaper
                    branch = value.strip('"')
                elif low in ("xp_unlock_cost", "xp_research_cost"):
                    tech["xp"] = script_number(value, 100)
                elif low in ("research_cost", "start_year"):
                    tech["cost" if low == "research_cost" else "year"] = script_number(value, 0)
                elif re.fullmatch(r"-?[\d.]+", value) and low not in ("xp_unlock_cost", "xp_boost_cost", "force_use_small_tech_layout"):
                    numbers.append(f"{key} {op} {value}")
            elif low == "folder":
                tech["folder"] = next((v.strip('"') for k, _o, v, sub in iter_entries(value) if k == "name" and not sub), "")
            elif low == "path":
                tech["to"] += [v for k, _o, v, sub in iter_entries(value) if k == "leads_to_tech" and not sub]
            elif low in ("categories", "xor", "enable_equipments", "sub_technologies"):
                tech[{"categories": "cats", "xor": "xor", "enable_equipments": "gives"}.get(low, "subs")] = value.split()
            elif low == "dependencies":
                tech["needs"] = [k for k, *_rest in iter_entries(value)]
            elif low == "enable_building":
                made = {k: v for k, _o, v, sub in iter_entries(value) if not sub}
                if made.get("building"):
                    tech["gives"].append(made["building"])
                    tech.setdefault("lv", {})[made["building"]] = script_number(made.get("level", "1"), 1)
            elif low in ("allow", "allow_branch", "on_research_complete"):
                tech[low] = squeeze(value)
            elif re.search(r"infantry|army|armou?r|tank|mobile|motor|mech|artill|cavalry", low):
                for key2, _o, number, sub in iter_entries(value):
                    if not sub and key2 in TROOP_VALUES:
                        kind = "armor" if re.search(r"armou?r|tank|mobile|mech", low) else "infantry"
                        name2 = TROOP_VALUES[key2].format(kind)
                        # Several kinds of troops share a name here, and the best of them counts.
                        troops[name2] = max(troops.get(name2, 0), script_number(constants.get(number, number), 0) / (60 if key2 == "max_organisation" else 1), key=abs)
        if doctrine:  # these say what they change for each kind of troops
            numbers += [f"{k} = {v:g}" for k, v in troops.items() if v]
            tech["doc"] = branch
            tech["xp"] = tech.get("xp", 100)
        else:
            tech.pop("xp", None)
        tech["mods"] = " ".join(numbers)
        techs[name] = {k: v for k, v in tech.items() if v or k == "xp"}
    return techs


# What a doctrine changes for a kind of troops -> the modifier of the whole army that comes nearest.
TROOP_VALUES = {"soft_attack": "army_{}_attack_factor", "defense": "army_{}_defence_factor", "breakthrough": "army_{}_attack_factor",
                "max_organisation": "army_org_factor", "default_morale": "army_morale_factor", "supply_consumption": "supply_consumption_factor"}


NAVAL = re.compile(r"ship|submarine|carrier|convoy|naval|harbou?r")


def parse_equipment(text: str, rel: str) -> dict[str, dict]:
    """What one piece costs. `mod`: a module of a design, `arch`: only stands for its models, `sea`: built in dockyards."""
    constants = dict(re.findall(r"^\s*(@\w+)\s*=\s*([-\d.]+)", text, re.M))
    number = lambda v: script_number(constants.get(v, v), 0)
    numbers = lambda body: {k: number(v) for k, _op, v, sub in iter_entries(body) if not sub}
    is_module, found = "/modules/" in rel, {}
    copies = [] if is_module else blocks_in(text, "duplicate_archetypes")
    for name, body in [*blocks_in(text, "equipment_modules" if is_module else "equipments"), *copies]:
        top = {k.lower(): v.strip().strip('"') for k, _op, v, _sub in iter_entries(body)}
        if is_module:
            item = {"mod": 1, "cost": numbers(top.get("add_stats", "")).get("build_cost_ic"),
                    "times": numbers(top.get("multiply_stats", "")).get("build_cost_ic"), "res": numbers(top.get("build_cost_resources", ""))}
        else:
            item = {"arch": int(top.get("is_archetype") == "yes"), "of": top.get("archetype"), "from": top.get("parent"), "year": number(top.get("year", "")),
                    "cost": number(top["build_cost_ic"]) if "build_cost_ic" in top else None,
                    "res": numbers(top["resources"]) if "resources" in top else None,
                    "on": int(top.get("active") == "yes"), "no": int(top.get("is_buildable") == "no"), "if": squeeze(top.get("can_be_produced", "")),
                    "kind": top.get("interface_category") or top.get("type", "").split(" ")[0], "parts": top.get("module_slots") and 1}
            item["ty"] = " ".join(dict.fromkeys(w for w in f"{top.get('type', '')} {top.get('interface_category', '')}".replace("{", " ").replace("}", " ").split() if w))
            item["sea"] = int(bool(NAVAL.search(item["kind"]) and "air" not in item["kind"]))
            item["w"] = {short: number(top[key]) for key, short in FIGHT_VALUES.items() if key in top} if not item["sea"] else None
        # A price of its own may be 0; everything else is left out when it is empty.
        found[name] = {k: v for k, v in item.items() if v or (v is not None and k in ("cost", "res") and not is_module)}
    for name, _body in copies:
        found[name] = {**found[name], "arch": 1, "copy": found[name].pop("of", "")}
    return found


def add_copies(equipment: dict[str, dict]) -> dict[str, dict]:
    """A copied archetype has the models of its original: light_tank_chassis_1 gives light_tank_destroyer_chassis_1."""
    for name, item in [(k, v) for k, v in equipment.items() if v.get("copy")]:
        origin = item.pop("copy")
        item.setdefault("from", origin)
        for model, own in [(k, v) for k, v in equipment.items() if v.get("of") == origin and k.startswith(origin)]:
            equipment.setdefault(name + model[len(origin):], {**own, "of": name, "from": model, "like": model})
    return equipment


# Names of values in the game's files -> the short ones that sim.js reads.
FIGHT_VALUES = {"soft_attack": "sa", "hard_attack": "ha", "defense": "de", "breakthrough": "br", "ap_attack": "ap", "armor_value": "ar", "hardness": "hd", "maximum_speed": "sp"}
UNIT_VALUES = {**FIGHT_VALUES, "max_strength": "hp", "max_organisation": "og", "default_morale": "mo", "combat_width": "wd"}
TERRAINS = {"plains", "forest", "hills", "mountain", "marsh", "jungle", "desert", "urban", "amphibious", "river"}


def parse_units(text: str, _rel: str) -> dict[str, dict]:
    """Men, equipment and days of training of each battalion, and what it is worth in a battle."""
    units = {}
    for name, body in blocks_in(text, "sub_units"):
        top = {k: v for k, _op, v, _sub in iter_entries(body)}
        ground = {k: [script_number(dict((a, b) for a, _o, b, _s in iter_entries(v)).get(key, ""), 0) for key in ("attack", "defence")]
                  for k, _op, v, sub in iter_entries(body) if sub and k in TERRAINS}
        fight = {short: script_number(top[key], 0) for key, short in UNIT_VALUES.items() if key in top}
        if top.get("group", "").strip('"') == "support":
            fight["aid"] = 1
        units[name] = {"mp": script_number(top.get("manpower", ""), 0), "days": script_number(top.get("training_time", ""), 0),
                       "need": {k: script_number(v, 0) for k, _op, v, sub in iter_entries(top.get("need", "")) if not sub}}
        if fight:
            units[name]["w"] = fight
        kinds = [w for key in ("categories", "type", "group") for w in re.findall(r"\w+", top.get(key, ""))]
        if kinds:
            units[name]["cat"] = list(dict.fromkeys(kinds))
        if any(any(pair) for pair in ground.values()):
            units[name]["on"] = {k: pair for k, pair in ground.items() if any(pair)}
    return units


_DIVISION_RE = re.compile(r"\bdivision\s*=\s*\{")
_DIVISION_NAME_RE = re.compile(r'\bdivision_template\s*=\s*"([^"]+)"')
_DIVISION_PLACE_RE = re.compile(r"\blocation\s*=\s*(\d+)")
_SHIP_RE = re.compile(r'\bship\s*=\s*\{[^{}]*?\bdefinition\s*=\s*"?(\w+)"?(?:[^{}]*?\bequipment\s*=\s*\{\s*"?(\w+))?')
_WING_RE = re.compile(r'(\w+)"?\s*=\s*\{[^{}]*?\bamount\s*=\s*(\d+)')


def parse_orders(text: str, _rel: str) -> dict:
    """The armies of a file in history/units: templates, how many divisions use each, and what it runs at once."""
    orders: dict = {"templates": [], "divisions": {}, "run": "", "at": {}}
    blocks = blocks_in(text)
    ships, planes = {}, {}  # "destroyer destroyer_1": how many; the model of a plane: how many
    for kind, model in _SHIP_RE.findall(text):
        ships[f"{kind} {model}".strip()] = ships.get(f"{kind} {model}".strip(), 0) + 1
    for key, body in blocks:
        for model, n in _WING_RE.findall(body) if key == "air_wings" else ():
            planes[model] = planes.get(model, 0) + int(n)
    orders.update({k: n for k, n in (("ships", ships), ("planes", planes)) if n})
    for key, body in blocks:
        if key == "division_template":
            orders["templates"].append(squeeze(body))
        elif key == "units":
            for division in _DIVISION_RE.split(body)[1:]:  # thousands of them: no block is taken apart
                name, place = _DIVISION_NAME_RE.search(division), _DIVISION_PLACE_RE.search(division)
                if name:
                    orders["divisions"][name[1]] = orders["divisions"].get(name[1], 0) + 1
                    here = orders["at"].setdefault(place[1] if place else "", {})
                    here[name[1]] = here.get(name[1], 0) + 1
        elif key == "instant_effect":
            orders["run"] += " " + squeeze(body)
    return orders


def parse_nation(text: str, _rel: str) -> list[list]:
    """How a country stands when the game begins: [["", {...}], ["1939.1.1", {...}]]. The other countries are
    played from this alone; their own spirits, events and trees are not sent."""
    plain = lambda v: v.strip().strip('"')
    found: dict[str, dict] = {}

    def read(body: str, date: str) -> None:
        into, last = found.setdefault(date, {}), True
        for key, _op, value, sub in iter_entries(body):
            if sub and key == "if" or key in ("else", "else_if"):
                limit = next((v for k, _o, v, s in iter_entries(value) if k == "limit" and s), "")
                go = (key == "if" or not last) and (key == "else" or ("has_dlc" in limit and not re.search(r"\bNOT\b", limit, re.I)))
                last = go or (key != "if" and last)
                if go:
                    read(value, date)
                elif key == "if":  # an else inside the block, as older files write it
                    for k, _o, v, s in iter_entries(value):
                        if k == "else" and s:
                            read(v, date)
                            last = True
            elif sub and re.fullmatch(r"\d+\.\d+\.\d+(\.\d+)?", key):
                read(value, key)
            elif key == "capital":
                into["cap"] = script_number(value, 0)
            elif key in ("oob", "set_oob"):
                into["oob"] = plain(value)
            elif key in ("set_naval_oob", "set_air_oob"):
                into["sea" if "naval" in key else "air"] = plain(value)
            elif key == "set_politics" and sub:
                into["gov"] = plain(next((v for k, _o, v, _s in iter_entries(value) if k == "ruling_party"), ""))
            elif key == "set_popularities" and sub:
                into["pop"] = {k: script_number(v, 0) for k, _o, v, s in iter_entries(value) if not s}
            elif key in ("set_stability", "set_war_support"):
                into["st" if key == "set_stability" else "ws"] = script_number(value, 0.5)
            elif key == "add_ideas":
                into.setdefault("ideas", []).extend(value.split())
            elif key == "recruit_character":
                into.setdefault("men", []).append(plain(value))
            elif key == "create_faction":
                into["faction"] = plain(next((v for k, _o, v, _s in iter_entries(value) if k in ("name", "template")), "") if sub else value)
            elif key in ("add_to_faction", "give_guarantee") and not sub:
                into.setdefault("members" if key == "add_to_faction" else "guards", []).append(value)
            elif key in ("puppet", "set_autonomy", "declare_war_on"):
                block = {k: plain(v) for k, _o, v, s in iter_entries(value) if not s} if sub else {"target": value}
                if key == "declare_war_on":
                    into.setdefault("wars", []).append(block.get("target", ""))
                else:
                    into.setdefault("subjects", []).append([block.get("target", ""), block.get("autonomy_state") or block.get("autonomous_state") or "autonomy_puppet"])

    read(text, "")
    return [[date, facts] for date, facts in sorted(found.items(), key=lambda x: [int(n) for n in x[0].split(".") if n]) if facts]


# The moments that the engine knows (sim.js calls them): blocks of on_actions for other moments never run in the play tab.
MOMENTS = set("""startup daily weekly monthly war peace declare_war war_relation_added capitulation capitulation_immediate uncapitulation annex subject_annexed subject_free
    subject_autonomy_level_change puppet release_as_puppet release_as_free government_change ruling_party_change ruling_party_change_immediate new_term_election force_government
    before_peace_conference_start peaceconference_started peaceconference_ended state_control_changed create_faction faction_formed join_faction offer_join_faction leave_faction
    assume_faction_leadership guarantee justifying_wargoal_pulse generate_wargoal wargoal_expire nuke_drop naval_invasion border_war_lost
    civil_war_end civil_war_end_before_annexation government_exiled exile_government_reinstated unit_leader_created unit_leader_level_up army_leader_won_combat army_leader_lost_combat
    fully_decrypted_cipher operation_completed operative_captured operative_created operative_death operative_detected_during_operation operative_on_mission_spotted operative_recruited recall_volunteers send_volunteers""".split())
_DAYS_RE = re.compile(r"on_(?:daily|weekly|monthly)_(" + TAG_PATTERN + ")")


def runs_here(name: str, tag: str, full: bool) -> bool:
    """Whether a block of on_actions can ever run in the game of this country."""
    if own := _DAYS_RE.fullmatch(name):
        return full or own[1] == tag
    return name.startswith("on_") and name[3:] in MOMENTS


# The rules that the play tab reads from common/defines, where the game or the mod has them.
DEFINES = {"FOCUS_POINT_DAYS", "FOCUS_PROGRESS_PP", "BASE_POLITICAL_POWER_INCREASE", "BASE_TECH_COST", "BASE_YEAR_AHEAD_PENALTY_FACTOR", "BASE_RESEARCH_POINTS_SAVED",
           "BASE_FACTORY_SPEED", "BASE_FACTORY_SPEED_MIL", "BASE_FACTORY_SPEED_NAV", "MAX_CIV_FACTORIES_PER_LINE", "MAX_MIL_FACTORIES_PER_LINE",
           "MAX_NAV_FACTORIES_PER_LINE", "BASE_FACTORY_START_EFFICIENCY_FACTOR", "BASE_FACTORY_MAX_EFFICIENCY_FACTOR", "BASE_FACTORY_EFFICIENCY_GAIN",
           "PRODUCTION_RESOURCE_LACK_PENALTY", "INFRA_MAX_CONSTRUCTION_COST_EFFECT", "LAND_COMBAT_ORG_DAMAGE_MODIFIER", "LAND_COMBAT_STR_DAMAGE_MODIFIER",
           "LAND_COMBAT_ORG_DICE_SIZE", "LAND_COMBAT_STR_DICE_SIZE", "BASE_CHANCE_TO_AVOID_HIT", "CHANCE_TO_AVOID_HIT_AT_NO_DEF",
           "MAX_SHARED_SLOTS", "INFRASTRUCTURE_RESOURCE_BONUS",
           "BASE_STABILITY_PARTY_POPULARITY_FACTOR", "BASE_STABILITY_WAR_FACTOR", "DEFAULT_EMPTY_REWARD_WEIGHT",
           "DEFAULT_INITIAL_ATTACH_POLICY_COOLDOWN", "DEFAULT_INITIAL_POLICY_ATTACH_COST", "DEFAULT_INITIAL_TASK_CAPACITY",
           "DESIGN_TEAM_RESEARCH_BONUS", "ITERATION_REWARD_DEFAULT_WEIGHT", "SPECIAL_FORCES_CAP_BASE", "SPECIAL_FORCES_CAP_MIN",
           "WAR_SUPPORT_DEFENSIVE_WAR", "WAR_SUPPORT_OFFNSIVE_WAR", "WAR_SUPPORT_TENSION_IMPACT", "POPULATION_YEARLY_GROWTH_BASE",
           "VOLUNTEERS_DIVISIONS_REQUIRED", "VOLUNTEERS_PER_COUNTRY_ARMY", "VOLUNTEERS_PER_TARGET_PROVINCE", "BASE_SEND_ATTACHE_COST", "BASE_SEND_ATTACHE_CIC_COST",
           "POWERED_FACTORY_SPEED", "MINIMUM_NUMBER_OF_FACTORIES_TAKEN_BY_CONSUMER_GOODS_PERCENT", "MINIMUM_NUMBER_OF_FACTORIES_TAKEN_BY_CONSUMER_GOODS_VALUE",
           "DEFAULT_MAX_NAV_FACTORIES_PER_LINE", "CONVOY_MAX_NAV_FACTORIES_PER_LINE", "CAPITAL_SHIP_MAX_NAV_FACTORIES_PER_LINE", "FLOATING_HARBOR_MAX_NAV_FACTORIES_PER_LINE",
           "WANTED_UNITS_INDUSTRY_FACTOR", "WANTED_UNITS_MAX_WANTED_CAP", "BASE_IMPROVE_RELATION_COST", "BASE_IMPROVE_RELATION_SAME_IDEOLOGY_GROUP_MAINTAIN_COST",
           "BASE_IMPROVE_RELATION_DIFFERENT_IDEOLOGY_GROUP_MAINTAIN_COST"}


def parse_defines(text: str, _rel: str) -> dict[str, float]:
    text = re.sub(r"--\[\[.*?\]\]|--[^\n]*", "", text, flags=re.S)
    return {name: script_number(value, 0) for name, value in re.findall(r"\b([A-Z][A-Z_]+)\s*=\s*(-?[\d.]+)", text) if name in DEFINES}


_SPRITE_TYPE_RE = re.compile(r"\b(spriteType|corneredTileSpriteType|frameAnimatedSpriteType|progressbartype|maskedShieldType|textSpriteType)\s*=\s*\{", re.I)


def parse_gfx_details(text: str, _rel: str = "") -> dict[str, dict]:
    """Pictures as the windows need them: file, frames in a row, stretched borders, bars."""
    found, text, pos = {}, strip_comments(text), 0
    while m := _SPRITE_TYPE_RE.search(text, pos):
        pos = find_block_end(text, m.end())
        block = text[m.end() : pos - 1]
        fields = {k.lower(): v.strip().strip('"') for k, _op, v, _sub in iter_entries(block)}
        pair = lambda key: [script_number(v, 0) for _k, _op, v, sub in iter_entries(fields.get(key, "")) if not sub]
        kind = m.group(1).lower()
        sprite = {"file": asset_path(fields.get("texturefile") or fields.get("texturefile1") or "")}
        if fields.get("noofframes", "1") != "1":
            sprite["frames"] = script_number(fields["noofframes"], 1)
        if kind.startswith("cornered") and pair("bordersize"):
            sprite["border"] = pair("bordersize")
        if kind == "progressbartype":
            sprite["bar"] = [[script_number(x, 0) for x in re.findall(r"[\d.]+", fields.get(k, ""))] for k in ("color", "colortwo")]
            sprite["under"] = asset_path(fields.get("texturefile2", ""))
            sprite["up"] = fields.get("horizontal") == "no"
        if pair("size"):
            sprite["size"] = pair("size")
        if fields.get("name"):
            found[fields["name"]] = sprite
    return found


def parse_gui(text: str, _rel: str = "") -> dict[str, str]:
    """The windows of an interface file by name."""
    windows = {}
    for key, body in blocks_in(text):
        if key.lower() == "guitypes":
            for _kind, _op, window, sub in iter_entries(body):
                name = next((v.strip('"') for k, _o, v, inner in iter_entries(window) if k.lower() == "name" and not inner), "") if sub else ""
                if name:
                    windows[name] = squeeze(window)
    return windows


def image_size(raw: bytes) -> tuple[int, int] | None:
    """Width and height from the first bytes of a picture."""
    if raw[:4] == b"DDS " and len(raw) >= 20:
        height, width = struct.unpack_from("<II", raw, 12)
    elif raw[:8] == b"\x89PNG\r\n\x1a\n" and len(raw) >= 24:
        width, height = struct.unpack_from(">II", raw, 16)
    elif len(raw) >= 18 and raw[2] in (2, 10):  # TGA
        width, height = struct.unpack_from("<HH", raw, 12)
    else:
        return None
    return width, height


def parse_decisions(text: str, _rel: str) -> list[tuple[str, str, str]]:
    return [(category, key, squeeze(blk)) for category, body in blocks_in(text)
            for key, _op, blk, is_block in iter_entries(body) if is_block]


def parse_bookmarks(text: str, _rel: str) -> list[tuple]:
    """(name, date) of the days a game can begin; those of the ready-made world add the world tension of that day."""
    marks = [{k: v.strip('"') for k, _op, v, sub in iter_entries(body) if not sub} for _name, body in blocks_in(text, "bookmarks")]
    return [(m.get("name", ""), m["date"], *([float(m["threat"])] if "threat" in m else [])) for m in marks if "date" in m]


# Nobody is played and the whole world is watched: then the answer holds what any country needs.
OBSERVER = "Z0Z"


def meant_for(tag: str, *bodies: str) -> bool:
    """False when `allowed` or `trigger` names other countries only: that can never happen to `tag`."""
    if tag == OBSERVER:
        return True
    named = tags_named(*bodies)
    return not named or tag in named


@functools.lru_cache(maxsize=60000)
def tags_named(*bodies: str) -> tuple[str, ...]:
    """The countries that `allowed` or `trigger` asks for; none when it is open to others. The same for whoever plays,
    so it is worth keeping: a large mod has thousands of events, and every country asks again."""
    allowed = next((v for body in bodies for k, _op, v, sub in iter_entries(body) if sub and k in ("allowed", "trigger")), "")
    if re.search(r"\bNOT\b", allowed):
        return ()
    return tuple(re.findall(r"\b(?:original_)?tag\s*=\s*(" + TAG_PATTERN + r")\b", allowed))


PROVINCE_BUILDINGS = {"naval_base", "bunker", "coastal_bunker"}
# What the history of a state says once, in a place of its own; all the rest there is script that runs on the first day.
STATE_HISTORY = {"owner", "controller", "add_core_of", "victory_points", "buildings"}


def parse_states(text: str, _rel: str) -> list[dict]:
    states = []
    for key, body in blocks_in(text):
        top = {k: v for k, _op, v, _sub in iter_entries(body)}
        sid = script_number(top.get("id", ""), 0)
        if key != "state" or not sid:
            continue
        entries = list(iter_entries(top.get("history", "")))
        state = {
            "id": sid, "name": top.get("name", "").strip('"'), "mp": script_number(top.get("manpower", ""), 0),
            "cat": top.get("state_category", "").strip('" \n\t'),
            "owner": next((v for k, _op, v, sub in entries if k == "owner" and not sub), ""),
            "cores": [v for k, _op, v, sub in entries if k == "add_core_of" and not sub],
            "b": {k: script_number(v, 0) for name, _op, blk, is_block in entries if name == "buildings" and is_block
                  for k, _o, v, sub in iter_entries(blk) if not sub},
        }
        if "resources" in top:
            state["r"] = {k: script_number(v, 0) for k, _op, v, sub in iter_entries(top["resources"]) if not sub}
        later = [[k, squeeze(v)] for k, _op, v, sub in entries if sub and re.fullmatch(r"\d+\.\d+\.\d+(\.\d+)?", k)]
        if later:
            state["later"] = later
        first = [f"{k} {op} {{ {squeeze(v)} }}" if sub else f"{k} {op} {v}" for k, op, v, sub in entries
                 if k and k not in STATE_HISTORY and not (sub and re.fullmatch(r"[\d.]+", k))]
        if first:
            state["do"] = " ".join(first)
        held = next((v for k, _op, v, sub in entries if k == "controller" and not sub), "")
        if held and held != state["owner"]:
            state["con"] = held
        if top.get("impassable") == "yes":
            state["no"] = 1
        if "buildings_max_level_factor" in top:
            state["bf"] = script_number(top["buildings_max_level_factor"], 1)
        # For the map alone: the provinces, and the towns among them with their worth.
        towns = [v.split() for k, _op, v, sub in entries if k == "victory_points" and sub]
        state["map"] = (" ".join(top.get("provinces", "").split()), [[t[0], script_number(t[1], 0)] for t in towns if len(t) == 2])
        worth = sum(max(0, t[1]) for t in state["map"][1])
        if worth:
            state["vp"] = worth
            state["tw"] = [t for t in state["map"][1] if t[1] > 0]
        # Ports count together; of the fortresses the usual level counts, since a front meets most of them.
        built: dict[str, list] = {}
        places: dict[str, dict] = {}  # province -> its own buildings
        for name, _op, blk, is_block in entries:
            for province, _o, inner, sub in iter_entries(blk) if name == "buildings" and is_block else ():
                for k, _o2, v, deeper in iter_entries(inner) if sub else ():
                    if not deeper:
                        places.setdefault(province, {})[k] = script_number(v, 0)
                    if k in PROVINCE_BUILDINGS and not deeper:
                        built.setdefault(k, []).append(script_number(v, 0))
        if places:
            state["pb"] = places
        if state["map"][0]:
            state["p"] = state["map"][0]
        for k, levels in built.items():
            state["b"][k] = sum(levels) if k == "naval_base" else round(sum(levels) / len(levels))
        states.append(state)
    return states


_WORD_RE = re.compile(r"[A-Za-z_][\w.\-]*")
_EVENT_ID_RE = re.compile(r"[A-Za-z_]\w*\.\d+")


CHECKED_FOLDERS = ["common", "events", "history", "interface", "localisation"]


def check_mod(ref: str, bundle: dict, files: dict[str, str]) -> dict:
    """What is wrong in the files of the mod. Only those that changed since the last time are read."""
    import modcheck
    inside = lambda ends, *folders: sorted((rel, v) for rel, v in files.items() if rel.endswith(ends) and rel.startswith(folders))
    scripts = parse_files(ref, "check", inside(".txt", "common/", "events/", "history/"), modcheck.read_script)
    locs = parse_files(ref, "check loc", inside(".yml", "localisation/"), modcheck.read_loc, raw_bytes=True)
    sprites = parse_files(ref, "check gfx", inside(".gfx", "interface/"), modcheck.read_sprites)
    library = play_library(ref, bundle)
    known = {"event": library["events"], "idea": library["ideas"], "decision": {d[1] for d in library["decisions"]}, "category": library["categories"],
             "character": library["characters"], "tech": library["techs"], "dynamic": library["dynamic"], "opinion": library["opinions"],
             "org": library["orgs"], "policy": library["orgPolicies"], "spec": library["specs"], "reward": library["rewards"], "project": library["projects"],
             "upgrade": agency_upgrades(library["agency"]), "goal": library["alliances"], "rule": library["alliances"], "template": library["alliances"],
             "operation": library["operations"], "phase": library["phases"], "token": library["tokens"]}
    if GAME_ROOT:
        ids = read_game_tables("common/national_focus", ".txt", lambda text: dict.fromkeys(re.findall(r"\bid\s*=\s*([\w.\-]+)", strip_comments(text)), ""))
        known.update(focus=ids, tree=ids, text=game_localisation())
    on_disk = ref == "WORKTREE"
    has_file = lambda rel: not on_disk or rel in files or (MOD_ROOT / rel).is_file() or read_game_path(rel) is not None
    sure = bool(GAME_ROOT) and not READY_MADE
    # The game's own scripted commands and conditions; those of the mod are found while reading it.
    known.update(effect=library["effects"], trigger=library["triggers"], building=library["buildings"], ideology=library["ideologies"])
    said = {kind: set(names) for kind, names in game_words().items()}
    issues, used = modcheck.check(scripts, locs, sprites, known, set(game_sprites()) | set(list_draft_icons()), has_file, sure, said)
    return {"files": len(scripts) + len(locs) + len(sprites), "sure": sure, "count": len(issues), "issues": issues[:3000], "used": used}


def find_words(ref: str, files: dict[str, str], words: list[str]) -> dict[str, list]:
    """Where a word stands in the scripts of the mod: {word: [[file, line], ...]}, the first few of each."""
    found: dict[str, list] = {w: [] for w in words}
    pattern = re.compile(r"(?<![\w.])(" + "|".join(re.escape(w) for w in sorted(words, key=len, reverse=True)) + r")(?![\w.])")
    scripts = sorted((rel, v) for rel, v in files.items() if rel.endswith(".txt") and rel.startswith(("common/", "events/", "history/")))
    for at in range(0, len(scripts), 200):
        for (rel, _v), raw in zip(scripts[at : at + 200], read_many(ref, scripts[at : at + 200])):
            text = strip_comments(raw.decode("utf-8-sig", errors="replace"))
            for m in pattern.finditer(text):
                if len(found[m[1]]) < 8:
                    found[m[1]].append([rel, text.count("\n", 0, m.start()) + 1])
    return found


_NESTED_RE = re.compile(r'"[^"\n]*"|(?<![\w.:@^?\-])([\w.:@^?\-]+)\s*[=<>]+\s*\{|[{}]')
_OWN_ID_RE = re.compile(r"\s*(?:[\w.]+\s*=\s*[^\s{}]+\s+){0,6}?id\s*=\s*([\w.\-]+)")
_NAMED_BLOCKS = {"focus", "shared_focus", "joint_focus", "country_event", "news_event", "state_event", "unit_leader_event", "operative_leader_event", "focus_tree"}
MOST_PLACES = 300


def where_used(ref: str, files: dict[str, str], word: str) -> dict:
    """Every place where a name stands: {places: [[file, line, the line itself, [the blocks around it]]], more}. A block
    with an id, such as a focus or an event, goes by it: "focus DMO_a"."""
    # A name may have a scope before it and a scope word after it: global.DMO_gold, var:DMO_state.owner. Numbers and names
    # with a dot may not: DMO_events.1.t is a text and not the event. And DMO_events is no hit in DMO_events.1.
    pattern = re.compile(r"(?<![\w.])" + re.escape(word) + r"(?![\w.])" if word[0].isdigit() or "." in word else r"(?<!\w)" + re.escape(word) + r"(?!\w|\.\d)")
    texts = sorted((rel, v) for rel, v in files.items() if rel.endswith((".txt", ".yml", ".gui", ".gfx")))
    places, more, raw_word = [], 0, word.encode()
    for at in range(0, len(texts), 200):
        for (rel, _v), raw in zip(texts[at : at + 200], read_many(ref, texts[at : at + 200])):
            if raw_word not in raw:
                continue
            text = raw.decode("utf-8-sig", errors="replace")
            code = text if rel.endswith(".yml") else strip_comments(text)
            hits = [m.start() for m in pattern.finditer(code)]
            if not hits:
                continue
            more += max(0, len(hits) - (MOST_PLACES - len(places)))
            hits = hits[: MOST_PLACES - len(places)]
            around: list[list[str]] = []
            if rel.endswith(".yml"):
                around = [[] for _hit in hits]
            else:  # the brackets that are open at each of them
                stack: list[str] = []
                tokens = _NESTED_RE.finditer(code)
                token = next(tokens, None)
                for hit in hits:
                    while token and token.start() < hit:
                        if token[1]:
                            own = _OWN_ID_RE.match(code, token.end()) if token[1] in _NAMED_BLOCKS else None
                            stack.append(f"{token[1]} {own[1]}" if own else token[1])
                        elif token[0] == "{":
                            stack.append("")
                        elif token[0] == "}" and stack:
                            stack.pop()
                        token = next(tokens, None)
                    around.append([name for name in stack if name][-6:])
            line, seen = 1, 0
            for hit, blocks in zip(hits, around):
                line += code.count("\n", seen, hit)
                seen = hit
                start, end = code.rfind("\n", 0, hit) + 1, code.find("\n", hit)
                if hit - start > 140:  # of a long line the part around the name
                    start = hit - 60
                    places.append([rel, line, "…" + code[start : end if end >= 0 else None].strip()[:200], blocks])
                else:
                    places.append([rel, line, code[start : end if end >= 0 else None].strip()[:200], blocks])
    return {"places": places, "more": more}


def play_library(ref: str, bundle: dict) -> dict:
    """Everything the play tab may need from a source; kept with the bundle, so made once per change."""
    with bundle.setdefault("playLock", threading.Lock()):
        if "play" not in bundle:
            bundle["play"] = _play_library(ref, bundle)
        return bundle["play"]


def source_files(ref: str, versions: dict[str, str], folder: str, ext: str = ".txt") -> list[tuple[str, str]]:
    """The files of a folder in the order in which the game reads them, from the mod or else the game."""
    replaced = replaced_folders(ref)
    found = {rel.lower(): (rel, FROM_GAME) for rel in game_files(folder) if rel.rsplit("/", 1)[0].lower() not in replaced}
    found.update((rel.lower(), (rel, v)) for rel, v in versions.items() if rel.startswith(folder + "/"))
    return [found[k] for k in sorted(found) if k.endswith(ext)]


# The ready-made world: what stands in for the game's files when the game is not installed.

def mix_states(ref: str, bundle: dict, found: list[tuple[str, list[dict]]]) -> list[dict]:
    """The states of a mod among the ready-made ones. A mod with a map of its own has its own states only. Without one
    its states get what the mod says, and lie where ours of the same number are; a number of its own has no land."""
    ours = [s for rel, part in found if rel.endswith("/!studio.txt") for s in part]
    theirs = [s for rel, part in found if not rel.endswith("/!studio.txt") for s in part]
    if theirs and map_parts(ref, bundle):
        return theirs
    states = {s["id"]: {**s, "ours": 1} if theirs else s for s in ours}  # the numbers of its provinces mean nothing to the mod
    for s in theirs:
        mine = states.get(s["id"], {"map": ("", [])})
        states[s["id"]] = {**{k: v for k, v in s.items() if k != "vp"}, "map": mine["map"], **({"vp": mine["vp"]} if "vp" in mine else {})}
    return list(states.values())


def ready_text(rel: str) -> str:
    raw = read_game_bytes(rel) if READY_MADE else None
    return strip_comments(raw.decode("utf-8")) if raw else ""


def ready_trees(library: dict, lang: str) -> dict[str, list[dict]]:
    """The branches of the ready-made trees apart, for a world in which every country plays: `world` is common to all."""
    names, trees = game_localisation(lang), {}
    for rel in sorted(game_files("common/national_focus")):
        trees[rel.rsplit("/", 1)[1][:-4]] = parse_focus_tree_text(ready_text(rel), names, {})[0]
    return trees


def ready_tree(library: dict, tag: str, lang: str) -> dict | None:
    """The focus tree that every country can be played with, behind the branch that some have of their own."""
    names = game_localisation(lang)
    focuses, head = [], ""
    for name in (tag, "world"):
        found, start = parse_focus_tree_text(ready_text(f"common/national_focus/{name}.txt"), names, {})
        shift = max((f["x"] for f in focuses), default=-3) + 3 - min((f["x"] for f in found), default=0)
        focuses += [{**f, "x": f["x"] + shift} for f in found]
        head = start or head
    return {"tag": tag, "label": tag, "head": head, "focuses": focuses} if focuses else None


def ready_history(library: dict, tag: str, lang: str, full: bool = False) -> list[dict]:
    """What the other countries did, day by day: [{"d": date, "t": tag, "name", "when": conditions, "do": effects}]."""
    if not library["readyMap"]:
        return []
    trees: dict[str, dict] = {}
    days = []
    for _key, body in blocks_in(ready_text("history/timeline.txt"), "timeline"):
        day = {k: v for k, _op, v, _sub in iter_entries(body)}
        who = day["tag"]
        if who == tag or ("full" in day and not full):  # some days count only while every country plays its own tree
            continue
        item = {"d": day["date"], "t": who, "name": day.get("name", ""), "when": squeeze(day.get("available", "")), "do": squeeze(day.get("effect", ""))}
        if "focus" in day:
            if who not in trees:
                trees[who] = {f["id"]: f for f in ready_tree(library, who, lang)["focuses"]}
            f = trees[who][day["focus"]]
            item.update(name=f["id"], do=squeeze(f["reward"]), when=squeeze(f"{f['available']} {item['when']}"))
        days.append(item)
    return days


def ready_countries(ref: str, bundle: dict, lang: str) -> dict:
    """The countries that can be played with the ready-made tree, and how strong each is on the days a game can begin:
    {"dates": [[date, name]], "countries": [{"tag", "name", "colour", "own", "at": {date: [states, people, civil, military, docks, ideology]}}]}"""
    if not READY_MADE:
        return {"dates": [], "countries": []}
    library = play_library(ref, bundle)
    names, more, colours = bundle["loc"], game_localisation(lang), country_colours(ref, bundle["files"], library["tags"])
    order = lambda date: tuple(int(n) for n in date.split(".")[:3])
    dates = sorted({date: names.get(name) or more.get(name, "") for name, date, *_rest in library["bookmarks"]}.items(), key=lambda d: order(d[0])) or [("1936.1.1", "")]
    ruled = {rel.rsplit("/", 1)[1][:3]: facts or [] for rel, facts in
             parse_files(ref, "nation", library["countries"], lambda text, rel: parse_nation(with_constants(strip_comments(text)), rel))}
    found: dict[str, dict] = {}
    for date, _name in dates:
        for s in library["states"]:
            owner = s["owner"]
            for day, body in s.get("later", ()):
                if order(day) <= order(date) and (change := re.search(r"\bowner\s*=\s*(\w+)", body)):
                    owner = change[1]
            if not owner:
                continue
            at = found.setdefault(owner, {}).setdefault(date, [0, 0, 0, 0, 0, ""])
            at[0] += 1
            at[1] += s["mp"]
            for i, building in enumerate(("industrial_complex", "arms_factory", "dockyard"), 2):
                at[i] += s["b"].get(building, 0)
        for tag, at in found.items():
            if date in at:
                at[date][5] = next((f["gov"] for day, f in reversed(ruled.get(tag, [])) if "gov" in f and (not day or order(day) <= order(date))), "")
    countries = []
    for tag, at in found.items():
        gov = next(iter(at.values()))[5]
        countries.append({"tag": tag, "name": names.get(f"{tag}_{gov}") or names.get(tag) or more.get(f"{tag}_{gov}") or more.get(tag) or country_label(tag),
                          "colour": colours.get(tag), "own": (WORLD_ROOT / f"common/national_focus/{tag}.txt").is_file(), "at": at})
    return {"dates": dates, "countries": sorted(countries, key=lambda c: (-max(sum(a[2:5]) for a in c["at"].values()), c["tag"]))}


def coastal_provinces(ref: str, bundle: dict) -> set[str]:
    """Provinces by the sea, as the list of the map says; empty where only the packed picture is there."""
    parts = map_parts(ref, bundle)
    if not parts:
        return set()
    return parse_files(ref, "coast", [parts[1]], lambda text, _rel: {
        row[0] for line in text.splitlines() if len(row := line.split(";")) > 5 and row[4] == "land" and row[5].strip().lower() == "true"})[0][1]


# Military industrial organizations, special projects, the intelligence agency and what a faction wants.
INSTITUTIONS = {
    "orgs": "common/military_industrial_organization/organizations", "orgPolicies": "common/military_industrial_organization/policies",
    "projects": "common/special_projects/projects", "rewards": "common/special_projects/prototype_rewards",
    "specs": "common/special_projects/specialization", "agency": "common/intelligence_agency_upgrades",
    "operations": "common/operations", "phases": "common/operation_phases", "tokens": "common/operation_tokens",
    "alliances": "common/factions", "gearGroups": "common/equipment_groups",
}


def agency_upgrades(branches: dict[str, str]) -> set[str]:
    return {name for body in branches.values() for name, _op, _inner, is_block in iter_entries(body) if is_block}


def pick_institutions(library: dict, tag: str) -> dict[str, dict[str, str]]:
    """Those that a country can have, and what they are built on."""
    kept = {kind: dict(library[kind]) for kind in INSTITUTIONS}
    for kind in ("orgs", "projects"):
        kept[kind] = {k: v for k, v in library[kind].items() if meant_for(tag, v)}
        todo = list(kept[kind].values())
        while todo:  # one may be made from another, which only others can have
            for name in re.findall(r"\binclude\s*=\s*([\w.\-]+)", todo.pop()):
                if name in library[kind] and name not in kept[kind]:
                    kept[kind][name] = library[kind][name]
                    todo.append(library[kind][name])
    return kept


def without_posts(body: str, called: set[str]) -> str:
    """A person of the game as leader or commander, but not as somebody who can be hired, except for the posts called by name."""
    if "advisor" not in body:
        return body
    return " ".join(squeeze(raw_entry(*entry)) for entry in iter_entries(body) if entry[0] != "advisor" or
                    any(k == "idea_token" and v.strip('"') in called for k, _op, v, _sub in iter_entries(entry[2])))


def usual_option(rule: str) -> str:
    """The option that a game rule has when nobody chose another one."""
    parts = [(k, v) for k, _op, v, is_block in iter_entries(rule) if is_block and k in ("default", "option")]
    body = next((v for k, v in parts if k == "default"), parts[0][1] if parts else "")
    return next((v.strip('"') for k, _op, v, is_block in iter_entries(body) if k == "name" and not is_block), "")


def parse_constants(text: str, _rel: str) -> dict[str, str]:
    """The values that scripts read as `constant:category.entry.key`."""
    found: dict[str, str] = {}

    def walk(body: str, name: str) -> None:
        for k, _op, v, is_block in iter_entries(body):
            if is_block and k != "schema":
                walk(v, f"{name}.{k}")
            elif k and not is_block:
                found[f"{name}.{k}"] = v.strip('"')
    for category, body in blocks_in(text):
        walk(body, category)
    return found


def parse_regions(text: str, _rel: str) -> list[tuple[int, str]]:
    found = []
    for key, body in blocks_in(text):
        parts = {k: v for k, _op, v, _sub in iter_entries(body)} if key == "strategic_region" else {}
        if parts.get("id", "").isdigit():
            found.append((int(parts["id"]), parts.get("provinces", "")))
    return found


def state_places(ref: str, bundle: dict, states: list[dict], regions: list[tuple[int, str]]) -> dict:
    """The strategic region and the continent of every state, as far as the map says them: {"region": {id: state ids}, "continent": {name: state ids}}."""
    first = {s["map"][0].split()[0]: s["id"] for s in states if s["map"][0].split()}
    found: dict[str, dict] = {"region": {}, "continent": {}}
    if parts := map_parts(ref, bundle):
        for number, provinces in regions:
            if here := sorted(first[p] for p in provinces.split() if p in first):
                found["region"][str(number)] = here
        text = next((b.decode("utf-8-sig", errors="replace") for b in read_many(ref, [("map/continent.txt", bundle["files"].get("map/continent.txt", FROM_GAME))]) if b), "")
        names = next((body.split() for key, body in blocks_in(text) if key == "continents"), [])
        of = parse_files(ref, "continents", [parts[1]], lambda text, _rel: {row[0]: row[7].strip() for line in text.splitlines() if len(row := line.split(";")) > 7 and row[4] == "land"})[0][1]
        for province, sid in first.items():
            n = int(of.get(province, "0") or 0) if of.get(province, "0").isdigit() else 0
            if 0 < n <= len(names):
                found["continent"].setdefault(names[n - 1], []).append(sid)
    elif READY_MADE:
        known = {s["id"] for s in states}
        for name, body in blocks_in((read_game_bytes("map/continents.txt") or b"").decode("utf-8")):
            found["continent"][name] = [int(n) for n in body.split() if int(n) in known]
    return found


def same_event(ev: dict) -> tuple:
    """What an event is, without its texts and the place it stands in."""
    return (ev["type"], ev["titleKey"], ev["descKey"], ev["picture"], ev["isTriggeredOnly"], ev["fireOnlyOnce"],
            tuple((o["key"], squeeze(o["effect"])) for o in ev["options"]), tuple(squeeze(x) for x in ev["extra"]))


# What a command makes for others to use: variables, targets and flags.
_MADE_RE = re.compile(r"\b(?:\w+_)?(?:variable|array)\s*=\s*\{\s*(?:(?:var|array|name)\s*=\s*)?([\w.\-]+)|\bsave_(?:global_)?event_target_as\s*=\s*([\w.\-]+)"
                      r"|\bset_\w+_flag\s*=\s*(?:\{[^{}]*?\bflag\s*=\s*)?([\w.\-]+)")


def steps_of(body: str) -> list[str]:
    """The commands of a block one by one, an `if` together with the `else` that belong to it."""
    steps: list[str] = []
    for entry in iter_entries(body):
        text = squeeze(raw_entry(*entry))
        if entry[0] in ("else", "else_if") and steps:
            steps[-1] += " " + text
        else:
            steps.append(text)
    return steps


def own_steps(steps: list[str], known: set[str]) -> list[str]:
    """The commands without those of the game, except where one of the mod's needs what they make."""
    kept = {i for i, step in enumerate(steps) if step not in known}
    more = kept
    while more:
        used = set(re.findall(r"[\w.\-]+", " ".join(steps[i] for i in kept)))
        more = {i for i, step in enumerate(steps) if i not in kept and any(name in used for made in _MADE_RE.findall(step) for name in made if name)}
        kept |= more
    return [step for i, step in enumerate(steps) if i in kept]


def own_action(body: str, theirs: list[str]) -> str:
    """An on_action of a file that lies over one of the game, without what stands there as well. Mods often change a few
    lines of such a file. A list of random events stays whole: its odds are those of all its entries together."""
    known: set[str] = set()
    for other in theirs:
        for key, op, value, is_block in iter_entries(other):
            known.update(steps_of(value) if key == "effect" and is_block else [squeeze(raw_entry(key, op, value, is_block))])
    parts = []
    for key, op, value, is_block in iter_entries(body):
        if key == "effect" and is_block:
            if steps := own_steps(steps_of(value), known):
                parts.append(f"effect = {{ {' '.join(steps)} }}")
        elif (text := squeeze(raw_entry(key, op, value, is_block))) not in known:
            parts.append(text)
    return " ".join(parts)


def game_event_files() -> tuple[dict[str, list[str]], set[str]]:
    """The namespaces of the installed game's events, with the files they stand in, and every number that occurs there."""
    def build():
        spaces: dict[str, list[str]] = {}
        ids: set[str] = set()
        for rel in game_files("events"):
            text = read_game_bytes(rel).decode("utf-8-sig", errors="replace")
            for space in set(re.findall(r"^\s*add_namespace\s*=\s*\"?([\w\-]+)", text, re.M)):
                spaces.setdefault(space, []).append(rel)
            ids.update(re.findall(r"\bid\s*=\s*\"?([\w\-]+\.\d+)", text))
        return spaces, ids
    return from_game("event files", build)


def whole_copies(ref: str, versions: dict[str, str], folder: str) -> set[str]:
    """Files of the mod in this folder that the installed game has byte for byte: nothing in them has to be compared."""
    if not GAME_ROOT or READY_MADE:
        return set()
    at_home = {rel.lower(): rel for rel in game_files(folder)}
    shared = [(rel, v) for rel, v in versions.items() if rel.lower() in at_home and v != FROM_GAME]
    return {rel for (rel, _v), raw in zip(shared, read_many(ref, shared))
            if raw.replace(b"\r", b"") == (read_game_bytes(at_home[rel.lower()]) or b"").replace(b"\r", b"")}


def copied_events(ref: str, bundle: dict, events: list[dict]) -> set[int]:
    """Which of the events stand in the mod just as in the installed game: a mod often brings whole files of it along."""
    if not GAME_ROOT or READY_MADE or not events:
        return set()
    spaces, _ids = game_event_files()
    at_home = {rel.lower(): rel for rel in game_files("events")}
    whole = whole_copies(ref, bundle["files"], "events")
    copies = {i for i, ev in enumerate(events) if ev["file"] in whole}
    others = [(i, ev) for i, ev in enumerate(events) if i not in copies]
    wanted = {rel for space in {ev["id"].rsplit(".", 1)[0] for _i, ev in others} for rel in spaces.get(space, ())}
    wanted |= {at_home[rel] for rel in {ev["file"].lower() for _i, ev in others} & at_home.keys()}
    theirs: dict[str, set] = {}
    for rel in sorted(wanted):
        for eid, what in from_game(f"events of {rel}", lambda rel=rel: [(ev["id"], same_event(ev)) for ev in
                                   parse_events_text(read_game_bytes(rel).decode("utf-8-sig", errors="replace"), {}, rel)]):
            theirs.setdefault(eid, set()).add(what)
    return copies | {i for i, ev in others if ev["id"] in theirs and same_event(ev) in theirs[ev["id"]]}


def _play_library(ref: str, bundle: dict) -> dict:
    own: dict[str, set[str]] = {}  # folder -> the names that the mod itself defines there

    def files(folder: str, ext: str = ".txt") -> list[tuple[str, str]]:
        return source_files(ref, bundle["files"], folder, ext)

    def by_origin(kind: str, folder: str, parse) -> tuple[list, list]:
        """(file, what it gives) of the mod, and of the game with every file that it has there, also those that the mod replaces."""
        origin = dict(files(folder))
        whole = whole_copies(ref, origin, folder)
        mine, theirs = [], []
        for rel, part in parse_files(ref, kind, files(folder), parse):
            (theirs if origin[rel] == FROM_GAME or rel in whole else mine).append((rel, part))
        if GAME_ROOT and not READY_MADE and mine:
            read_already = {rel.lower() for rel, _part in theirs}
            for rel in game_files(folder):
                if rel.endswith(".txt") and rel.lower() not in read_already:
                    theirs.append((rel, from_game(f"{kind} of {rel}", lambda rel=rel: parse(read_game_bytes(rel).decode("utf-8-sig", errors="replace"), rel))))
        return mine, theirs

    def read(kind: str, folder: str, parse, ext: str = ".txt") -> list:
        return [value for _rel, value in parse_files(ref, kind, files(folder, ext), parse)]

    def blocks(folder: str, wrapper: str = "", whose: bool = False) -> dict[str, str]:
        """whose: also note which of them are the mod's. What it has just as the game has it is not."""
        read_blocks = lambda text, _rel: [(k, squeeze(b)) for k, b in blocks_in(text, wrapper)]
        if whose:
            mine, theirs = by_origin(folder, folder, read_blocks)
            known = {block for _rel, part in theirs for block in part}
            own[folder] = {block[0] for _rel, part in mine for block in part if block not in known}
        return {name: body for _rel, part in parse_files(ref, folder, files(folder), read_blocks) for name, body in part}

    def joined(kind: str, folder: str, parse) -> list:
        return [item for part in read(kind, folder, parse) for item in part]

    def sounds() -> dict[str, dict]:
        """What scripts can let one hear: name -> its files, None for one that is not there, and how loud."""
        there = {rel.lower(): rel for folder in ("music", "sound") for ext in SOUND_TYPES for rel, _v in files(folder, ext)}
        parts = [x for folder in ("music", "sound") for part in read("sounds", folder, parse_sounds, ".asset") for x in part]
        single = {name: there.get(what[0].lower()) for kind, name, what, _v in parts if kind == "sound"}
        return {"songs": {name: {"files": [there.get(what[0].lower())], "v": v} for kind, name, what, v in parts if kind == "music"},
                "effects": {name: {"files": [single.get(x) for x in what], "v": v} for kind, name, what, v in parts if kind == "soundeffect"}}

    # What the mod has just as the game has it is the game's: a decision as a whole, an on_action command by command.
    read_decisions = lambda text, rel: [] if "/categories/" in rel else parse_decisions(text, rel)
    read_actions = lambda text, _rel: [(k, squeeze(b)) for k, b in blocks_in(text, "on_actions")]
    mine, theirs = by_origin("decisions", "common/decisions", read_decisions)
    known = {d for _rel, part in theirs for d in part}
    own_decisions, decisions = [d for _rel, part in mine for d in part if d not in known], joined("decisions", "common/decisions", read_decisions)
    mine, theirs = by_origin("on_actions", "common/on_actions", read_actions)
    known, at_home = {a for _rel, part in theirs for a in part}, {rel.lower(): part for rel, part in theirs}
    own_actions = [(name, body) for rel, part in mine for name, whole in part if (name, whole) not in known
                   and (body := own_action(whole, [b for k, b in at_home.get(rel.lower(), ()) if k == name]))]
    actions = joined("on_actions", "common/on_actions", read_actions)
    events = read_events(ref, bundle)
    copied = copied_events(ref, bundle, events)
    own_events = {ev["id"]: ev for i, ev in enumerate(events) if i not in copied}
    mine, theirs = by_origin("ideas", "common/ideas", parse_ideas)
    known_ideas: dict[str, list] = {}
    for _rel, part in theirs:
        for k, v in part.items():
            known_ideas.setdefault(k, []).append(v)
    own["common/ideas"] = {k for _rel, part in mine for k, v in part.items() if v not in known_ideas.get(k, ())}
    read_palettes = lambda text, _rel: [squeeze(b) for k, b in blocks_in(text) if k == "continuous_focus_palette"]
    mine, theirs = by_origin("palettes", "common/continuous_focus", read_palettes)
    own["palettes"] = {p for _rel, part in mine for p in part} - {p for _rel, part in theirs for p in part}
    states = [s for part in read("states", "history/states", parse_states) for s in part]
    countries, bookmarks = files("history/countries"), files("common/bookmarks")
    if READY_MADE:
        states = mix_states(ref, bundle, parse_files(ref, "states", files("history/states"), parse_states))
        told = {rel.rsplit("/", 1)[1][:3] for rel, v in countries if v != FROM_GAME}
        countries = [(rel, v) for rel, v in countries if v != FROM_GAME or rel.rsplit("/", 1)[1][:3] not in told]
        bookmarks = [b for b in bookmarks if b[1] != FROM_GAME] or bookmarks
    coast = coastal_provinces(ref, bundle)
    for s in states if coast else ():
        s["sea"] = " ".join(p for p in s["map"][0].split() if p in coast)
    ideas = {k: v for part in read("ideas", "common/ideas", parse_ideas) for k, v in part.items()}
    if READY_MADE:  # the ready-made focuses give spirits; a mod with ideas of its own only does not lose those
        for rel in game_files("common/ideas"):
            for name, idea in parse_ideas(ready_text(rel), rel).items():
                if idea["cat"] == "country":
                    ideas.setdefault(name, idea)
    characters = blocks("common/characters", "characters", whose=True)
    defined = re.compile(r'\bname\s*=\s*"?([\w.\-]+)')
    tag_line = re.compile(r'^\s*(' + TAG_PATTERN + r')\s*=\s*"?([^"\n]+)"?', re.M)
    return {
        "eventTexts": {}, "textNames": {},  # filled by the first country that asks: see build_play_data
        "countries": countries,
        "readyMap": READY_MADE and not map_parts(ref, bundle),
        "ideas": ideas,
        "effects": blocks("common/scripted_effects"),
        "triggers": blocks("common/scripted_triggers"),
        "characters": characters,
        "posts": {token: name for name, body in characters.items() if name not in own["common/characters"]
                  for token in re.findall(r'\bidea_token\s*=\s*"?([\w.\-]+)', body)},  # who of the game can be hired, by the name of the post
        "traits": {**blocks("common/unit_leader", "leader_traits"), **blocks("common/country_leader", "leader_traits")},
        "opinions": blocks("common/opinion_modifiers", "opinion_modifiers"),
        "dynamic": blocks("common/dynamic_modifiers"),
        "ideologies": blocks("common/ideologies", "ideologies"),
        "categories": blocks("common/decisions/categories", whose=True),
        "decisions": decisions,
        "ownDecisions": own_decisions,
        "states": [{k: v for k, v in s.items() if k != "map"} for s in states],
        "ground": [(s["id"], *s["map"]) for s in states],
        "tags": dict(joined("tags", "common/country_tags", lambda text, _rel: tag_line.findall(strip_comments(text)))),
        "bookmarks": [mark for _rel, part in parse_files(ref, "bookmarks", bookmarks, parse_bookmarks) for mark in part],
        "onActions": actions,
        "ownActions": own_actions,
        "events": {**{ev["id"]: ev for ev in events}, **own_events},
        "copies": {events[i]["id"] for i in copied} - own_events.keys(),
        "own": own,
        "ideaTags": blocks("common/idea_tags", "idea_categories"),
        "buildings": blocks("common/buildings", "buildings"),
        "stateCats": blocks("common/state_category", "state_categories"),
        "occupation": blocks("common/occupation_laws", "occupation_laws"),
        "techs": {k: v for part in read("technologies", "common/technologies", parse_technologies) for k, v in part.items()},
        "resources": list(blocks("common/resources", "resources")),
        "statics": blocks("common/modifiers"),
        "bops": blocks("common/bop"),
        "equipment": add_copies({k: dict(v) for part in read("equipment", "common/units/equipment", parse_equipment) for k, v in part.items()}),
        "units": {k: v for _rel, part in parse_files(ref, "units", [f for f in files("common/units") if f[0].count("/") == 2], parse_units) for k, v in part.items()},
        "orders": {rel.rsplit("/", 1)[1][:-4]: (rel, v) for rel, v in files("history/units")},
        "defines": {k: v for _rel, part in parse_files(ref, "defines", files("common/defines", ".lua"), parse_defines) for k, v in part.items()},
        "guis": blocks("common/scripted_guis", "scripted_gui", whose=True),
        "sounds": sounds(),
        "gameRules": {name: usual for name, body in blocks("common/game_rules").items() if (usual := usual_option(body))},
        "palettes": joined("palettes", "common/continuous_focus", read_palettes),
        "scorers": blocks("common/scorers/country"),
        "sharing": {m[1]: body for body in joined("sharing", "common/technology_sharing", lambda text, _rel: [squeeze(b) for k, b in blocks_in(text) if k == "technology_sharing_group"])
                    if (m := re.search(r'\bid\s*=\s*"?([\w.\-]+)', body))},
        "strategies": blocks("common/ai_strategy", whose=True),
        "peacePrices": blocks("common/peace_conference/cost_modifiers", "peace_action_modifiers", whose=True),
        "peaceWishes": blocks("common/peace_conference/ai_peace", "peace_ai_desires", whose=True),
        "motions": blocks("common/scripted_diplomatic_actions", "scripted_diplomatic_actions", whose=True),
        "chances": blocks("common/mtth"),
        "collections": blocks("common/collections"),
        "constants": {k: v for part in read("constants", "common/script_constants", parse_constants) for k, v in part.items()},
        "autonomy": {m[1]: body for body in joined("autonomy", "common/autonomous_states", lambda text, _rel: [squeeze(b) for k, b in blocks_in(text) if k == "autonomy_state"])
                     if (m := re.search(r'\bid\s*=\s*"?([\w.\-]+)', body))},
        "places": state_places(ref, bundle, states, joined("regions", "map/strategicregions", parse_regions)),
        **{kind: blocks(folder, whose=True) for kind, folder in INSTITUTIONS.items()},
        "scriptedTexts": {m[1]: body for body in joined("scripted_localisation", "common/scripted_localisation",
                                                        lambda text, _rel: [squeeze(b) for k, b in blocks_in(text) if k == "defined_text"])
                          if (m := defined.search(body))},
    }


RULE_FILES = {"strategies": "common/ai_strategy", "peacePrices": "common/peace_conference/cost_modifiers", "peaceWishes": "common/peace_conference/ai_peace",
              "motions": "common/scripted_diplomatic_actions"}
# Windows that hang on the map or on a screen without an own place here have nothing to open them.
OWN_WINDOWS = {"player_context", "decision_category", "national_focus_context", "selected_country_context", "selected_state_context", ""}
IDEA_SLOTS = {"political_advisor", "theorist", "army_chief", "navy_chief", "air_chief", "high_command", "tank_manufacturer", "naval_manufacturer",
              "aircraft_manufacturer", "materiel_manufacturer", "industrial_concern", "mobilization_laws", "economy", "trade_laws"}
_IMAGE_SIZES: dict[tuple, tuple | None] = {}


def pick_windows(ref: str, bundle: dict, guis: dict[str, str]) -> dict[str, str]:
    """The windows that the scripted GUIs open, and the entries of their lists."""
    wanted = {name for body in guis.values() for name in re.findall(r'\b(?:window_name|entry_container)\s*=\s*"?([\w.\-]+)', body)}
    if not wanted:
        return {}
    inside = sorted((rel, v) for rel, v in bundle["files"].items() if rel.startswith("interface/") and rel.endswith(".gui"))
    found = {name: body for _rel, windows in parse_files(ref, "gui", inside, parse_gui) for name, body in windows.items() if name in wanted}
    missing = wanted - found.keys()
    for rel in game_files("interface") if missing else []:
        if rel.endswith(".gui"):
            text = read_game_bytes(rel).decode("utf-8-sig", errors="replace")
            if any(name in text for name in missing):
                found.update((name, body) for name, body in parse_gui(text).items() if name in missing)
    return found


def pick_pictures(ref: str, bundle: dict, names: set[str], starts: tuple[str, ...]) -> dict[str, dict]:
    """Files and sizes of the pictures that the windows can show; `starts` are names that the game completes itself."""
    wanted = lambda name: name in names or name.startswith(starts)
    inside = sorted((rel, v) for rel, v in bundle["files"].items() if rel.startswith("interface/") and rel.endswith(".gfx"))
    found = {name: dict(sprite) for _rel, sprites in parse_files(ref, "gfx_details", inside, parse_gfx_details)
             for name, sprite in sprites.items() if wanted(name)}
    if GAME_ROOT and (starts or names - found.keys()):
        everything = from_game("sprites in detail", lambda: {
            name: sprite for rel in game_files("interface") if rel.endswith(".gfx")
            for name, sprite in parse_gfx_details(read_game_bytes(rel).decode("utf-8-sig", errors="replace")).items()})
        found.update((name, dict(sprite)) for name, sprite in everything.items() if name not in found and wanted(name))
    if not found:
        return {}
    own = {rel.lower(): (rel, v) for rel, v in file_versions(ref, ["gfx"]).items()}
    files = {}
    for sprite in found.values():
        for rel in filter(None, (sprite["file"], sprite.get("under"))):
            files[rel] = own.get(rel.lower(), (rel, FROM_GAME))
    new = [f for f in set(files.values()) if f not in _IMAGE_SIZES]
    for file, raw in zip(new, read_many(ref, new)):
        _IMAGE_SIZES[file] = image_size(raw)
    for sprite in found.values():
        size = _IMAGE_SIZES.get(files.get(sprite["file"]))
        if size:
            sprite.update(w=size[0], h=size[1], file=files[sprite["file"]][0])
    return {name: sprite for name, sprite in found.items() if "w" in sprite or "bar" in sprite}


def game_events(wanted: set[str]) -> list[dict]:
    """Events of the game by id. Its event files are large, so only those that hold one of the ids are parsed."""
    found = []
    for rel in game_files("events"):
        text = read_game_bytes(rel).decode("utf-8-sig", errors="replace")
        if any(space in text for space in {eid.rsplit(".", 1)[0] + "." for eid in wanted}):
            found += [ev for ev in parse_events_text(text, game_localisation(), rel) if ev["id"] in wanted]
    return found


def by_state(places: dict[str, dict], ground: dict[str, int]) -> dict[int, dict]:
    """Divisions by the province they stand in -> by its state; 0 where the province is in none."""
    found: dict[int, dict] = {}
    for province, divisions in places.items():
        here = found.setdefault(ground.get(province, 0), {})
        for name, n in divisions.items():
            here[name] = here.get(name, 0) + n
    return found


def other_countries(ref: str, library: dict, tags: set[str], known: set[str], placed, people: bool = False) -> tuple[dict, dict]:
    """The start of every other country, and the armies that these name, with their templates in short.
    placed: gives the orders of a file by state; people: with the characters that each of them begins with."""
    files = [f for f in library["countries"] if f[0].rsplit("/", 1)[1][:3] in tags]
    nations = {rel.rsplit("/", 1)[1][:3]: value for rel, value in
               parse_files(ref, "nation", files, lambda text, rel: parse_nation(with_constants(strip_comments(text)), rel))}
    nations = {t: [[date, {k: [i for i in v if i in known] if k == "ideas" else v
                          for k, v in facts.items() if people or k != "men"}] for date, facts in value]
               for t, value in nations.items() if value}
    wanted = {facts[k] for value in nations.values() for _date, facts in value for k in ("oob", "sea", "air") if facts.get(k) in library["orders"]}
    armies = {}
    for rel, o in parse_files(ref, "orders", [library["orders"][w] for w in sorted(wanted)], parse_orders):
        army = {k: o[k] for k in ("ships", "planes") if k in o}
        if o["divisions"]:
            army["at"] = placed(rel, o)["at"]
            army["t"] = {}
            for body in o["templates"]:
                top = {k: v for k, _op, v, _sub in iter_entries(body)}
                army["t"][top.get("name", "").strip('"')] = [[k for k, *_rest in iter_entries(top.get(part, ""))] for part in ("regiments", "support")]
        if army:
            armies[rel.rsplit("/", 1)[1][:-4]] = army
    return nations, armies


def drafts_of(tag: str, full: bool = False) -> list[Path]:
    """The drafts that the game of a country looks into; with full those of every country."""
    folders = (DRAFTS_DIR, EVENT_DRAFTS_DIR)
    return sorted(p for folder in folders for p in folder.glob("*.json")) if full else [folder / f"{tag}.json" for folder in folders]


def only_the_mod(extra: bool) -> bool:
    """A mod is played with what it holds itself. The content of the game or of the ready-made world comes along on demand,
    and where no mod is open there is nothing else to play with."""
    return not extra and MOD_ROOT.name != NO_MOD_FOLDER


def text_names(keys: list[str]) -> dict[str, list[str]]:
    """The texts by the name that they belong to: {"DMO_a": ["DMO_a", "DMO_a_desc"], ...}."""
    found: dict[str, list[str]] = {}
    for key in keys:
        found.setdefault(key, []).append(key)
        for end in ("_desc", "_DEF", "_ADJ", "_tt"):
            if key.endswith(end):
                found.setdefault(key[: -len(end)], []).append(key)
    return found


def build_play_data(ref: str, bundle: dict, tag: str, lang: str = "en", full: bool = False, calm: bool = False, extra: bool = False) -> dict:
    """full: the other countries play their own trees, events and decisions too, as they do for who only watches.
    calm: a laboratory for the mod. What the game or the ready-made world would let happen by itself is left out.
    extra: with the events, decisions, focuses, people and institutions of the game or of the ready-made world as well.
    Its rules are always there, for the mod builds on them: states, laws, technologies, equipment, and what a script names."""
    library = play_library(ref, bundle)
    only = only_the_mod(extra)
    of_mod = lambda folder: library["own"].get(folder, set())
    watching = tag == OBSERVER
    full = full or watching
    anyone = OBSERVER if full else tag
    ready = ready_tree(library, tag, lang) if READY_MADE and not watching and not only else None
    trees = ready_trees(library, lang) if READY_MADE and full and not only else {}
    history = [] if calm or only else ready_history(library, tag, lang, full)
    own = [f for f in library["countries"] if re.match(tag + r"\b", f[0].rsplit("/", 1)[1])]
    start = " ".join(body for _rel, body in parse_files(ref, "country", own, lambda text, _rel: squeeze(with_constants(strip_comments(text)))))
    if READY_MADE and not any(re.search(r"\b(corps_commander|field_marshal|navy_leader)\b", library["characters"].get(w, "")) for w in set(_WORD_RE.findall(start))):
        start += "".join(f" recruit_character = {name}" for name in library["characters"] if name.startswith(f"{tag}_cmd_"))
    ours = only or calm and not extra
    decisions = [d for d in library["ownDecisions" if ours else "decisions"]
                 if meant_for(anyone, d[2]) and meant_for(anyone, library["categories"].get(d[0], ""))]
    on_actions = [a for a in library["ownActions" if ours else "onActions"] if runs_here(a[0], tag, full)]
    copies = library["copies"] if only else set()
    all_events = {eid: ev for eid, ev in library["events"].items() if eid not in copies}
    left: set[str] = set()  # events of the game that the mod calls: they are named, but do not happen
    # Events that fire by themselves in this country; the others follow once something calls them.
    events = {eid: ev for eid, ev in all_events.items() if not ev["isTriggeredOnly"] and meant_for(anyone, *ev["extra"])}

    # The texts that can run for this country. Names found in them decide which spirits, characters
    # and scripts are sent, and what those contain can name more.
    texts = [start, *(body for _name, body in on_actions), *(" ".join(d) for d in decisions)]
    texts += [t["head"] + json.dumps(t["focuses"], ensure_ascii=False) for t in bundle["trees"].values() if full or t["tag"] == tag]
    texts += [(_read_raw(p) or b"").decode("utf-8", errors="replace") for p in drafts_of(tag, full)]
    written = library["eventTexts"]  # each is written once for all countries
    as_text = lambda ev: (written.get(ev["id"]) or written.setdefault(ev["id"], json.dumps(ev, ensure_ascii=False))) if library["events"].get(ev["id"]) is ev else json.dumps(ev, ensure_ascii=False)
    texts += [as_text(ev) for ev in events.values()]
    texts += [json.dumps([ready, trees, history], ensure_ascii=False)] if READY_MADE else []
    # Laws, designers and advisors can be hired without any script naming them.
    slots = IDEA_SLOTS | set(re.findall(r"\bslot\s*=\s*(\w+)", " ".join(library["ideaTags"].values())))
    hired = {name: idea for name, idea in library["ideas"].items()
             if (idea["law"] or idea.get("designer") or idea["cat"] in slots) and (not only or idea["law"] or name in of_mod("common/ideas"))
             and meant_for(anyone, idea["body"])}
    # Focuses that go on and on. The page weighs them again: a script may turn a country towards another palette.
    palettes = [p for p in library["palettes"] if not only or p in of_mod("palettes")]
    palettes = [p for p in palettes if full or re.search(r"\bdefault\s*=\s*yes\b", p) or meant_for(anyone, p) and (tree_weight(p, tag) > 0 or tag in p)]
    texts += palettes
    guis = {}
    opened = {name for d in decisions if d[0] in of_mod("common/decisions/categories")
              for name in re.findall(r'\bscripted_gui\s*=\s*"?([\w.\-]+)', library["categories"][d[0]])}
    for name, body in library["guis"].items():
        if only and name not in of_mod("common/scripted_guis") | opened:
            continue
        parts = {k: v.strip('"') for k, _op, v, _sub in iter_entries(body)}
        if not watching and parts.get("context_type", "") in OWN_WINDOWS and meant_for(tag, f"allowed = {{ {parts.get('visible', '')} }}"):
            guis[name] = body
    windows = pick_windows(ref, bundle, guis)
    texts += [*(idea["body"] for idea in hired.values()), *guis.values(), *windows.values(), *(t.get("on_research_complete", "") for t in library["techs"].values())]
    texts += [s["do"] for s in library["states"] if "do" in s]
    # Of these only what the mod adds: the game's own count with what is in the engine.
    rules = {kind: {k: v for k, v in library[kind].items() if k in of_mod(folder)} for kind, folder in RULE_FILES.items()}
    texts += [body for blocks in rules.values() for body in blocks.values()]
    institutions = pick_institutions(library, anyone)
    every = institutions
    if only:  # those of the mod; what they or a script name is added below
        institutions = {kind: {k: v for k, v in some.items() if k in of_mod(INSTITUTIONS[kind])} for kind, some in every.items()}
    # The upgrades of the game's agency stand in branches: a script names the upgrade.
    upgrades = {k: (branch, squeeze(raw_entry(k, op, v, sub))) for branch, body in every["agency"].items() if branch not in institutions["agency"]
                for k, op, v, sub in iter_entries(body) if sub}
    texts += [body for blocks in institutions.values() for body in blocks.values()]
    tags = {s["owner"] for s in library["states"]}
    if full:  # whoever leads or advises any of them
        files = [f for f in library["countries"] if f[0].rsplit("/", 1)[1][:3] in tags]
        texts += [" ".join(n for _date, facts in value for n in facts.get("men", ())) for _rel, value in
                  parse_files(ref, "nation", files, lambda text, rel: parse_nation(with_constants(strip_comments(text)), rel))]
    kinds = ("ideas", "effects", "triggers", "characters", "traits", "opinions", "dynamic", "statics", "bops", "scriptedTexts", "scorers", "chances", "collections")
    picked: dict[str, dict] = {kind: {} for kind in kinds}
    picked["ideas"].update(hired)
    words: set[str] = set()
    # The trees that a script can load, by their own id. The country of the page has its files in the texts already.
    trees_by_id = {tree_id(t["head"]): t for t in bundle["trees"].values()}
    loads: list[str] = []
    posts: set[str] = set()
    while texts:
        fresh = "\n".join(texts)
        texts = []
        fresh = fresh.replace("\\n", " ").replace("\\t", " ")
        here = set(_WORD_RE.findall(fresh))
        new_words = here - words
        words |= new_words
        if only:  # to be there from the start is not to be called
            called_posts = here & library["posts"].keys() - posts
            if called_posts and "recruit_character" in fresh:
                called_posts &= set(_WORD_RE.findall(re.sub(r"\brecruit_character\s*=\s*\S+", " ", fresh)))
            for post in called_posts:
                posts.add(post)
                name = library["posts"][post]
                picked["characters"][name] = without_posts(library["characters"][name], posts)
                texts.append(picked["characters"][name])
            for name in new_words & upgrades.keys():
                branch, body = upgrades.pop(name)
                institutions["agency"][branch] = f"{institutions['agency'].get(branch, '')} {body}".strip()
                texts.append(body)
        for kind in kinds:
            for name in new_words & library[kind].keys():
                body = library[kind][name]
                if only and kind == "characters" and name not in of_mod("common/characters"):
                    body = without_posts(body, posts)
                picked[kind][name] = body
                texts.append(body["body"] if kind == "ideas" else body)
        for kind, some in every.items():
            for name in new_words & some.keys() - institutions[kind].keys() if kind != "agency" else ():
                institutions[kind][name] = some[name]
                texts.append(some[name])
        for name in new_words & trees_by_id.keys():
            loads.append(name)
            if not full and trees_by_id[name]["tag"] != tag:
                texts.append(json.dumps(trees_by_id[name]["focuses"], ensure_ascii=False))
        called = {eid: all_events[eid] for eid in new_words & all_events.keys() - events.keys()}
        missing = {w for w in new_words if _EVENT_ID_RE.fullmatch(w)} - all_events.keys()
        if only:
            left |= missing & copies
            if missing and GAME_ROOT and not READY_MADE:
                left |= missing & game_event_files()[1]
        elif missing and GAME_ROOT:
            called.update((ev["id"], ev) for ev in game_events(missing))
        events.update(called)
        texts += [as_text(ev) for ev in called.values()]

    # The armies a script loads by name, and the texts of the equipment.
    orders = dict(parse_files(ref, "orders", [library["orders"][w] for w in words & library["orders"].keys()], parse_orders))
    ground = {p: sid for sid, provinces, _towns in library["ground"] for p in provinces.split()}
    told = {p: s["id"] for s in library["states"] if "ours" not in s for p in s.get("p", "").split()} if library["readyMap"] else ground
    placed = lambda rel, o: {**o, "at": by_state(o["at"], ground if bundle["files"].get(rel, FROM_GAME) == FROM_GAME else told)}
    orders = {rel.rsplit("/", 1)[1][:-4]: placed(rel, value) for rel, value in orders.items()}
    equipment = library["equipment"]
    tags = tags | (words & library["tags"].keys()) | {tag}
    kept = {name for name, idea in library["ideas"].items() if idea["law"] and name in hired or (READY_MADE or full) and idea["cat"] == "country"}
    nations, armies = other_countries(ref, library, tags - {tag}, kept, placed, people=full)
    if READY_MADE or full:  # the spirits that the others begin with
        spirits = {i for value in nations.values() for _date, facts in value for i in facts.get("ideas", ())}
        picked["ideas"].update((i, library["ideas"][i]) for i in spirits - picked["ideas"].keys())
        words |= spirits
    names = words | tags | {s["name"] for s in library["states"]} | set(library["ideologies"])
    names |= {facts["faction"] for value in nations.values() for _date, facts in value if facts.get("faction")}
    names |= {f"{t}_{i}{end}" for t in tags for i in library["ideologies"] for end in ("", "_party", "_party_long")}
    names |= {d[0] for d in decisions} | {name for name, *_rest in library["bookmarks"]}
    names |= {*slots, *library["ideaTags"], *library["buildings"], *library["stateCats"], *library["occupation"], *hired} | {f"modifier_{w}".upper() for w in words if "_" in w}
    names |= {f"{start}{r}" for r in library["resources"] for start in ("", "state_resource_", "PRODUCTION_MATERIALS_")}
    names |= {name for blocks in institutions.values() for name in blocks}
    names |= {f"{name.upper()}_{end}" for name in rules["motions"] for end in ("TITLE", "ACTION_DESC", "SEND_DESC", "REQUEST_DESC")}
    names |= {f"{name}_{token}" for name, body in institutions["orgs"].items() for token in re.findall(r"\btoken\s*=\s*([\w.\-]+)", body)}
    names |= {f"{tag}_{n}" for kind in ("orgs", "projects") for n in institutions[kind]}
    techs = library["techs"]
    plain = {*techs, *(t.get("folder", "") for t in techs.values()), *(g for t in techs.values() for g in t.get("gives", ())),
             *(k for k, e in equipment.items() if "mod" not in e), *library["units"]}
    loc, game_loc = {}, game_localisation(lang)
    # Most of these names have no text, so it is the texts that are asked for their name.
    if lang not in library["textNames"]:
        library["textNames"][lang] = text_names([*bundle["loc"], *game_loc])
    by_name = library["textNames"][lang]
    todo = [key for name in names & by_name.keys() for key in by_name[name]] + list(plain)

    def add_scripted(text: str) -> None:
        """A text may be chosen by a script, which names more texts."""
        for name in re.findall(r"\b(\w+)\]", text) if "[" in text else []:
            if name not in library["scriptedTexts"] or name in picked["scriptedTexts"]:
                continue
            body = picked["scriptedTexts"][name] = library["scriptedTexts"][name]
            todo.extend(_WORD_RE.findall(body))
            asked = [body]
            while asked:  # its triggers may ask others
                for w in _WORD_RE.findall(asked.pop()):
                    if w in library["triggers"] and w not in picked["triggers"]:
                        asked.append(picked["triggers"].setdefault(w, library["triggers"][w]))

    for body in (*guis.values(), *windows.values()):  # the parts of a window may name such a script themselves
        add_scripted(body)
    while todo:
        key = todo.pop()
        text = bundle["loc"].get(key, game_loc.get(key))
        if text is not None and key not in loc:
            loc[key] = text
            if "$" in text:
                todo += re.findall(r"\$([\w.\-]+)\$", text)
            add_scripted(text)
    named = [m for text in (*guis.values(), *windows.values(), *loc.values(), *picked["scriptedTexts"].values())
             for m in re.findall(r"\b(GFX_[\w.\-]+)(\[?)", text)] if guis else []
    shown, starts = {name for name, more in named if not more}, tuple({name for name, more in named if more})
    sprites = bundle["spriteMap"].keys() | game_sprites().keys() | list_event_pics().keys() | list_draft_icons().keys()
    pictures = {f"GFX_idea_{i}" for i in picked["ideas"]} | {w for w in words if w.startswith("GFX_")}
    pictures |= {f"GFX_{n}" for n in slots} | {f"GFX_{n}_medium" for n in techs}
    pictures |= {s for s in sprites for start in ("GFX_", "GFX_idea_", "GFX_decision_", "GFX_decision_category_") if s.startswith(start) and s[len(start) :] in words}
    if READY_MADE:  # its divisions are called by plain words
        for name in {n for a in armies.values() for n in a.get("t", {})} | {n for o in orders.values() for n in o["divisions"]}:
            if text := game_loc.get("WORLD_" + name.replace(" ", "_")):
                loc.setdefault(name, text)
    flags = [rel for rel in game_files("gfx/flags") + [rel for rel in bundle["files"] if rel.startswith("gfx/flags/")]
             if rel.count("/") == 2 and (name := rel.rsplit("/", 1)[1])[:3] in {tag, *tags}]
    return {
        "tag": tag,
        "hasGame": GAME_ROOT is not None and not READY_MADE,
        "words": game_words(),
        **({"readyMade": True, "tree": ready, "history": history} if READY_MADE else {}),
        **({"trees": trees} if full else {}),
        "map": map_info(ref, bundle, lang)["v"],
        "start": start,
        **picked,
        **institutions,
        "palettes": palettes,
        "ideologies": library["ideologies"],
        "categories": {d[0]: library["categories"].get(d[0], "") for d in decisions},
        "decisions": decisions,
        "states": library["states"],
        "tags": sorted(tags - {OBSERVER}),
        "bookmarks": library["bookmarks"],
        "onActions": on_actions,
        "events": list(events.values()),
        "extra": not only,
        **({"left": {"events": sorted(left), "decisions": sorted(words & ({d[1] for d in library["decisions"]} - {d[1] for d in decisions})), "copies": len(copies)}} if only else {}),
        "loads": sorted(loads),
        "ideaTags": library["ideaTags"],
        "buildings": library["buildings"],
        "stateCats": library["stateCats"],
        "occupation": library["occupation"],
        "techs": techs,
        "resources": library["resources"],
        "equipment": equipment,
        "units": library["units"],
        "orders": orders,
        "nations": nations,
        "armies": armies,
        "defines": library["defines"],
        "sharing": library["sharing"],
        **rules,
        "gameRules": {k: v for k, v in library["gameRules"].items() if k in words},
        "constants": {k: v for k, v in library["constants"].items() if k in words or k.split(".")[0] in words},
        "autonomy": library["autonomy"],
        "places": library["places"],
        "guis": guis,
        "windows": windows,
        "pictures": pick_pictures(ref, bundle, shown, starts) if named else {},
        "sounds": {kind: {name: x for name, x in some.items() if name in words} for kind, some in library["sounds"].items()},
        "loc": loc,
        "sprites": sorted(pictures & sprites),
        "flags": sorted({rel.rsplit("/", 1)[1].rsplit(".", 1)[0]: rel for rel in flags}.values()),
    }


def parse_colour(text: str) -> list[int] | None:
    m = re.search(r"\bcolor\s*=\s*(rgb|hsv360|hsv)?\s*\{([^}]*)\}", text, re.I)
    parts = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", m[2])] if m else []
    if len(parts) < 3:
        return None
    if (m[1] or "").lower().startswith("hsv"):
        scale = (360, 100, 100) if m[1].lower() == "hsv360" else (1, 1, 1)
        parts = [c * 255 for c in colorsys.hsv_to_rgb(*(p / s for p, s in zip(parts, scale)))]
    return [min(255, round(p)) for p in parts[:3]]


def country_colours(ref: str, versions: dict[str, str], tags: dict[str, str]) -> dict[str, list[int]]:
    listed = [f for f in source_files(ref, versions, "common/countries") if f[0].lower().endswith("/colors.txt")]
    by_file = {rel.lower(): (rel, FROM_GAME) for rel in game_files("common/countries")} | {rel.lower(): (rel, v) for rel, v in versions.items()}
    wanted = {tag: by_file[path] for tag, name in tags.items() if (path := f"common/{name.strip()}".lower()) in by_file}
    own = dict(parse_files(ref, "colour", set(wanted.values()), lambda text, _rel: parse_colour(strip_comments(text)) or 0))
    colours = {tag: own[rel] for tag, (rel, _v) in wanted.items() if own[rel]}
    for _rel, found in parse_files(ref, "colours", listed, lambda text, _rel: {k: c for k, b in blocks_in(text) if (c := parse_colour(b))}):
        colours.update(found)
    return colours


# The map. The server only packs the picture of the provinces, once for each version of the file, and keeps
# the result on disk. Which point belongs to which state is worked out by the browser (map.js).

MAP_WIDTH = 2816  # half of the game's map: every second pixel is enough for the borders of states
MAPS_KEPT = 4     # packed pictures on disk, for branches with different maps
_MAP_PACK_LOCK = threading.Lock()


def map_parts(ref: str, bundle: dict) -> list[tuple[str, str]] | None:
    """The picture of the provinces and the list of their colours, each with its version."""
    mine = {rel.lower(): (rel, v) for rel, v in bundle["files"].items() if rel.startswith("map/")}
    find = lambda name: mine.get(f"map/{name}".lower()) or ((f"map/{name}", FROM_GAME) if read_game_path(f"map/{name}") else None)
    settings = find("default.map")
    text = strip_comments(read_many(ref, [settings])[0].decode("utf-8-sig", errors="replace")) if settings else ""
    names = dict(re.findall(r'\b(definitions|provinces)\s*=\s*"([^"]+)"', text))
    parts = [find(names.get("provinces", "provinces.bmp")), find(names.get("definitions", "definition.csv"))]
    return None if None in parts else parts


READY_MAP = "map/provinces.gz"  # the ready-made world's: packed already, with the list of provinces in it


def ready_seas(names: dict[str, str]) -> list[list]:
    """The seas of the ready-made map: [name, x, y, x, y, ...], in parts of the picture's width."""
    table = next((body for _k, _op, body, _s in iter_entries(strip_comments((read_game_bytes("map/seas.txt") or b"").decode("utf-8")))), "")
    return [[names.get(f"WORLD_SEA_{name}", name), *(float(n) for n in points.split())] for name, _op, points, _s in iter_entries(table)]


def map_info(ref: str, bundle: dict, lang: str = "en") -> dict:
    """What the browser needs beside the picture: provinces of each state, colours of the countries, towns.
    `v` changes with all of it, `picture` with the picture alone; both are empty without a map."""
    lang = lang if READY_MADE else "en"  # a mod and the game are read in one language
    maps = bundle.setdefault("maps", {})
    if lang not in maps:
        library, parts = play_library(ref, bundle), map_parts(ref, bundle)
        ready = not parts and READY_MADE
        if ready:
            parts = [(READY_MAP, FROM_GAME)]
        info = {"v": "", "picture": ""}
        if parts and library["ground"]:
            sizes = [os.stat(read_game_path(rel)) if v == FROM_GAME else None for rel, v in parts]
            stamp = [(rel, f"{s.st_mtime_ns}-{s.st_size}" if s else v) for (rel, v), s in zip(parts, sizes)]
            digest = lambda what: hashlib.blake2b(repr(what).encode(), digest_size=10).hexdigest()
            names, more = bundle["loc"], game_localisation(lang)
            named = (more, names) if ready else (names, more)  # the towns of our map have numbers that a mod gives to others
            info = {
                "picture": digest([1, MAP_WIDTH, ref == "WORKTREE", stamp]),
                "states": [[sid, provinces] for sid, provinces, _towns in library["ground"]],
                "towns": [[int(p), worth, next((n[k] for n in named if n.get(k := f"VICTORY_POINTS_{p}")), "")]
                          for _sid, _provinces, towns in library["ground"] for p, worth in towns if p.isascii() and p.isdigit()],
                "colours": country_colours(ref, bundle["files"], library["tags"]),
                **({"seas": ready_seas({**more, **names})} if ready else {}),
            }
            info["v"] = digest(info)
        maps[lang] = info
    return maps[lang]


def pack_picture(image, table: bytes, out) -> bool:
    """Writes the picture gzipped: width, height and length of the list of provinces, the list itself, then for each
    row its blues, greens and reds, as the difference to the row above. No point is looked at in Python."""
    if image[:2] != b"BM" or len(image) < 54 or struct.unpack_from("<H", image, 28)[0] != 24 or struct.unpack_from("<I", image, 30)[0]:
        return False
    offset, = struct.unpack_from("<I", image, 10)
    width, height = struct.unpack_from("<ii", image, 18)
    upside_down, height = height > 0, abs(height)
    stride = (width * 3 + 3) & ~3
    if width < 1 or height < 1 or len(image) < offset + stride * height:
        return False
    step = max(1, -(-width // MAP_WIDTH))
    across, down = width // step, height // step
    gz = zlib.compressobj(4, zlib.DEFLATED, 31)
    out.write(gz.compress(struct.pack("<III", across, down, len(table)) + table))
    line, last = bytearray(across * 3), 0
    for y in range(0, down * step, step):
        start = offset + stride * (height - 1 - y if upside_down else y)
        row = image[start : start + width * 3]
        for channel in range(3):
            line[channel * across : (channel + 1) * across] = row[channel :: 3 * step][:across]
        now = int.from_bytes(line, "little")
        out.write(gz.compress((now ^ last).to_bytes(across * 3, "little")))
        last = now
    out.write(gz.flush())
    return True


def picture_file(version: str) -> Path:
    return ICON_DISK_CACHE_DIR / f"map-{version}.gz"


def make_picture(ref: str, bundle: dict) -> Path | None:
    """The packed picture on disk. A large file is read piece by piece, so the memory of the server stays small."""
    version = map_info(ref, bundle)["picture"]
    if not version:
        return None
    target = picture_file(version)
    with _MAP_PACK_LOCK:
        if target.is_file():
            return target
        parts = map_parts(ref, bundle)
        if not parts:
            return WORLD_ROOT / READY_MAP
        picture, listed = parts
        table = read_many(ref, [listed])[0]
        path = read_game_path(picture[0]) if picture[1] == FROM_GAME else MOD_ROOT / picture[0] if ref == "WORKTREE" else None
        part = target.with_suffix(".part")
        with open(part, "wb") as out:
            if path is None:
                done = pack_picture(read_ref_bytes(ref, picture[0]) or b"", table, out)
            elif path.stat().st_size < 54:
                done = False
            else:
                with open(path, "rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as image:
                    done = pack_picture(image, table, out)
        if not done:
            part.unlink()
            return None
        part.replace(target)
        for old in sorted(ICON_DISK_CACHE_DIR.glob("map-*.gz"), key=lambda p: p.stat().st_mtime, reverse=True)[MAPS_KEPT:]:
            try:
                old.unlink()
            except OSError:  # being sent just now
                pass
    return target


def _ordered_fallback_refs(primary_ref: str, source: str, allow_any: bool = False) -> list[dict]:
    sources = list_source_refs()
    if allow_any:
        pool = sources["github"] + sources["local"]
    else:
        pool = sources.get(source, [])
    refs = [r for r in pool if r["ref"] != primary_ref]

    def rank(item: dict) -> tuple[int, str]:
        rf = item["ref"]
        if rf == "WORKTREE":
            return (0, rf)
        if rf.startswith("local/feat/") or rf.startswith("origin/feat/"):
            return (1, rf)
        return (2, rf)

    refs.sort(key=rank)
    return refs


def find_sprite_across_refs(sprite: str, primary_ref: str, primary_commit: str, source: str, allow_any: bool = False) -> tuple[str, str, str] | None:
    bundle = build_ref_bundle(primary_ref, primary_commit)
    rel_tex = bundle["spriteMap"].get(sprite)
    if rel_tex:
        return primary_ref, primary_commit, rel_tex
    for item in _ordered_fallback_refs(primary_ref, source, allow_any=allow_any):
        b = build_ref_bundle(item["ref"], item["commit"])
        rel_tex = b["spriteMap"].get(sprite)
        if rel_tex:
            return item["ref"], item["commit"], rel_tex
    return None


def find_leader_across_refs(tag: str, primary_ref: str, primary_commit: str, source: str, allow_any: bool = False) -> tuple[str, str, str] | None:
    bundle = build_ref_bundle(primary_ref, primary_commit)
    rel_path = bundle["leaders"].get(tag)
    if rel_path:
        return primary_ref, primary_commit, rel_path
    for item in _ordered_fallback_refs(primary_ref, source, allow_any=allow_any):
        b = build_ref_bundle(item["ref"], item["commit"])
        rel_path = b["leaders"].get(tag)
        if rel_path:
            return item["ref"], item["commit"], rel_path
    return None


LOGIN_HTML = """<!DOCTYPE html>
<html lang="{lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Focus Studio — {{Giriş}}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0e1115;color:#ebeef2;font-family:system-ui,sans-serif;padding:16px}
.box{width:100%;max-width:360px;background:#181d24;border:1px solid #3f4a5a;border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:12px}
input{padding:10px;border-radius:8px;border:1px solid #3f4a5a;background:#10141a;color:#ebeef2;font-size:16px}
input:focus,button:focus-visible{outline:2px solid #f1d18a;outline-offset:1px}
button{padding:11px;border-radius:8px;border:none;background:#d8b15a;color:#1a1405;font-weight:700;font-size:15px;cursor:pointer}
</style></head><body>
<form class="box" method="GET" action="/">
  <h2 style="margin:0;font-size:18px;">Focus Studio</h2>
  <p style="margin:0;font-size:13px;line-height:1.5;color:#c3cbd6;">{{Sunucunun terminalinde gösterilen erişim anahtarını gir veya doğrudan anahtarlı bağlantıyı aç.}}</p>
  <input type="text" name="token" placeholder="{{Erişim Anahtarı (Token)}}" aria-label="{{Erişim Anahtarı (Token)}}" autocomplete="off" required autofocus />
  <button type="submit">{{Giriş Yap}}</button>
</form></body></html>"""


def login_page(lang: str) -> bytes:
    page = re.sub(r"\{\{(.+?)\}\}", lambda m: tr(lang, m[1]), LOGIN_HTML)
    return page.replace("{lang}", lang, 1).encode("utf-8")


class QuietThreadingHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows this option would let a second server take over a port that is in use.
    allow_reuse_address = os.name != "nt"
    # The default of 5 waiting connections refuses part of a page full of icons.
    request_queue_size = 128

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, TimeoutError)):
            return
        super().handle_error(request, client_address)


class StudioHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def setup(self):
        self.request.settimeout(30)
        super().setup()

    def log_message(self, fmt, *args):
        # Quiet normal asset spam, keep startup & sync readable
        pass

    # A request whose body was not read leaves those bytes on the keep-alive connection, where they
    # would be parsed as the next request. Behind a reverse proxy that lets a stranger smuggle a
    # second request past the proxy. So: any answer sent with a body still unread closes the
    # connection.
    _body_left = 0
    _body_unframed = False

    def parse_request(self):
        self._body_left = 0
        self._body_unframed = False
        if not super().parse_request():
            return False
        lengths = self.headers.get_all("Content-Length") or []
        if self.headers.get("Transfer-Encoding") or len(lengths) > 1 or (
            lengths and not re.fullmatch(r"[0-9]{1,15}", lengths[0].strip())
        ):
            self._body_unframed = True
            self.send_json(400, {"error": "Unsupported request framing"})
            return False
        self._body_left = int(lengths[0]) if lengths else 0
        return True

    def end_headers(self):
        if self._body_left or self._body_unframed:
            self.send_header("Connection", "close")  # also sets self.close_connection
        super().end_headers()

    def handle_one_request(self):
        super().handle_one_request()
        if self._body_left and not self._body_unframed:
            # Let the client finish sending, so that it reads our answer instead of a reset.
            left, deadline = min(self._body_left, 8 * 1024 * 1024), time.monotonic() + 5
            try:
                self.connection.settimeout(2)
                while left > 0 and time.monotonic() < deadline:
                    chunk = self.rfile.read1(min(left, 65536))
                    if not chunk:
                        break
                    left -= len(chunk)
            except OSError:
                pass
            self.close_connection = True

    def cookie(self, name: str) -> str:
        jar = http.cookies.SimpleCookie()
        try:
            jar.load(self.headers.get("Cookie", ""))
        except http.cookies.CookieError:
            return ""
        return jar[name].value if name in jar else ""

    def token_cookie(self) -> str:
        """Lasts a month. Behind a proxy that encrypts, it is only ever sent encrypted."""
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto", "").lower() == "https" else ""
        return f"studio_token={STUDIO_TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000{secure}"

    def language(self) -> str:
        return pick_language(self.cookie("studio_lang"), CONFIG.get("language"), self.headers.get("Accept-Language"))

    def fail(self, code: int, text: str, *args: object, **extra: object) -> None:
        self.send_json(code, {"error": tr(self.language(), text, *args), **extra})

    def read_json(self, max_bytes: int) -> dict | None:
        """The request's JSON object, or None after an error answer has been sent."""
        if self._body_left > max_bytes:
            self.fail(413, "İstek çok büyük (en fazla {0} MB)", max_bytes // (1024 * 1024) or 1)
            return None
        raw = self.rfile.read(self._body_left)
        self._body_left -= len(raw)
        try:
            obj = json.loads(raw.decode("utf-8"))
        except ValueError:
            obj = None
        if not isinstance(obj, dict):
            self.send_json(400, {"error": "Invalid JSON object"})
            return None
        return obj

    def is_authorized(self, parsed_url) -> tuple[bool, bool]:
        """Returns (authorized, should_set_cookie).

        Loopback is not trusted: a reverse proxy or tunnel on this machine also connects from there.
        """
        allowed, set_cookie = self.look_at_key(parsed_url)
        if allowed:
            LINK.seen = time.time()
        return allowed, set_cookie

    def look_at_key(self, parsed_url) -> tuple[bool, bool]:
        if OPEN_DOOR:  # then at least no other website may ask in the name of the person
            page = self.command == "GET" and not parsed_url.path.startswith("/api/")
            return page or self.headers.get("Sec-Fetch-Site", "same-origin") in ("same-origin", "none"), False
        qs = urllib.parse.parse_qs(parsed_url.query)
        if token_matches(qs.get("token", [None])[0]):
            return True, True
        if token_matches(self.headers.get("X-Studio-Token")):
            return True, False
        return token_matches(self.cookie("studio_token")), False

    def send_bytes(self, code: int, content_type: str, body: bytes, cache: str | None = None, set_cookie: bool = False):
        compressible = (
            code == 200
            and len(body) >= 512
            and content_type.startswith(("text/", "application/json"))
        )
        etag = f'"{hashlib.blake2b(body, digest_size=8).hexdigest()}"' if code == 200 else None
        if etag and not set_cookie and self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            if cache:
                self.send_header("Cache-Control", cache)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        use_gzip = compressible and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
        if use_gzip:
            body = gzip.compress(body, compresslevel=6)
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        if etag:
            self.send_header("ETag", etag)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
        if compressible:
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        if cache:
            self.send_header("Cache-Control", cache)
        if set_cookie:
            self.send_header("Set-Cookie", self.token_cookie())
        self.end_headers()
        try:
            self.wfile.write(body)
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
            pass

    def image_cache(self, qs: dict, bundle: dict | None) -> str:
        """Long-lived only when the URL names the current asset version; otherwise revalidate."""
        v = qs.get("v", [""])[0]
        if v and bundle is not None and v == asset_version(bundle):
            return "private, max-age=604800, immutable"
        return "private, no-cache"

    def send_file(self, path: Path, ctype: str, cache: str):
        """A file as it lies on disk; the system copies it, not Python."""
        with open(path, "rb") as f:
            self.send_response(200)
            for name, value in (("Content-Type", ctype), ("Content-Length", str(os.fstat(f.fileno()).st_size)), ("Cache-Control", cache)):
                self.send_header(name, value)
            self.end_headers()
            try:
                self.wfile.flush()
                self.connection.sendfile(f)
            except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                self.close_connection = True

    def send_json(self, code: int, obj: object, cache: str | None = None):
        payload = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_bytes(code, "application/json; charset=utf-8", payload, cache=cache)

    def send_cached_json(self, cache_key: tuple, builder_fn, cache: str = "no-store"):
        with _LOCK:
            entry = _JSON_RESP_CACHE.get(cache_key)
        if entry is None:
            raw = json.dumps(builder_fn(), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            gz = gzip.compress(raw, compresslevel=6) if len(raw) >= 512 else b""
            etag = f'"{hashlib.blake2b(raw, digest_size=8).hexdigest()}"'
            with _LOCK:
                if len(_JSON_RESP_CACHE) > 64:
                    _JSON_RESP_CACHE.clear()
                _JSON_RESP_CACHE[cache_key] = (raw, gz, etag)
        else:
            raw, gz, etag = entry
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        use_gzip = bool(gz) and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
        body = gz if use_gzip else raw
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("ETag", etag)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
            pass

    def send_sound(self, ref: str, rel: str) -> None:
        """A song or a sound by its path, from the mod or else from the game."""
        rel = asset_path(rel)
        parts, kind = rel.split("/"), SOUND_TYPES.get(Path(rel).suffix.lower())
        if parts[0].lower() not in ("music", "sound") or ".." in parts or not kind:
            self.send_bytes(400, "text/plain", b"Bad path")
            return
        raw = read_ref_bytes(ref, rel) or read_game_bytes(rel)
        if raw:
            self.send_bytes(200, kind, raw, cache="private, max-age=3600")
        else:
            self.send_bytes(404, "text/plain", b"Not found")

    def send_texture(self, ref: str, rel: str) -> None:
        """A texture by its path, from the mod or else from the game. Nothing outside gfx/ is served."""
        rel = asset_path(rel)
        ext = Path(rel).suffix.lower()
        parts = rel.split("/")
        if parts[0].lower() != "gfx" or ".." in parts or ext not in (".dds", ".tga", ".png"):
            self.send_bytes(400, "text/plain", b"Bad path")
            return
        raw = read_ref_bytes(ref, rel) or read_game_bytes(rel)
        if not raw:
            self.send_bytes(404, "text/plain", b"Not found")
            return
        cache = "private, max-age=3600"
        if ext == ".png":
            self.send_bytes(200, "image/png", raw, cache=cache)
            return
        want_webp = _HAS_PIL and "image/webp" in (self.headers.get("Accept") or "").lower()
        key = ("TEXTURE", hashlib.blake2b(raw, digest_size=12).hexdigest())
        ready = _disk_cache_path(key, "webp" if want_webp else "png")
        if ready.is_file():
            self.send_bytes(200, "image/webp" if want_webp else "image/png", ready.read_bytes(), cache=cache)
            return
        decoded = tga_bytes_to_rgba(raw) if ext == ".tga" else dds_bytes_to_rgba(raw)
        if not decoded:
            self.send_bytes(415, "text/plain", b"Unsupported texture")
            return
        ctype, out = encode_icon_with_cache(key, *decoded, want_webp=want_webp)
        self.send_bytes(200, ctype, out, cache=cache)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        # PWA manifest & icon can load cleanly after auth (or directly for home screen fetch)
        if path == "/icon-192.png":
            self.send_bytes(200, "image/png", build_pwa_icon_192(), cache="public, max-age=86400")
            return

        authed, set_ck = self.is_authorized(parsed)
        if not authed:
            if path.startswith("/api/"):
                self.send_json(401, {"error": "Unauthorized"})
            else:
                self.send_bytes(401, "text/html; charset=utf-8", login_page(self.language()))
            return

        if set_ck and path == "/":
            self.send_response(302)
            self.send_header("Location", "/")
            self.send_header("Set-Cookie", self.token_cookie())
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if path == "/manifest.json":
            manifest = {
                "name": studio_title(),
                "short_name": "Focus Studio",
                "start_url": "/",
                "display": "standalone",
                "background_color": "#0e1115",
                "theme_color": "#181d24",
                "icons": [
                    {"src": "/icon-192.png", "sizes": "192x192", "type": "image/png"},
                ],
            }
            self.send_json(200, manifest)
            return

        if path == "/sw.js":
            if SW_JS.is_file():
                self.send_bytes(200, "application/javascript; charset=utf-8", SW_JS.read_bytes(), cache="no-store")
            else:
                self.send_bytes(404, "text/plain", b"Not found")
            return

        if path == "/api/favorites":
            self.send_json(200, {"favorites": load_favorites()}, cache="no-store")
            return

        if path == "/api/link":
            self.send_link()
            return

        if path == "/api/update":
            self.send_update(force="force" in qs)
            return

        if path == "/api/event_drafts":
            docs, versions = load_all_docs(EVENT_DRAFTS_DIR)
            self.send_json(200, {"drafts": docs, "versions": versions}, cache="no-store")
            return

        if path == "/api/scenarios":
            docs, versions = load_all_docs(SCENARIOS_DIR)
            self.send_json(200, {"drafts": docs, "versions": versions}, cache="no-store")
            return

        if path == "/api/drafts":
            docs, versions = load_all_docs(DRAFTS_DIR)
            self.send_json(200, {"drafts": docs, "versions": versions}, cache="no-store")
            return

        m_evpic = re.match(r"^/api/event_pic/([A-Za-z0-9_]+)\.png$", path)
        if m_evpic:
            sprite = m_evpic.group(1)
            r_ev = qs.get("ref", ["WORKTREE"])[0]
            ok_ev, ck_ev, _src_ev = validate_ref(r_ev)
            bundle = build_ref_bundle(r_ev, ck_ev) if ok_ev else None
            dp = list_event_pics().get(sprite)
            pic_cache = self.image_cache(qs, bundle if dp is None else None)
            if dp is not None:
                ext = dp.suffix.lower()
                ctype = _DRAFT_ICON_MIME.get(ext, "image/png")
                st = dp.stat()
                mem_ck = ("EV_PIC_FILE", str(dp), st.st_mtime_ns, st.st_size)
                with _LOCK:
                    cached = _PNG_CACHE.get(mem_ck)
                if cached is not None:
                    self.send_bytes(200, ctype, cached, cache=pic_cache)
                    return
                if ext == ".dds":
                    decoded = dds_bytes_to_rgba(dp.read_bytes())
                    if not decoded:
                        self.send_bytes(415, "text/plain", b"Unsupported DDS")
                        return
                    want_webp = _HAS_PIL and "image/webp" in (self.headers.get("Accept") or "").lower()
                    ctype, out_b = encode_icon_with_cache(mem_ck, *decoded, want_webp=want_webp)
                    self.send_bytes(200, ctype, out_b, cache=pic_cache)
                else:
                    out_b = dp.read_bytes()
                    with _LOCK:
                        _PNG_CACHE[mem_ck] = out_b
                    self.send_bytes(200, ctype, out_b, cache=pic_cache)
                return
            if bundle is not None and sprite not in bundle["spriteMap"] and sprite in game_sprites():
                self.send_texture(r_ev, game_sprites()[sprite])
                return
            # Only check the requested ref (NEVER scan all git branches — prevents 10s stalls on vanilla sprites!)
            if bundle is not None:
                rel_tex = bundle["spriteMap"].get(sprite)
                if rel_tex:
                    want_webp = _HAS_PIL and "image/webp" in (self.headers.get("Accept") or "").lower()
                    fmt = "webp" if want_webp else "png"
                    base_ck = ("EVENT_PIC", ck_ev, sprite, rel_tex)
                    if r_ev == "WORKTREE":
                        disk_p = MOD_ROOT / rel_tex.replace("\\", "/").lstrip("/")
                        if disk_p.is_file():
                            st = disk_p.stat()
                            base_ck += (st.st_mtime_ns, st.st_size)
                    dcp = _disk_cache_path(base_ck, fmt)
                    if dcp.is_file():
                        ctype = "image/webp" if fmt == "webp" else "image/png"
                        self.send_bytes(200, ctype, dcp.read_bytes(), cache=pic_cache)
                        return
                    raw_dds = read_ref_bytes(r_ev, rel_tex)
                    if raw_dds:
                        decoded = dds_bytes_to_rgba(raw_dds)
                        if decoded:
                            ctype, out_b = encode_icon_with_cache(base_ck, *decoded, want_webp=want_webp)
                            self.send_bytes(200, ctype, out_b, cache=pic_cache)
                            return
            self.send_bytes(404, "text/plain", b"Not found")
            return

        m_snap_get = re.match(r"^/api/(drafts|event_drafts|scenarios)/(" + TAG_PATTERN + r")/snapshots$", path)
        if m_snap_get:
            kind, tag = m_snap_get.groups()
            sdir = SNAPSHOTS_DIR / (self.doc_folders(kind)[1] + tag)
            snaps = []
            if sdir.is_dir():
                for sp in sorted(sdir.glob("*.json"), key=lambda p: p.stem, reverse=True):
                    try:
                        obj = json.loads(sp.read_text(encoding="utf-8"))
                        snaps.append({
                            "id": sp.stem,
                            "label": obj.get("label", sp.stem),
                            "createdAt": obj.get("createdAt", int(sp.stat().st_mtime * 1000)),
                            "auto": bool(obj.get("auto")),
                            "nodeCount": doc_size(obj.get("draft") or {}),
                        })
                    except Exception:
                        pass
            self.send_json(200, {"tag": tag, "snapshots": snaps}, cache="no-store")
            return

        if path in SCRIPTS:
            self.send_bytes(200, "text/javascript; charset=utf-8", SCRIPTS[path].read_bytes(), cache="no-cache")
            return

        if path == "/" or path == "/index.html":
            self.send_bytes(200, "text/html; charset=utf-8", get_app_html_bytes(), cache="no-store")
            return

        if path == "/api/branches":
            sources = list_source_refs()
            self.send_json(200, {
                "github": sources["github"],
                "local": sources["local"],
                "branches": sources["github"] + sources["local"],
            }, cache="no-store")
            return

        ref = qs.get("ref", ["WORKTREE"])[0]
        ok, commit_key, ref_source = validate_ref(ref)
        if not ok:
            self.send_json(400, {"error": f"Invalid git ref: {ref}"})
            return
        allow_any = qs.get("any", ["0"])[0] == "1"

        if path == "/api/trees":
            bundle = build_ref_bundle(ref, commit_key)
            built_at = bundle.get("_builtAt", 0.0)
            draft_sig = asset_version(bundle)
            ck = ("trees", ref, commit_key, built_at, draft_sig)
            def _build_trees():
                all_icons = sorted(set(bundle["goalIcons"]) | set(list_draft_icons().keys()))
                return {
                    "source": ref_source,
                    "ref": ref,
                    "commit": commit_key,
                    "trees": {k: {**t, "focuses": []} if "like" in t else t for k, t in bundle["trees"].items()},  # sent once
                    "version": f"{commit_key}{built_at}",
                    "goalIcons": all_icons,
                    "leaders": sorted(bundle["leaders"].keys()),
                    "gameIcons": game_goal_icons(),
                    "assetVersion": asset_version(bundle),
                }
            self.send_cached_json(ck, _build_trees, cache="no-store")
            return

        if path == "/api/events":
            bundle = build_ref_bundle(ref, commit_key)
            built_at = bundle.get("_builtAt", 0.0)
            def _build_events():
                uploaded_pics = list_event_pics()
                return {
                    "source": ref_source,
                    "ref": ref,
                    "events": read_events(ref, bundle),
                    "uploadedPics": sorted(uploaded_pics.keys()),
                }
            self.send_cached_json(("events", ref, commit_key, built_at), _build_events, cache="no-store")
            return

        if path == "/api/version":  # asked when somebody comes back to the page: has a file been saved since?
            self.send_json(200, {"version": f"{commit_key}{build_ref_bundle(ref, commit_key, look=True).get('_builtAt', 0.0)}"}, cache="no-store")
            return

        if path in ("/api/check", "/api/find", "/api/where"):
            bundle = build_ref_bundle(ref, commit_key)
            files = file_versions(ref, CHECKED_FOLDERS)
            now = hashlib.blake2b(repr(sorted(files.items())).encode(), digest_size=8).hexdigest()
            if path == "/api/check":
                self.send_cached_json(("check", ref, now, asset_version(bundle)), lambda: check_mod(ref, bundle, files), cache="no-cache")
                return
            if path == "/api/where":
                word = qs.get("word", [""])[0]
                if not re.fullmatch(r"[\w.\-]{2,120}", word):
                    self.send_json(200, {"places": [], "more": 0})
                    return
                self.send_cached_json(("where", ref, now, word), lambda: where_used(ref, files, word), cache="no-cache")
                return
            words = tuple(w for w in dict.fromkeys(qs.get("word", [])) if re.fullmatch(r"[\w.\-]{2,120}", w))[:60]
            self.send_cached_json(("find", ref, now, words), lambda: find_words(ref, files, list(words)) if words else {}, cache="no-cache")
            return
        if path == "/api/play":
            tag = qs.get("tag", [""])[0]
            if not re.fullmatch(TAG_PATTERN, tag):
                self.send_json(400, {"error": f"Invalid tag: {tag}"})
                return
            bundle = build_ref_bundle(ref, commit_key)
            full, calm = qs.get("full", [""])[0] == "1" or tag == OBSERVER, qs.get("calm", [""])[0] == "1" and tag != OBSERVER
            extra = qs.get("extra", [""])[0] == "1"
            saved = tuple((p.name, p.stat().st_mtime_ns if p.is_file() else 0) for p in drafts_of(tag, full))
            lang = self.language()
            self.send_cached_json(("play", ref, bundle["_builtAt"], tag, lang, full, calm, extra, saved, asset_version(bundle)),
                                  lambda: build_play_data(ref, bundle, tag, lang, full, calm, extra), cache="no-cache")
            return

        if path == "/api/countries":
            bundle, lang = build_ref_bundle(ref, commit_key), self.language()
            self.send_cached_json(("countries", ref, bundle["_builtAt"], lang), lambda: ready_countries(ref, bundle, lang), cache="no-cache")
            return

        if path == "/api/map":
            info = map_info(ref, build_ref_bundle(ref, commit_key), self.language())
            if not info["v"]:
                self.send_json(404, {"error": "No map"})
                return
            self.send_cached_json(("map", info["v"]), lambda: info, cache=FOREVER if qs.get("v", [""])[0] == info["v"] else "private, no-cache")
            return

        if path == "/api/map/picture":
            # The name of the file is its version: once it is packed nothing has to be looked up.
            version = qs.get("v", [""])[0]
            ready = picture_file(version) if re.fullmatch(r"[0-9a-f]{20}", version) else None
            if not (ready and ready.is_file()):
                ready = make_picture(ref, build_ref_bundle(ref, commit_key))
            if not ready:
                self.send_json(404, {"error": "No picture"})
                return
            self.send_file(ready, "application/gzip", FOREVER if ready == picture_file(version) or ready == WORLD_ROOT / READY_MAP else "private, no-cache")
            return

        if path == "/api/sound":
            self.send_sound(ref, qs.get("p", [""])[0])
            return

        if path == "/api/gfx":
            self.send_texture(ref, qs.get("p", [""])[0])
            return

        if path == "/api/icons":
            bundle = build_ref_bundle(ref, commit_key)
            built_at = bundle.get("_builtAt", 0.0)
            draft_sig = asset_version(bundle)
            ck = ("icons", ref, commit_key, built_at, draft_sig)
            def _build_icons():
                all_icons = sorted(set(bundle["goalIcons"]) | set(list_draft_icons().keys()))
                return {"source": ref_source, "ref": ref, "icons": all_icons}
            self.send_cached_json(ck, _build_icons, cache="no-store")
            return

        m_icon = re.match(r"^/api/icon/([A-Za-z0-9_]+)\.png$", path)
        if m_icon:
            sprite = m_icon.group(1)
            want_webp = _HAS_PIL and "image/webp" in (self.headers.get("Accept") or "").lower()
            fmt = "webp" if want_webp else "png"
            out_ctype = "image/webp" if want_webp else "image/png"
            bundle = build_ref_bundle(ref, commit_key)
            versioned = sprite in bundle["spriteMap"] or sprite in list_draft_icons()
            cache_hdr = self.image_cache(qs, bundle if versioned else None)
            ck = (commit_key, "icon", sprite, fmt)
            with _LOCK:
                cached = _PNG_CACHE.get(ck) if ref != "WORKTREE" else None
            if cached is not None:
                self.send_bytes(200, out_ctype, cached, cache=cache_hdr)
                return
            draft_p = list_draft_icons().get(sprite)
            if draft_p is not None:
                st = draft_p.stat()
                ext = draft_p.suffix.lower()
                if ext == ".dds":
                    base_ck = ("DRAFT_ICON", str(draft_p), st.st_mtime_ns, st.st_size)
                    mem_ck = base_ck + (fmt,)
                    with _LOCK:
                        cached = _PNG_CACHE.get(mem_ck)
                    if cached is not None:
                        self.send_bytes(200, out_ctype, cached, cache=cache_hdr)
                        return
                    dp = _disk_cache_path(base_ck, fmt)
                    if dp.is_file():
                        data = dp.read_bytes()
                        with _LOCK:
                            _PNG_CACHE[mem_ck] = data
                        self.send_bytes(200, out_ctype, data, cache=cache_hdr)
                        return
                    decoded = dds_bytes_to_rgba(draft_p.read_bytes())
                    if not decoded:
                        self.send_bytes(415, "text/plain", b"Unsupported DDS format")
                        return
                    ctype, out_bytes = encode_icon_with_cache(base_ck, *decoded, want_webp=want_webp)
                    self.send_bytes(200, ctype, out_bytes, cache=cache_hdr)
                    return
                ctype = _DRAFT_ICON_MIME.get(ext, "image/png")
                src_ck = ("DRAFT_ICON", str(draft_p), st.st_mtime_ns, st.st_size, ext)
                with _LOCK:
                    cached = _PNG_CACHE.get(src_ck)
                if cached is not None:
                    self.send_bytes(200, ctype, cached, cache=cache_hdr)
                    return
                out_bytes = draft_p.read_bytes()
                with _LOCK:
                    if len(_PNG_CACHE) > 2500:
                        _PNG_CACHE.clear()
                    _PNG_CACHE[src_ck] = out_bytes
                self.send_bytes(200, ctype, out_bytes, cache=cache_hdr)
                return
            found = find_sprite_across_refs(sprite, ref, commit_key, ref_source, allow_any=allow_any)
            if not found and sprite in game_sprites():
                self.send_texture(ref, game_sprites()[sprite])
                return
            if not found:
                self.send_bytes(404, "text/plain", b"Not found")
                return
            src_ref, src_commit, rel_tex = found
            if src_ref == "WORKTREE":
                disk_p = (MOD_ROOT / rel_tex.replace("\\", "/").lstrip("/")).resolve()
                if not disk_p.is_file():
                    self.send_bytes(404, "text/plain", b"Missing texture")
                    return
                st = disk_p.stat()
                base_ck = ("WORKTREE", rel_tex, st.st_mtime_ns, st.st_size)
            else:
                base_ck = (src_commit, "icon", sprite)
            mem_ck = base_ck + (fmt,)
            with _LOCK:
                cached = _PNG_CACHE.get(mem_ck)
            if cached is not None:
                self.send_bytes(200, out_ctype, cached, cache=cache_hdr)
                return
            dp = _disk_cache_path(base_ck, fmt)
            if dp.is_file():
                data = dp.read_bytes()
                with _LOCK:
                    _PNG_CACHE[mem_ck] = data
                self.send_bytes(200, out_ctype, data, cache=cache_hdr)
                return
            raw_dds = read_ref_bytes(src_ref, rel_tex)
            if not raw_dds:
                self.send_bytes(404, "text/plain", b"Missing texture")
                return
            decoded = dds_bytes_to_rgba(raw_dds)
            if not decoded:
                self.send_bytes(415, "text/plain", b"Unsupported DDS format")
                return
            ctype, out_bytes = encode_icon_with_cache(base_ck, *decoded, want_webp=want_webp)
            self.send_bytes(200, ctype, out_bytes, cache=cache_hdr)
            return

        m_leader = re.match(r"^/api/leader/(" + TAG_PATTERN + r")\.png$", path)
        if m_leader:
            tag = m_leader.group(1)
            bundle = build_ref_bundle(ref, commit_key)
            cache_hdr = self.image_cache(qs, bundle if tag in bundle["leaders"] else None)
            ck = (commit_key, "leader", tag)
            with _LOCK:
                cached = _PNG_CACHE.get(ck) if ref != "WORKTREE" else None
            if cached is not None:
                self.send_bytes(200, "image/png", cached, cache=cache_hdr)
                return
            found_l = find_leader_across_refs(tag, ref, commit_key, ref_source, allow_any=allow_any)
            if not found_l:
                self.send_bytes(404, "text/plain", b"Not found")
                return
            src_ref, src_commit, rel_path = found_l
            src_ck = (src_commit, "leader", tag)
            with _LOCK:
                cached = _PNG_CACHE.get(src_ck) if src_ref != "WORKTREE" else None
            if cached is not None:
                self.send_bytes(200, "image/png", cached, cache=cache_hdr)
                return
            raw_dds = read_ref_bytes(src_ref, rel_path)
            if not raw_dds:
                self.send_bytes(404, "text/plain", b"Missing portrait")
                return
            decoded = dds_bytes_to_rgba(raw_dds)
            if not decoded:
                self.send_bytes(415, "text/plain", b"Unsupported DDS")
                return
            w, h, rgba = decoded
            x0, y0, x1, y1 = leader_crop(tag)
            sz = 72
            out = bytearray(sz * sz * 4)
            cw, ch = x1 - x0, y1 - y0
            for yy in range(sz):
                fy = y0 + ((yy + 0.5) / sz) * ch
                for xx in range(sz):
                    fx = x0 + ((xx + 0.5) / sz) * cw
                    r, g, b, a = sample_bilinear(rgba, w, h, fx, fy)
                    do = (yy * sz + xx) * 4
                    out[do], out[do + 1], out[do + 2], out[do + 3] = r, g, b, a
            png = encode_png_rgba(sz, sz, out)
            if src_ref != "WORKTREE":
                with _LOCK:
                    _PNG_CACHE[src_ck] = png
            self.send_bytes(200, "image/png", png, cache=cache_hdr)
            return

        self.send_bytes(404, "text/plain", b"Not found")

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        authed, _ = self.is_authorized(parsed)
        if not authed:
            self.send_json(401, {"error": "Unauthorized"})
            return
        path = parsed.path

        if path == "/api/icons/upload":
            payload = self.read_json(5 * 1024 * 1024)
            if payload is not None:
                self.upload_icon(payload)
            return

        if path == "/api/event_pics/upload":
            payload = self.read_json(7 * 1024 * 1024)
            if payload is not None:
                self.upload_event_pic(payload)
            return

        if path == "/api/favorites":
            payload = self.read_json(256 * 1024)
            if payload is None:
                return
            favs = payload.get("favorites")
            if not isinstance(favs, list):
                self.send_json(400, {"error": "Invalid payload"})
                return
            self.send_json(200, {"ok": True, "favorites": save_favorites(favs)})
            return

        if path == "/api/parse_focus":
            payload = self.read_json(MAX_DRAFT_BYTES)
            if payload is None:
                return
            ref = str(payload.get("ref") or "WORKTREE")
            ok, commit_key, _src = validate_ref(ref)
            bundle = build_ref_bundle(ref, commit_key) if ok else {"loc": {}, "spriteMap": {}}
            focuses, head = parse_focus_tree_text(str(payload.get("text") or ""), bundle["loc"], bundle["spriteMap"])
            self.send_json(200, {"ok": True, "focuses": focuses, "head": head})
            return

        m_snap_post = re.match(r"^/api/(drafts|event_drafts|scenarios)/(" + TAG_PATTERN + r")/snapshots$", path)
        if m_snap_post:
            payload = self.read_json(MAX_DRAFT_BYTES)
            if payload is None:
                return
            kind, tag = m_snap_post.groups()
            folder, snap_folder = self.doc_folders(kind)
            draft_obj = payload.get("draft")
            if not isinstance(draft_obj, dict):
                draft_obj, _ver = read_doc(folder / f"{tag}.json")
            if not isinstance(draft_obj, dict):
                self.send_json(404, {"error": "Draft not found"})
                return
            label = str(payload.get("label") or time.strftime("%Y-%m-%d %H:%M:%S")).strip()[:60]
            snap_id = save_snapshot(snap_folder + tag, draft_obj, label, auto=bool(payload.get("auto")))
            self.send_json(200, {"ok": True, "id": snap_id, "label": label, "nodeCount": doc_size(draft_obj)})
            return

        m_snap_res = re.match(r"^/api/(drafts|event_drafts|scenarios)/(" + TAG_PATTERN + r")/snapshots/restore$", path)
        if m_snap_res:
            payload = self.read_json(64 * 1024)
            if payload is None:
                return
            kind, tag = m_snap_res.groups()
            folder, snap_folder = self.doc_folders(kind)
            snap_id = str(payload.get("id", ""))
            sp = SNAPSHOTS_DIR / (snap_folder + tag) / f"{snap_id}.json"
            if not re.fullmatch(r"[0-9]+(-auto)?", snap_id) or not sp.is_file():
                self.send_json(404, {"error": "Snapshot not found"})
                return
            try:
                snap = json.loads(sp.read_text(encoding="utf-8-sig"))
            except ValueError:
                snap = None
            draft_obj = snap.get("draft") if isinstance(snap, dict) else None
            if not isinstance(draft_obj, dict):
                self.send_json(400, {"error": "Corrupt snapshot"})
                return
            draft_obj["updatedAt"] = int(time.time() * 1000)
            dest = folder / f"{tag}.json"
            _cur, version = read_doc(dest)
            result = save_doc(dest, draft_obj, version, backup_as=snap_folder + tag)
            if not result["ok"]:
                self.fail(409, "Taslak bu sırada değişti, tekrar dene")
                return
            self.send_json(200, {"ok": True, "tag": tag, "draft": draft_obj, "version": result["version"]})
            return

        if path == "/api/export/write":
            payload = self.read_json(MAX_DRAFT_BYTES)
            if payload is None:
                return
            tag = str(payload.get("tag", "")).upper()
            if not re.fullmatch(TAG_PATTERN, tag):
                self.send_json(400, {"error": "Invalid 3-letter TAG"})
                return
            loc_yml = str(payload.get("locYml", "")).lstrip("\ufeff")
            edir = EXPORTS_DIR / tag
            try:
                write_atomic(edir / f"{tag}_focus.txt", str(payload.get("focusTxt", "")).encode("utf-8", errors="replace"))
                # HOI4 only reads localisation files that start with a UTF-8 BOM.
                write_atomic(edir / f"{tag}_l_english.yml", b"\xef\xbb\xbf" + loc_yml.encode("utf-8", errors="replace"))
            except OSError as exc:
                self.fail(500, "Dosya yazılamadı: {0}", exc.strerror)
                return
            self.send_json(200, {"ok": True, "written": [
                f"exports/{tag}/{tag}_focus.txt", f"exports/{tag}/{tag}_l_english.yml",
            ]})
            return

        if path.startswith("/api/link/") or path == "/api/update":
            payload = self.read_json(16 * 1024)
            if payload is not None:
                try:
                    self.change_link(path.rpartition("/")[2], payload)
                except github.Trouble as exc:
                    self.fail(400, exc.text, *exc.fill)
            return

        if path == "/api/sync":
            linked = link_in_use()
            if linked:
                try:
                    LINK.update()
                    mod_files_changed()
                    rc, out, err = 0, b"", ""
                except github.Trouble as exc:
                    rc, out, err = 1, b"", tr(self.language(), exc.text, *exc.fill)
            else:
                rc, out, err = run_git_bytes(["fetch", "--all", "--prune"])
            with _LOCK:
                for k in [k for k in _TREE_CACHE if linked or k[0].startswith("origin/")]:  # a copy's files changed too
                    _TREE_CACHE.pop(k, None)
                _PNG_CACHE.clear()
                _JSON_RESP_CACHE.clear()
            sources = list_source_refs(force=True)
            self.send_json(200 if rc == 0 else 500, {
                "ok": rc == 0,
                "output": (out.decode("utf-8", errors="replace") + "\n" + err).strip(),
                **({"error": err} if rc and linked else {}),
                "github": sources["github"],
                "local": sources["local"],
                "branches": sources["github"] + sources["local"],
            }, cache="no-store")
            return

        if path == "/api/local/refresh":
            list_draft_icons(force=True)
            list_event_pics(force=True)
            with _LOCK:
                for k in [k for k in _TREE_CACHE if k[0] == "WORKTREE" or k[0].startswith("local/")]:
                    _TREE_CACHE.pop(k, None)
                _PNG_CACHE.clear()
                _JSON_RESP_CACHE.clear()
            sources = list_source_refs(force=True)
            self.send_json(200, {
                "ok": True,
                "github": sources["github"],
                "local": sources["local"],
                "branches": sources["github"] + sources["local"],
            }, cache="no-store")
            return

        self.send_json(404, {"error": "Not found"})

    def send_link(self) -> None:
        """Where the mod comes from. The key is never sent, only whether there is one."""
        state = LINK.state()
        # A copy counts as connected only once it is the mod that is open.
        state.update(connected=bool(state.get("connected")) and link_in_use(), git=shutil.which(github.git_program()) is not None)
        if LINK.error and not LINK.job:
            state["error"] = tr(self.language(), LINK.error.text, *LINK.error.fill)
        self.send_json(200, state, cache="no-store")

    def send_update(self, force: bool = False) -> None:
        """Is there a newer studio? `updateCheck: false` in the config means: do not ask GitHub by yourself."""
        about: dict = {"last": UPDATES.last()}
        if not force and CONFIG.get("updateCheck", True) is False:
            self.send_json(200, {**about, "off": True}, cache="no-store")
            return
        try:
            about.update(UPDATES.state(force))
        except github.Trouble as exc:
            about["error"] = tr(self.language(), exc.text, *exc.fill)
        self.send_json(200, about, cache="no-store")

    def change_link(self, what: str, payload: dict) -> None:
        """What the page's window for GitHub and updates asks for."""
        if what == "connect":
            if LINK.job:
                raise github.Trouble("Bir indirme zaten sürüyor")
            repo, branch = github.parse_repo(str(payload.get("repo") or ""))
            LINK.job, LINK.error = {"percent": 0}, None
            threading.Thread(target=connect_mod, daemon=True,
                             args=(repo, str(payload.get("branch") or branch or ""), str(payload.get("key") or ""), payload.get("auto") is not False)).start()
            self.send_json(202, {"ok": True})
        elif what == "auto" and LINK.repo:
            LINK.settings = {**LINK.settings, "auto": payload.get("auto") is not False}
            save_config("modRepo", LINK.settings)
            self.send_json(200, {"ok": True})
        elif what == "forget":
            LINK.forget()
            save_config("modRepo", None)
            use_mod(mod_without_link())
            self.send_json(200, {"ok": True})
        elif what == "update":
            found = UPDATES.install()
            restarts = bool(os.environ.get("STUDIO_LAUNCHER"))
            self.send_json(200, {"ok": True, "to": found["new"], "restart": restarts})
            if restarts:
                restart_soon(self.server)
        else:
            self.send_json(404, {"error": "Not found"})

    @staticmethod
    def doc_folders(kind: str) -> tuple[Path, str]:
        """(folder with the drafts, prefix of their snapshot folder)"""
        return {"drafts": (DRAFTS_DIR, ""), "event_drafts": (EVENT_DRAFTS_DIR, "events/"), "scenarios": (SCENARIOS_DIR, "scenarios/")}[kind]

    def decode_upload(self, payload: dict, max_bytes: int) -> tuple[bytes, str] | None:
        ext = str(payload.get("ext") or ".png").lower()
        ext = ext if ext.startswith(".") else "." + ext
        if ext not in _DRAFT_ICON_MIME:
            self.fail(400, "Desteklenmeyen biçim: {0}", ext)
            return None
        data = str(payload.get("data") or "")
        if data.startswith("data:") and "," in data:
            data = data.split(",", 1)[1]
        try:
            raw = base64.b64decode(data, validate=True)
        except ValueError:
            raw = b""
        if not 0 < len(raw) <= max_bytes:
            self.fail(400, "Görsel boş, bozuk veya {0} MB'den büyük", max_bytes // (1024 * 1024))
            return None
        if ext == ".dds" and dds_bytes_to_rgba(raw) is None:
            self.fail(415, "Desteklenmeyen DDS biçimi (24/32 bit, DXT1, DXT3 veya DXT5 gerekli)")
            return None
        return raw, ext

    @staticmethod
    def store_upload(folder: Path, name: object, fallback: str, ext: str, raw: bytes) -> str:
        """Write an upload under a free name; returns its sprite name."""
        stem = re.sub(r"[^A-Za-z0-9_]+", "_", Path(str(name or fallback)).stem).strip("_")[:64] or fallback
        folder.mkdir(parents=True, exist_ok=True)
        if any(folder.glob(f"{stem}.*")):
            stem = f"{stem}_{int(time.time() * 1000)}"
        write_atomic(folder / f"{stem}{ext}", raw)
        return stem if stem.startswith("GFX_") else f"GFX_{stem}"

    def upload_icon(self, payload: dict) -> None:
        decoded = self.decode_upload(payload, 3 * 1024 * 1024)
        if decoded is None:
            return
        raw, ext = decoded
        convert_dds = bool(payload.get("convertDds")) and ext != ".dds"
        if convert_dds:
            if not _HAS_PIL:
                self.fail(415, "DDS'e çevirmek için sunucuda Pillow gerekli (pip install pillow)")
                return
            try:
                dds = image_bytes_to_dds_100x88(raw)
            except Exception:  # Pillow raises many types for a damaged or oversized image
                dds = None
            if dds is None:
                self.fail(400, "Görsel okunamadı (dosya bozuk olabilir)")
                return
            raw, ext = dds, ".dds"
        sprite = self.store_upload(DRAFT_ICONS_DIR / "uploads", payload.get("name"), "custom_icon", ext, raw)
        icons = list_draft_icons(force=True)
        with _LOCK:
            _JSON_RESP_CACHE.clear()
        self.send_json(200, {"ok": True, "sprite": sprite, "convertedDds": convert_dds,
                             "draftIcons": sorted(icons), "draftSig": _DRAFT_ICONS_SIG})

    def upload_event_pic(self, payload: dict) -> None:
        decoded = self.decode_upload(payload, 5 * 1024 * 1024)
        if decoded is None:
            return
        raw, ext = decoded
        if _HAS_PIL and ext != ".dds":
            # Shrink phone photos to compact WebP (at most 640 px wide).
            try:
                img = _PIL_Image.open(io.BytesIO(raw)).convert("RGBA")
                if img.width > 640:
                    img = img.resize((640, max(1, round(img.height * 640 / img.width))), _PIL_Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                img.save(buf, format="WEBP", quality=82, method=4)
            except Exception:
                self.fail(400, "Görsel okunamadı (dosya bozuk olabilir)")
                return
            raw, ext = buf.getvalue(), ".webp"
        sprite = self.store_upload(EVENT_PICS_DIR, payload.get("name"), "event_pic", ext, raw)
        list_event_pics(force=True)
        with _LOCK:
            _JSON_RESP_CACHE.clear()
        self.send_json(200, {"ok": True, "sprite": sprite, "url": f"/api/event_pic/{sprite}.png"})

    def do_PUT(self):
        parsed = urllib.parse.urlparse(self.path)
        authed, _ = self.is_authorized(parsed)
        if not authed:
            self.send_json(401, {"error": "Unauthorized"})
            return
        m = re.match(r"^/api/(drafts|event_drafts|scenarios)/(" + TAG_PATTERN + r")$", parsed.path)
        if not m:
            self.send_json(404, {"error": "Not found"})
            return
        kind, tag = m.groups()
        data = self.read_json(MAX_DRAFT_BYTES)
        if data is None:
            return
        if not isinstance(data.get({"drafts": "nodes", "event_drafts": "events", "scenarios": "tests"}[kind]), list):
            self.send_json(400, {"error": "Invalid draft"})
            return
        if not data.get("updatedAt"):
            data["updatedAt"] = int(time.time() * 1000)
        folder, snap_folder = self.doc_folders(kind)
        backup = snap_folder + tag if self.headers.get("X-Backup-Current") else None
        try:
            result = save_doc(folder / f"{tag}.json", data, self.headers.get("X-Base-Version"), backup)
        except OSError as exc:
            self.fail(500, "Taslak diske yazılamadı: {0}", exc.strerror)
            return
        if result["ok"]:
            self.send_json(200, {"ok": True, "tag": tag, "version": result["version"], "updatedAt": data["updatedAt"]})
        else:
            self.fail(409, "Taslak başka bir yerde değişti", version=result["version"], doc=result["doc"])


def detect_lan_ips() -> list[tuple[str, str]]:
    if os.name != "nt":
        return []
    try:
        res = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { \"$($_.InterfaceAlias)|$($_.IPAddress)\" }",
            ],
            capture_output=True,
            text=True,
            timeout=4,
            check=False,
        )
        out = []
        for line in res.stdout.splitlines():
            if "|" in line:
                a, ip = line.split("|", 1)
                out.append((a.strip(), ip.strip()))
        return out
    except Exception:
        return []


def _warm_ref_icons_batch(ref: str, commit_key: str):
    """Batch-read all goal DDS icons for a git ref via a single `git cat-file --batch` pipe (WebP + disk cache)."""
    try:
        bundle = build_ref_bundle(ref, commit_key)
        git_rev = git_rev_for_ref(ref)
        want_webp = _HAS_PIL
        fmt = "webp" if want_webp else "png"
        needed: list[tuple[str, str]] = []
        sprite_map = bundle["spriteMap"]
        for sp in bundle["goalIcons"]:
            rel_tex = sprite_map.get(sp)
            if rel_tex:
                needed.append((sp, rel_tex.replace("\\", "/").lstrip("/")))
        if not needed:
            return
        if ref == "WORKTREE":
            loaded = 0
            for sp, rel_tex in needed:
                disk_p = MOD_ROOT / rel_tex
                if not disk_p.is_file():
                    continue
                st = disk_p.stat()
                base_ck = ("WORKTREE", rel_tex, st.st_mtime_ns, st.st_size)
                dp = _disk_cache_path(base_ck, fmt)
                if dp.is_file():
                    with _LOCK:
                        _PNG_CACHE[base_ck + (fmt,)] = dp.read_bytes()
                    loaded += 1
                    continue
                decoded = dds_bytes_to_rgba(disk_p.read_bytes())
                if not decoded:
                    continue
                encode_icon_with_cache(base_ck, *decoded, want_webp=want_webp)
                loaded += 1
            print(f"Pre-warmed {loaded} WORKTREE icon(s) ({fmt.upper()}, RAM+disk cache).")
            sys.stdout.flush()
            return
        missing_for_git = []
        reused = 0
        for sp, rel in needed:
            base_ck = (commit_key, "icon", sp)
            dp = _disk_cache_path(base_ck, fmt)
            if dp.is_file():
                with _LOCK:
                    _PNG_CACHE[base_ck + (fmt,)] = dp.read_bytes()
                reused += 1
            else:
                missing_for_git.append((sp, rel))
        if not missing_for_git:
            print(f"Pre-warmed {reused} icon(s) for {ref} from disk cache ({fmt.upper()}).")
            sys.stdout.flush()
            return
        inp = "".join(f"{git_rev}:{rel}\n" for _, rel in missing_for_git).encode("utf-8")
        rc, buf, _ = run_git_bytes(["cat-file", "--batch"], stdin=inp)
        if rc != 0:
            return
        pos = 0
        loaded = 0
        for sp, _rel in missing_for_git:
            nl = buf.find(b"\n", pos)
            if nl == -1:
                break
            hdr = buf[pos:nl].decode("utf-8", errors="replace").split()
            pos = nl + 1
            if len(hdr) < 3 or hdr[1] == "missing":
                continue
            size = int(hdr[2])
            data = buf[pos : pos + size]
            pos += size + 1
            if hdr[1] != "blob":
                continue
            decoded = dds_bytes_to_rgba(data)
            if not decoded:
                continue
            encode_icon_with_cache((commit_key, "icon", sp), *decoded, want_webp=want_webp)
            loaded += 1
        print(f"Pre-warmed {reused + loaded} icon(s) for {ref} ({fmt.upper()}, {reused} disk-hit, {loaded} encoded).")
        sys.stdout.flush()
    except Exception:
        pass


def _warm_draft_icons_cache():
    """Pre-decode draft, WORKTREE and default branch icons into RAM+disk WebP cache."""
    try:
        icons = list_draft_icons(force=True)
        want_webp = _HAS_PIL
        fmt = "webp" if want_webp else "png"
        loaded = 0
        for p in icons.values():
            st = p.stat()
            ext = p.suffix.lower()
            if ext == ".dds":
                base_ck = ("DRAFT_ICON", str(p), st.st_mtime_ns, st.st_size)
                dp = _disk_cache_path(base_ck, fmt)
                if dp.is_file():
                    with _LOCK:
                        _PNG_CACHE[base_ck + (fmt,)] = dp.read_bytes()
                    loaded += 1
                    continue
                decoded = dds_bytes_to_rgba(p.read_bytes())
                if not decoded:
                    continue
                encode_icon_with_cache(base_ck, *decoded, want_webp=want_webp)
            else:
                src_ck = ("DRAFT_ICON", str(p), st.st_mtime_ns, st.st_size, ext)
                with _LOCK:
                    _PNG_CACHE[src_ck] = p.read_bytes()
            loaded += 1
        print(f"Pre-warmed {loaded} draft icon(s) ({fmt.upper()}, RAM+disk cache).")
        sys.stdout.flush()
        play_library("WORKTREE", build_ref_bundle("WORKTREE", "WORKTREE"))  # the play tab then opens at once
        _warm_ref_icons_batch("WORKTREE", "WORKTREE")
        sources = list_source_refs()
        for item in sources["github"][:1]:  # the default branch comes first
            _warm_ref_icons_batch(item["ref"], item["commit"])
    except Exception:
        pass


def hoi4_user_folders() -> list[Path]:
    """Where the game keeps the player's own mods."""
    docs = [Path.home() / "Documents", Path.home() / ".local" / "share"]
    if sys.platform == "win32":
        import ctypes
        buf = ctypes.create_unicode_buffer(260)
        if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf) == 0:  # Documents may be moved
            docs.insert(0, Path(buf.value))
    folders = [d / "Paradox Interactive" / "Hearts of Iron IV" for d in docs]
    return [f for f in dict.fromkeys(folders) if (f / "mod").is_dir()]


def find_mods() -> list[tuple[str, Path]]:
    """(name, folder) of every installed mod, the player's own ones first."""
    found: dict[Path, str] = {}
    for user in hoi4_user_folders():
        for desc in sorted((user / "mod").glob("*.mod"), key=lambda p: (p.name.startswith("ugc_"), p.name.lower())):
            text = desc.read_text(encoding="utf-8-sig", errors="replace")
            path = re.search(r'^\s*path\s*=\s*"([^"]+)"', text, re.M)
            name = re.search(r'^\s*name\s*=\s*"([^"]+)"', text, re.M)
            folder = user / path[1] if path else None  # an absolute path replaces the first part
            if folder and folder.is_dir():
                found.setdefault(folder.resolve(), name[1] if name else desc.stem)
        for folder in sorted((user / "mod").iterdir()):
            if (folder / "common").is_dir():
                found.setdefault(folder.resolve(), folder.name)
    return [(name, folder) for folder, name in found.items()]


def ask_for_mod() -> Path | tuple[str, str | None] | None:
    """Let the person at the terminal choose a mod by number, by path or by its address on GitHub."""
    mods = find_mods()
    print(say("Hangi modu düzenlemek istiyorsun?"))
    for i, (name, folder) in enumerate(mods, 1):
        print(f"  {i}) {name}  [{folder}]")
    print(say("  0) Modsuz: stüdyonun hazır dünyasında oyna"))
    print(say("  Numarasını, mod klasörünün yolunu veya GitHub adresini yaz. Örnek modu denemek için Enter'a bas."))
    while True:
        try:
            answer = input("> ").strip().strip('"')
        except (EOFError, KeyboardInterrupt):
            return None
        if not answer:
            return STUDIO_DIR / "examples" / "demo_mod"
        if answer == "0":
            return NO_MOD
        if "github.com" in answer:
            try:
                return github.parse_repo(answer)
            except github.Trouble as exc:
                print(say(exc.text, *exc.fill))
                continue
        if answer.isdigit() and 1 <= int(answer) <= len(mods):
            return mods[int(answer) - 1][1]
        if not answer.isdigit() and Path(answer).is_dir():
            return Path(answer).resolve()
        print(say("Mod klasörü bulunamadı: {0}", answer))


def prove_start(host: str, port: int) -> None:
    """After an update: once the new version answers, launch.py need not bring the old one back."""
    if not UPDATES.pending():
        return
    host = "127.0.0.1" if host in ("", "0.0.0.0", "::") else host
    for _ in range(50):
        try:
            con = http.client.HTTPConnection(host, port, timeout=30)
            con.request("GET", "/", headers={"X-Studio-Token": STUDIO_TOKEN})
            res = con.getresponse()
            page = res.read()
            con.close()
            if res.status == 200 and b"</html>" in page:
                UPDATES.settle()
                return
        except OSError:
            pass
        time.sleep(0.2)


def main():
    global CONFIG, CONFIG_PATH, OS_LANG, OPEN_DOOR
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    OS_LANG = os_language()
    parser = argparse.ArgumentParser(description=say("HOI4 Focus Studio sunucusu"))
    parser.add_argument("--mod", help=say("HOI4 mod klasörü (config.json içindeki modPath yerine)"))
    parser.add_argument("--mod-repo", help=say("Modun GitHub adresi; indirilir ve güncel tutulur"))
    parser.add_argument("--mod-branch", help=say("O deponun dalı (varsayılan: ana dal)"))
    parser.add_argument("--no-mod", action="store_true", help=say("Mod olmadan başla: yalnızca hazır dünyada oyna"))
    parser.add_argument("--config", default=str(STUDIO_DIR / "config.json"), help=say("Ayar dosyası"))
    parser.add_argument("--data", help=say("Taslak klasörü (varsayılan: drafts)"))
    parser.add_argument("--host", help=say("Dinlenecek adres (varsayılan: 127.0.0.1; yerel ağ için 0.0.0.0)"))
    parser.add_argument("--port", type=int, help=say("Port (varsayılan: 8765)"))
    parser.add_argument("--open", action="store_true", help=say("Açılınca tarayıcıda göster"))
    parser.add_argument("--cache", help=argparse.SUPPRESS)  # for the notebook: decoded pictures, when the drafts are on a slow disk
    parser.add_argument("--no-key", action="store_true", help=argparse.SUPPRESS)  # for the notebook: see OPEN_DOOR
    args = parser.parse_args()

    config_path = CONFIG_PATH = Path(args.config).resolve()
    config = CONFIG = load_config(config_path)
    host = args.host or str(config.get("host") or "127.0.0.1")
    if args.no_key and host != "127.0.0.1":
        parser.error("--no-key needs --host 127.0.0.1")
    OPEN_DOOR = args.no_key
    demo = STUDIO_DIR / "examples" / "demo_mod"
    link = config.get("modRepo")
    link = link if isinstance(link, dict) and link.get("repo") else None
    fetch: tuple[str, str] | None = None  # the repository and branch to connect once the server runs
    # A relative path on the command line is relative to the shell, one in the file to the file.
    if args.no_mod:
        mod_root = NO_MOD
    elif args.mod:
        mod_root = Path(args.mod).resolve()
    elif args.mod_repo or link:
        try:
            repo, branch = github.parse_repo(args.mod_repo or link["repo"])
        except github.Trouble as exc:
            print(say(exc.text, *exc.fill), file=sys.stderr)
            raise SystemExit(2) from None
        same = link is not None and str(link["repo"]).lower() == repo.lower()
        branch = args.mod_branch or branch or (str(link.get("branch") or "") if same else "")
        LINK.settings = {**link, "repo": repo} if same else {}
        mod_root = NO_MOD
        if same and branch == link.get("branch") and LINK.ready():
            try:
                mod_root = LINK.mod_folder()
            except github.Trouble:
                pass
        if mod_root == NO_MOD:
            fetch = (repo, branch)
    elif config.get("modPath"):
        mod_root = (config_path.parent / str(config["modPath"])).resolve()
    else:
        mod_root = ask_for_mod() if sys.stdin and sys.stdin.isatty() else None
        if isinstance(mod_root, tuple):
            mod_root, fetch = NO_MOD, (mod_root[0], mod_root[1] or "")
        elif mod_root not in (None, NO_MOD, demo):  # the demo is not remembered, so that the question comes again
            config["modPath"] = mod_root.as_posix()
            write_atomic(config_path, (json.dumps(config, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
            print(say("Seçimin kaydedildi: {0}", config_path))
    if mod_root is None:
        print(say("Mod klasörü belirtilmedi.\n  Deneme : python server.py --mod examples/demo_mod\n"
                  "  Modsuz : python server.py --no-mod\n"
                  "  Kalıcı : config.json içine modPath yaz veya sunucuyu bir terminalde başlatıp listeden seç."),
              file=sys.stderr)
        raise SystemExit(2)
    data_dir = Path(args.data).resolve() if args.data else STUDIO_DIR / "drafts"
    if mod_root == NO_MOD:  # an empty folder takes the place of the mod
        mod_root = data_dir / NO_MOD_FOLDER
        mod_root.mkdir(parents=True, exist_ok=True)
    if not mod_root.is_dir():
        print(say("Mod klasörü bulunamadı: {0}", mod_root), file=sys.stderr)
        raise SystemExit(2)
    token_file = (data_dir if args.data else STUDIO_DIR) / ".studio_token"
    data_dir.mkdir(parents=True, exist_ok=True)
    configure(config, mod_root, data_dir, token_file, Path(args.cache).resolve() if args.cache else None)

    port = args.port or int(config.get("port") or 8765)
    try:
        srv = QuietThreadingHTTPServer((host, port), StudioHandler)
    except OSError as exc:
        print(say("Port {0} açılamadı: {1}\nStüdyo zaten açık olabilir. Başka bir port denemek için: --port {2}",
                  port, exc.strerror or exc, port + 1), file=sys.stderr)
        raise SystemExit(2) from None  # run_studio.cmd does not restart after this code
    link = f"http://127.0.0.1:{port}/" + ("" if OPEN_DOOR else f"?token={STUDIO_TOKEN}")
    print(f"=== {studio_title()} (Port {port}) ===")
    print(f"Mod    : {f'{github.GITHUB}/{fetch[0]}' if fetch else mod_root if mod_root.name != NO_MOD_FOLDER else '-'}")
    print(f"PC     : {link}")
    if host in ("0.0.0.0", "::"):
        for alias, ip in detect_lan_ips():
            print(f"Tablet : http://{ip}:{port}/?token={STUDIO_TOKEN}  ({alias})")
    else:
        print(say("Yerel ağdan erişim kapalı. Açmak için: --host 0.0.0.0"))
    if not OPEN_DOOR:
        print(say("Bu bağlantılar erişim anahtarını içerir; yalnızca güvendiğin kişilerle paylaş."))
    sys.stdout.flush()
    if fetch:
        LINK.job = {"percent": 0}
        threading.Thread(target=connect_mod, args=fetch, daemon=True).start()
    threading.Thread(target=LINK.keep_up, args=(mod_files_changed, lambda: connect_mod(LINK.repo, LINK.branch)), daemon=True).start()
    threading.Thread(target=prove_start, args=(host, port), daemon=True).start()
    threading.Thread(target=_warm_draft_icons_cache, daemon=True).start()
    if args.open and config.get("openBrowser", True):
        threading.Thread(target=webbrowser.open, args=(link,), daemon=True).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    if RESTARTING.is_set():
        raise SystemExit(RELINK_CODE if link_in_use() else RESTART_CODE)


if __name__ == "__main__":
    main()
