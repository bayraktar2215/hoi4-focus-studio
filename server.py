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
import gzip
import hashlib
import http.cookies
import json
import io
import math
import os
import re
import secrets
import struct
import subprocess
import sys
import textwrap
import threading
import time
import urllib.parse
import webbrowser
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    from PIL import Image as _PIL_Image
    _HAS_PIL = True
except Exception:
    _PIL_Image = None
    _HAS_PIL = False

STUDIO_DIR = Path(__file__).resolve().parent
APP_HTML = STUDIO_DIR / "app.html"
SW_JS = STUDIO_DIR / "sw.js"

# One draft can hold a whole tree plus the snapshot it is compared with.
MAX_DRAFT_BYTES = 16 * 1024 * 1024

# HOI4 country tags: a letter, then two letters or digits.
TAG_PATTERN = r"[A-Z][A-Z0-9]{2}"

CONFIG: dict = {}
MOD_ROOT = STUDIO_DIR
MOD_HAS_GIT = False
STUDIO_TOKEN = ""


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


def configure(config: dict, mod_root: Path, data_dir: Path, token_file: Path) -> None:
    """Point the server at a mod folder and a data folder. Must run before serving."""
    global CONFIG, MOD_ROOT, MOD_HAS_GIT, STUDIO_TOKEN
    global DRAFTS_DIR, DRAFT_ICONS_DIR, ICON_DISK_CACHE_DIR, SNAPSHOTS_DIR
    global EXPORTS_DIR, EVENT_DRAFTS_DIR, EVENT_PICS_DIR, FAVORITES_FILE
    CONFIG = config
    MOD_ROOT = mod_root
    MOD_HAS_GIT = is_git_root(mod_root)
    DRAFTS_DIR = data_dir
    DRAFT_ICONS_DIR = DRAFTS_DIR / "icons"
    ICON_DISK_CACHE_DIR = DRAFTS_DIR / ".icon_cache"
    SNAPSHOTS_DIR = DRAFTS_DIR / ".snapshots"
    EXPORTS_DIR = DRAFTS_DIR / "exports"
    EVENT_DRAFTS_DIR = DRAFTS_DIR / ".events"
    EVENT_PICS_DIR = DRAFTS_DIR / "event_pics"
    FAVORITES_FILE = DRAFTS_DIR / ".favorites.json"
    for folder in (
        DRAFTS_DIR, DRAFT_ICONS_DIR, ICON_DISK_CACHE_DIR, SNAPSHOTS_DIR,
        EXPORTS_DIR, EVENT_DRAFTS_DIR, EVENT_PICS_DIR,
    ):
        folder.mkdir(parents=True, exist_ok=True)
    STUDIO_TOKEN = get_or_create_token(token_file)


def client_config() -> dict:
    """The part of the config the browser needs (never the mod path or the token)."""
    keys = ("title", "countries", "defaultTag", "defaultDraftTag", "defaultEventTag",
            "iconFilters", "promptRules", "storageKey", "language", "localLabel")
    return {k: CONFIG[k] for k in keys if k in CONFIG}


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
    for ev_type, _op, blk, is_block in iter_entries(strip_comments(text)):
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


def is_git_root(folder: Path) -> bool:
    """False too for a subfolder of a repository, whose branches hold other paths than the mod's."""
    try:
        res = subprocess.run(["git", "rev-parse", "--show-prefix"], cwd=folder, capture_output=True, check=False)
    except FileNotFoundError:
        return False
    return res.returncode == 0 and not res.stdout.strip()


def run_git_bytes(args: list, stdin: bytes | None = None) -> tuple[int, bytes, str]:
    if not MOD_HAS_GIT:
        return 128, b"", "Mod klasörü bir git deposunun kökü değil"
    try:
        res = subprocess.run(["git"] + args, cwd=MOD_ROOT, input=stdin, capture_output=True, check=False)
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


def list_ref_files(ref: str, subdirs: list[str]) -> list[str]:
    if ref == "WORKTREE":
        files = []
        for sd in subdirs:
            base = MOD_ROOT / sd
            if base.is_dir():
                for p in base.rglob("*"):
                    if p.is_file():
                        files.append(str(p.relative_to(MOD_ROOT)).replace("\\", "/"))
        return sorted(files)
    git_rev = git_rev_for_ref(ref)
    rc, out, _ = run_git_bytes(["ls-tree", "-r", "--name-only", git_rev, "--"] + subdirs)
    if rc != 0:
        return []
    return sorted(line.strip() for line in out.decode("utf-8", errors="replace").splitlines() if line.strip())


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


def parse_yml_into(text: str, out: dict) -> None:
    for line in text.splitlines():
        m = re.match(r'^\s+([A-Za-z0-9_.-]+):\d*\s+"(.*)"\s*(?:#.*)?$', line)
        if m:
            out[m.group(1)] = m.group(2).replace("\\n", "\n").replace('\\"', '"')


def parse_gfx_sprites(text: str, sprite_map: dict) -> None:
    text = strip_comments(text)
    pat = re.compile(r"\b[Ss]priteType\s*=\s*\{")
    pos = 0
    while True:
        m = pat.search(text, pos)
        if not m:
            break
        start = m.end()
        depth = 1
        i = start
        while i < len(text) and depth > 0:
            if text[i] == "{":
                depth += 1
            elif text[i] == "}":
                depth -= 1
            i += 1
        blk = text[start : i - 1]
        pos = i
        nm = re.search(r'name\s*=\s*"([^"]+)"', blk)
        tf = re.search(r'texturefile\s*=\s*"([^"]+)"', blk, re.I)
        if nm and tf:
            sname = nm.group(1)
            tpath = tf.group(1).replace("\\", "/")
            if not sname.endswith("_shine"):
                sprite_map[sname] = tpath


def parse_focus_tree_text(text: str, loc: dict, sprite_map: dict) -> tuple[list[dict], str]:
    """Returns (focuses, head).

    Everything a focus contains is kept: known fields under their own name, the rest verbatim in
    `extra`, so that a tree can be exported again without losing effects. `head` is the
    focus_tree block without its focuses.
    """
    found: list[tuple[str, str]] = []  # (kind, body)
    head: list[str] = []
    heads_seen = 0
    kinds = ("focus", "shared_focus", "joint_focus")
    for key, _op, body, is_block in iter_entries(strip_comments(text)):
        if not is_block:
            continue
        if key == "focus_tree":
            heads_seen += 1
            for k2, op2, v2, b2 in iter_entries(body):
                if b2 and k2 in kinds:
                    found.append((k2, v2))
                elif heads_seen == 1:
                    head.append(raw_entry(k2, op2, v2, b2))
        elif key in kinds:
            found.append((key, body))

    items = []
    by_id = {}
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
        by_id[fid] = obj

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

    if items:
        min_x = min(it["x"] for it in items)
        min_y = min(it["y"] for it in items)
        sx = -min_x if min_x < 0 else 0
        sy = -min_y if min_y < 0 else 0
        for it in items:
            it["x"] += sx
            it["y"] += sy

    return items, "\n".join(head)


def _cached_bundle(ref: str, commit_key: str) -> dict | None:
    with _LOCK:
        cached = _TREE_CACHE.get((ref, commit_key))
    if cached and (ref != "WORKTREE" or (time.monotonic() - cached["_builtAt"]) < _WORKTREE_CACHE_TTL):
        return cached
    return None


def build_ref_bundle(ref: str, commit_key: str) -> dict:
    cached = _cached_bundle(ref, commit_key)
    if cached:
        return cached
    with _LOCK:
        build_lock = _BUILD_LOCKS.setdefault(ref, threading.Lock())
    with build_lock:  # one build per ref; requests that waited reuse its result
        return _cached_bundle(ref, commit_key) or _build_ref_bundle(ref, commit_key)


def read_localisation(ref: str) -> dict:
    loc = {}
    for yml in list_ref_files(ref, ["localisation/english"]):
        if yml.endswith(".yml"):
            raw = read_ref_bytes(ref, yml)
            if raw:
                parse_yml_into(raw.decode("utf-8-sig", errors="replace"), loc)
    return loc


def worktree_asset_signature(paths) -> str:
    """Changes whenever a texture on disk changes, so browsers can cache icons by this value."""
    h = hashlib.blake2b(digest_size=8)
    for rel in sorted({str(p).replace("\\", "/").lstrip("/") for p in paths}):
        try:
            st = (MOD_ROOT / rel).stat()
        except OSError:
            continue
        h.update(f"{rel}|{st.st_mtime_ns}|{st.st_size}\n".encode("utf-8"))
    return h.hexdigest()


def asset_version(bundle: dict) -> str:
    list_draft_icons()
    return f"{bundle['assetSig']}.{DECODER_VERSION}-{_DRAFT_ICONS_SIG}"


def tree_tag(stem: str, head: str) -> str:
    """The country of a focus file: from a name such as GER_focus, or else from the tree itself."""
    prefix = stem.split("_")[0]
    if re.fullmatch(TAG_PATTERN, prefix):
        return prefix
    m = re.search(r"\b(?:original_)?tag\s*=\s*(" + TAG_PATTERN + r")\b", head)
    return m.group(1) if m else stem[:3].upper()


def _build_ref_bundle(ref: str, commit_key: str) -> dict:
    loc = read_localisation(ref)

    sprite_map = {}
    for gfx in list_ref_files(ref, ["interface"]):
        if gfx.endswith(".gfx") and not gfx.endswith("_shine.gfx"):
            raw = read_ref_bytes(ref, gfx)
            if raw:
                parse_gfx_sprites(raw.decode("utf-8-sig", errors="replace"), sprite_map)

    leaders = {}
    for lp in list_ref_files(ref, ["gfx/leaders"]):
        if lp.lower().endswith(".dds"):
            parts = lp.split("/")
            # gfx/leaders/<TAG>/x.dds; the game also has folders such as gfx/leaders/Europe
            if len(parts) >= 4 and re.fullmatch(TAG_PATTERN, parts[2]):
                leaders[parts[2]] = lp

    trees = {}
    for fp in list_ref_files(ref, ["common/national_focus"]):
        if not fp.endswith(".txt"):
            continue
        raw = read_ref_bytes(ref, fp)
        if not raw:
            continue
        text = raw.decode("utf-8-sig", errors="replace")
        parsed, head = parse_focus_tree_text(text, loc, sprite_map)
        if not parsed:
            continue
        tag = tree_tag(Path(fp).stem, head)
        # Two files may belong to one country: the second is listed under its file name.
        key = tag if tag not in trees else Path(fp).stem
        trees[key] = {
            "tag": tag,
            "file": fp,
            "label": country_label(tag) if key == tag else key,
            "head": head,
            "focuses": parsed,
        }

    if ref == "WORKTREE":
        goal_icons = sorted(
            k for k, v in sprite_map.items()
            if "gfx/interface/goals/" in v.lower()
            and (MOD_ROOT / v.replace("\\", "/").lstrip("/")).is_file()
        )
    else:
        existing_goal_files = {p.lower() for p in list_ref_files(ref, ["gfx/interface/goals"])}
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
        "assetSig": (worktree_asset_signature([*sprite_map.values(), *leaders.values()])
                     if ref == "WORKTREE" else commit_key),
        "_builtAt": time.monotonic(),
    }
    with _LOCK:
        _TREE_CACHE[(ref, commit_key)] = bundle
    return bundle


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
            self.send_header(
                "Set-Cookie",
                f"studio_token={STUDIO_TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000",
            )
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
            self.send_header(
                "Set-Cookie",
                f"studio_token={STUDIO_TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000",
            )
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

        if path == "/api/event_drafts":
            docs, versions = load_all_docs(EVENT_DRAFTS_DIR)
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

        m_snap_get = re.match(r"^/api/(drafts|event_drafts)/(" + TAG_PATTERN + r")/snapshots$", path)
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
                    "trees": bundle["trees"],
                    "goalIcons": all_icons,
                    "leaders": sorted(bundle["leaders"].keys()),
                    "assetVersion": asset_version(bundle),
                }
            self.send_cached_json(ck, _build_trees, cache="no-store")
            return

        if path == "/api/events":
            bundle = build_ref_bundle(ref, commit_key)
            built_at = bundle.get("_builtAt", 0.0)
            def _build_events():
                loc = bundle["loc"]
                all_evs = []
                uploaded_pics = list_event_pics()
                sp_map = bundle["spriteMap"]
                for ef in list_ref_files(ref, ["events"]):
                    if not ef.endswith(".txt"):
                        continue
                    raw = read_ref_bytes(ref, ef)
                    if not raw:
                        continue
                    for ev in parse_events_text(raw.decode("utf-8-sig", errors="replace"), loc, ef):
                        pic = ev.get("picture") or ""
                        ev["hasPic"] = bool(pic and (pic in uploaded_pics or pic in sp_map))
                        all_evs.append(ev)
                return {
                    "source": ref_source,
                    "ref": ref,
                    "events": all_evs,
                    "uploadedPics": sorted(uploaded_pics.keys()),
                }
            self.send_cached_json(("events", ref, commit_key, built_at), _build_events, cache="no-store")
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

        m_snap_post = re.match(r"^/api/(drafts|event_drafts)/(" + TAG_PATTERN + r")/snapshots$", path)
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

        m_snap_res = re.match(r"^/api/(drafts|event_drafts)/(" + TAG_PATTERN + r")/snapshots/restore$", path)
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

        if path == "/api/sync":
            rc, out, err = run_git_bytes(["fetch", "--all", "--prune"])
            with _LOCK:
                for k in [k for k in _TREE_CACHE if k[0].startswith("origin/")]:
                    _TREE_CACHE.pop(k, None)
                _PNG_CACHE.clear()
                _JSON_RESP_CACHE.clear()
            sources = list_source_refs(force=True)
            self.send_json(200 if rc == 0 else 500, {
                "ok": rc == 0,
                "output": (out.decode("utf-8", errors="replace") + "\n" + err).strip(),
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

    @staticmethod
    def doc_folders(kind: str) -> tuple[Path, str]:
        """(folder with the drafts, prefix of their snapshot folder)"""
        return (DRAFTS_DIR, "") if kind == "drafts" else (EVENT_DRAFTS_DIR, "events/")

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
        m = re.match(r"^/api/(drafts|event_drafts)/(" + TAG_PATTERN + r")$", parsed.path)
        if not m:
            self.send_json(404, {"error": "Not found"})
            return
        kind, tag = m.groups()
        data = self.read_json(MAX_DRAFT_BYTES)
        if data is None:
            return
        if not isinstance(data.get("nodes" if kind == "drafts" else "events"), list):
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


def ask_for_mod() -> Path | None:
    """Let the person at the terminal choose a mod by number or by path."""
    mods = find_mods()
    print(say("Hangi modu düzenlemek istiyorsun?"))
    for i, (name, folder) in enumerate(mods, 1):
        print(f"  {i}) {name}  [{folder}]")
    print(say("  Numarasını veya mod klasörünün yolunu yaz. Örnek modu denemek için Enter'a bas."))
    while True:
        try:
            answer = input("> ").strip().strip('"')
        except (EOFError, KeyboardInterrupt):
            return None
        if not answer:
            return STUDIO_DIR / "examples" / "demo_mod"
        if answer.isdigit() and 1 <= int(answer) <= len(mods):
            return mods[int(answer) - 1][1]
        if not answer.isdigit() and Path(answer).is_dir():
            return Path(answer).resolve()
        print(say("Mod klasörü bulunamadı: {0}", answer))


def main():
    global CONFIG, OS_LANG
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    OS_LANG = os_language()
    parser = argparse.ArgumentParser(description=say("HOI4 Focus Studio sunucusu"))
    parser.add_argument("--mod", help=say("HOI4 mod klasörü (config.json içindeki modPath yerine)"))
    parser.add_argument("--config", default=str(STUDIO_DIR / "config.json"), help=say("Ayar dosyası"))
    parser.add_argument("--data", help=say("Taslak klasörü (varsayılan: drafts)"))
    parser.add_argument("--host", help=say("Dinlenecek adres (varsayılan: 127.0.0.1; yerel ağ için 0.0.0.0)"))
    parser.add_argument("--port", type=int, help=say("Port (varsayılan: 8765)"))
    parser.add_argument("--open", action="store_true", help=say("Açılınca tarayıcıda göster"))
    args = parser.parse_args()

    config_path = Path(args.config).resolve()
    config = CONFIG = load_config(config_path)
    demo = STUDIO_DIR / "examples" / "demo_mod"
    # A relative path on the command line is relative to the shell, one in the file to the file.
    if args.mod:
        mod_root = Path(args.mod).resolve()
    elif config.get("modPath"):
        mod_root = (config_path.parent / str(config["modPath"])).resolve()
    else:
        mod_root = ask_for_mod() if sys.stdin and sys.stdin.isatty() else None
        if mod_root and mod_root != demo:  # the demo is not remembered, so that the question comes again
            config["modPath"] = mod_root.as_posix()
            write_atomic(config_path, (json.dumps(config, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
            print(say("Seçimin kaydedildi: {0}", config_path))
    if mod_root is None:
        print(say("Mod klasörü belirtilmedi.\n  Deneme : python server.py --mod examples/demo_mod\n"
                  "  Kalıcı : config.json içine modPath yaz veya sunucuyu bir terminalde başlatıp listeden seç."),
              file=sys.stderr)
        raise SystemExit(2)
    if not mod_root.is_dir():
        print(say("Mod klasörü bulunamadı: {0}", mod_root), file=sys.stderr)
        raise SystemExit(2)
    data_dir = Path(args.data).resolve() if args.data else STUDIO_DIR / "drafts"
    token_file = (data_dir if args.data else STUDIO_DIR) / ".studio_token"
    data_dir.mkdir(parents=True, exist_ok=True)
    configure(config, mod_root, data_dir, token_file)

    host = args.host or str(config.get("host") or "127.0.0.1")
    port = args.port or int(config.get("port") or 8765)
    try:
        srv = QuietThreadingHTTPServer((host, port), StudioHandler)
    except OSError as exc:
        print(say("Port {0} açılamadı: {1}\nStüdyo zaten açık olabilir. Başka bir port denemek için: --port {2}",
                  port, exc.strerror or exc, port + 1), file=sys.stderr)
        raise SystemExit(2) from None  # run_studio.cmd does not restart after this code
    link = f"http://127.0.0.1:{port}/?token={STUDIO_TOKEN}"
    print(f"=== {studio_title()} (Port {port}) ===")
    print(f"Mod    : {mod_root}")
    print(f"PC     : {link}")
    if host in ("0.0.0.0", "::"):
        for alias, ip in detect_lan_ips():
            print(f"Tablet : http://{ip}:{port}/?token={STUDIO_TOKEN}  ({alias})")
    else:
        print(say("Yerel ağdan erişim kapalı. Açmak için: --host 0.0.0.0"))
    print(say("Bu bağlantılar erişim anahtarını içerir; yalnızca güvendiğin kişilerle paylaş."))
    sys.stdout.flush()
    threading.Thread(target=_warm_draft_icons_cache, daemon=True).start()
    if args.open and config.get("openBrowser", True):
        threading.Thread(target=webbrowser.open, args=(link,), daemon=True).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
