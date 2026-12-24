"""Reads the files of a mod and says what is wrong in them, with the file and the line.

Every file is read by itself (`read_script`, `read_loc`), which the server remembers until the file changes. Only the
last step (`check`) looks at all of them together, so after saving one file the answer comes at once."""
from __future__ import annotations

import difflib
import re
from collections import defaultdict

import modcode

TOKEN = re.compile(r'#[^\n]*|"(?:[^"\\\n]|\\.)*"|"|[{}]|[<>=!]=?|[^\s{}=<>!"#]+')
EVENT_KINDS = ("country_event", "news_event", "state_event", "unit_leader_event", "operative_leader_event")
FOCUS_KINDS = ("focus", "shared_focus", "joint_focus")

# Where a name stands that something else has to define: key -> kind. A block names it under one of the keys behind it.
NAMED = {
    **dict.fromkeys(EVENT_KINDS, ("event", ("id",))),
    **dict.fromkeys(("has_completed_focus", "complete_national_focus", "unlock_national_focus", "uncomplete_national_focus"), ("focus", ("focus",))),
    "focus_progress": ("focus", ("focus",)),
    **dict.fromkeys(("add_ideas", "remove_ideas", "has_idea"), ("idea", ("",))),
    "add_timed_idea": ("idea", ("idea",)), "modify_timed_idea": ("idea", ("idea",)),
    "swap_ideas": ("idea", ("add_idea", "remove_idea")),
    **dict.fromkeys(("activate_decision", "remove_decision", "has_decision", "activate_mission", "remove_mission", "has_active_mission", "unlock_decision_tooltip"), ("decision", ("decision",))),
    "activate_targeted_decision": ("decision", ("decision",)), "remove_targeted_decision": ("decision", ("decision",)),
    **dict.fromkeys(("recruit_character", "retire_character", "has_character"), ("character", ("character",))),
    "promote_character": ("character", ("character",)),
    "has_tech": ("tech", ("",)),
    "add_dynamic_modifier": ("dynamic", ("modifier",)), "remove_dynamic_modifier": ("dynamic", ("modifier",)), "has_dynamic_modifier": ("dynamic", ("modifier",)),
    "add_opinion_modifier": ("opinion", ("modifier",)), "remove_opinion_modifier": ("opinion", ("modifier",)), "reverse_add_opinion_modifier": ("opinion", ("modifier",)),
    "load_focus_tree": ("tree", ("tree",)),
    **dict.fromkeys(("complete_special_project", "is_special_project_completed", "is_special_project_being_researched"), ("project", ("project",))),
    **dict.fromkeys(("upgrade_intelligence_agency", "has_done_agency_upgrade"), ("upgrade", ("",))),
    **dict.fromkeys(("add_faction_goal", "remove_faction_goal", "complete_faction_goal"), ("goal", ("goal",))),
    "create_faction_from_template": ("template", ("template",)),
    **dict.fromkeys(("num_finished_operations", "is_preparing_operation", "is_running_operation", "has_finished_collecting_for_operation"), ("operation", ("operation",))),
    "operative_leader_operation": ("operation", ("",)),
    **dict.fromkeys(("has_operation_token", "add_operation_token", "remove_operation_token"), ("token", ("token",))),
}
# Folders whose blocks are things with a name, and which of their fields name others: field -> kind
LISTS = {
    "common/military_industrial_organization/organizations": ("org", {"include": "org"}),
    "common/military_industrial_organization/policies": ("policy", {}),
    "common/special_projects/specialization": ("spec", {}),
    "common/special_projects/prototype_rewards": ("reward", {}),
    "common/special_projects/projects": ("project", {"specialization": "spec", "special_project_parent": "project", "breakthrough_cost": "spec", "generic_prototype_rewards": "reward"}),
    "common/operations": ("operation", {"awarded_tokens": "token", "required_tokens": "token"}),
    "common/operation_phases": ("phase", {}),
    "common/operation_tokens": ("token", {}),
    "common/factions/goals": ("goal", {}),
    "common/factions/rules": ("rule", {}),
    "common/factions/templates": ("template", {"manifest": "goal", "goals": "goal", "default_rules": "rule"}),
}
CHANGES = re.compile(r"[\[\]@^?:]|^(yes|no)$")  # names that are put together while playing


def read_script(text: str, rel: str) -> dict:
    """What one script file defines and names, and what is wrong in it: every entry with its line."""
    found: dict = {"issues": [], "defs": [], "refs": [], "pics": [], "texts": [], "spaces": [], "apart": [], "quiet": [], "loose": [], "taken": []}
    root = nest(text, found["issues"])
    folder = rel.rsplit("/", 1)[0]
    if folder == "common/national_focus":
        read_focuses(root, found)
    elif folder == "common/continuous_focus":
        for k, v, _line in root:
            for key, body, at in v if k == "continuous_focus_palette" and isinstance(v, list) else []:
                if key == "focus" and isinstance(body, list) and isinstance(value(body, "id"), str):
                    found["texts"].append((value(body, "id"), at))
                    if isinstance(value(body, "icon"), str) and value(body, "icon"):
                        found["pics"].append((value(body, "icon"), at))
    elif folder == "events" or folder.startswith("events/"):
        read_events(root, found)
    elif folder.startswith("common/ideas"):
        read_ideas(root, found)
    elif folder == "common/decisions/categories":
        found["defs"] += [("category", k, line) for k, v, line in root if isinstance(v, list)]
    elif folder == "common/decisions":
        for cat, v, line in root:
            if isinstance(v, list):
                found["refs"].append(("category", cat, line))
                for k, body, at in v:
                    if isinstance(body, list) and k not in ("icon", "picture", "visible", "available", "allowed", "priority"):
                        found["defs"].append(("decision", k, at))
                        if not isinstance(value(body, "name", ""), str) or not value(body, "name", ""):
                            found["texts"].append((k, at))
                        elif isinstance(value(body, "name"), str):
                            found["texts"].append((value(body, "name"), at))
    elif folder == "common/characters":
        for k, v, _line in root:
            if k == "characters" and isinstance(v, list):
                found["defs"] += [("character", n, at) for n, body, at in v if isinstance(body, list)]
    elif folder == "common/technologies":
        for k, v, _line in root:
            if k == "technologies" and isinstance(v, list):
                found["defs"] += [("tech", n, at) for n, body, at in v if isinstance(body, list)]
    elif folder in LISTS:
        read_list(root, found, *LISTS[folder])
    elif folder == "common/intelligence_agency_upgrades":
        found["defs"] += [("upgrade", n, at) for _branch, v, _line in root if isinstance(v, list) for n, body, at in v if isinstance(body, list)]
    else:
        kind = {"common/scripted_effects": "effect", "common/scripted_triggers": "trigger", "common/dynamic_modifiers": "dynamic"}.get(folder)
        if kind:
            found["defs"] += [(kind, k, line) for k, v, line in root if isinstance(v, list)]
        elif folder in ("common/buildings", "common/ideologies"):
            found["defs"] += [("building" if folder == "common/buildings" else "ideology", n, at) for k, v, _line in root if k in ("buildings", "ideologies") and isinstance(v, list) for n, _body, at in v]
        elif folder == "common/modifier_definitions":
            found["defs"] += [("modifier", k, line) for k, _v, line in root]
        elif folder == "common/opinion_modifiers":
            found["defs"] += [("opinion", n, at) for k, v, _line in root if k == "opinion_modifiers" and isinstance(v, list) for n, _body, at in v]
    walk(root, found["refs"], top=folder == "events" or folder.startswith("events/"))
    found["code"] = modcode.read_code(root, folder)
    return found


def nest(text: str, issues: list) -> list:
    """The script as nested lists of (key, value, line); a value without a key has the key ''."""
    root: list = []
    stack: list = [(root, 0, "")]
    items, key, key_line, equals = root, None, 0, False
    line, last = 1, 0
    for m in TOKEN.finditer(text):
        t = m.group()
        line += text.count("\n", last, m.start())
        last = m.start()
        c = t[0]
        if c == "#":
            continue
        if t == '"':
            issues.append(("bad", "quote", line))
            continue
        if c == "{":
            inner: list = []
            items.append((key if equals else "", inner, key_line if equals else line))
            if key is not None and not equals:  # `focus {` is read by the game, but it is nearly always a slip
                items[-1] = (key, inner, key_line)
                if not key.startswith(("rgb", "hsv")):
                    issues.append(("warn", "equals", key_line, key))
            stack.append((items, line, key or ""))
            items, key, equals = inner, None, False
        elif c == "}":
            if key is not None:
                items.append((key, "", key_line) if equals else ("", key, key_line))
            key, equals = None, False
            if len(stack) == 1:
                issues.append(("bad", "extra", line))
            else:
                items = stack.pop()[0]
        elif c in "<>=!":
            if key is not None:
                equals = True
        else:
            word = t[1:-1] if c == '"' else t
            if equals:
                items.append((key, word, key_line))
                key, equals = None, False
            else:
                if key is not None:
                    items.append(("", key, key_line))
                key, key_line = word, line
    if key is not None:
        items.append(("", key, key_line))
    for _items, at, name in stack[1:]:  # the outermost first: that is where the search begins
        issues.append(("bad", "open", at, name))
    return root


def value(items, key: str, default=None):
    return next((v for k, v, _line in items if k == key), default) if isinstance(items, list) else default


def line_of(items: list, key: str, default: int) -> int:
    return next((line for k, _v, line in items if k == key), default)


def walk(items: list, refs: list, top: bool = False) -> None:
    for k, v, line in items:
        kind = NAMED.get(k)
        if k == "random_events" and isinstance(v, list):
            refs += [("event", x, at) for _n, x, at in v if isinstance(x, str) and x != "0" and not CHANGES.search(x)]
        if k in ("attacker", "defender") and isinstance(v, list):  # of a border war: what happens at its end
            refs += [("event", x, at) for key, x, at in v if key in ("on_win", "on_lose", "on_cancel") and isinstance(x, str) and x and not CHANGES.search(x)]
        if kind and not (top and k in EVENT_KINDS):  # at the top of a file of events it is the event itself
            for word, at in named_in(v, kind[1], line):
                word = word.removeprefix("sp:")
                if word and not CHANGES.search(word):
                    refs.append((kind[0], word, at))
        if isinstance(v, list):
            walk(v, refs)


def read_list(root: list, found: dict, kind: str, fields: dict) -> None:
    """Things that are the blocks of a file themselves: what they are called, and what they are built on."""
    for name, body, line in root:
        if not isinstance(body, list) or name.startswith("@"):
            continue
        found["defs"].append((kind, name, line))
        for k, v, at in body:
            if k == "phases" and isinstance(v, list):  # one of several, each with its weight
                found["refs"] += [("phase", n or x, i) for n, x, i in v if isinstance(n or x, str) and (n or x) and not CHANGES.search(n or x)]
            elif k in fields:
                # One name, or a list of names; the price of a project has its numbers behind them.
                words = [(v, at)] if isinstance(v, str) else [(n or x, i) for n, x, i in v if n or isinstance(x, str)]
                found["refs"] += [(fields[k], w, i) for w, i in words if w and not CHANGES.search(w)]
        if kind == "org":
            read_traits(body, found)


def read_traits(body: list, found: dict) -> None:
    """The tree of an organization: a trait that asks for one that is not there can never be chosen."""
    traits = [(value(v, "token", ""), v, at) for k, v, at in body if k in ("trait", "add_trait") and isinstance(v, list)]
    ours = {t for t, _v, _at in traits if isinstance(t, str)}
    seen: set = set()
    for token, _v, at in traits:
        if token and token in seen:
            found["issues"].append(["bad", "trait-twice", at, token])
        seen.add(token)
    if value(body, "include"):
        return  # the rest of the tree stands in the other one
    for token, v, _line in traits:
        for k, x, at in v:
            inner = value(x, "traits") if k == "parent" and isinstance(x, list) else x
            if k not in ("parent", "any_parent", "all_parents", "mutually_exclusive", "relative_position_id"):
                continue
            for word, i in [(inner, at)] if isinstance(inner, str) else [(w, i) for n, w, i in inner or [] if not n and isinstance(w, str)]:
                if word and word not in ours and not CHANGES.search(word):
                    close = difflib.get_close_matches(word, ours, 1, 0.8)
                    found["issues"].append(["bad", "no-trait", i, token, word, close[0] if close else ""])


def named_in(v, keys: tuple, line: int):
    if isinstance(v, str):
        return [(v, line)]
    return [(x, at) for k, x, at in v if k in keys and isinstance(x, str)]


def read_focuses(root: list, found: dict) -> None:
    for k, v, line in root:
        if not isinstance(v, list):
            continue
        if k == "focus_tree":
            name = value(v, "id", "")
            if isinstance(name, str) and name:
                found["defs"].append(("tree", name, line))
            else:
                found["issues"].append(("bad", "no-id", line, "focus_tree"))
            found["refs"] += [("focus", x, at) for key, x, at in v if key in ("shared_focus", "joint_focus") and isinstance(x, str)]
            found["taken"] += [x for key, x, _at in v if key in ("shared_focus", "joint_focus") and isinstance(x, str)]
        for key, body, at in v if k == "focus_tree" else [(k, v, line)]:
            if key in FOCUS_KINDS and isinstance(body, list):
                read_focus(body, at, found)
                if k != "focus_tree" and isinstance(value(body, "id"), str):
                    parents = [x for key2, group, _l in body if key2 == "prerequisite" and isinstance(group, list) for k2, x, _l2 in group if k2 == "focus" and isinstance(x, str)]
                    found["loose"].append((value(body, "id"), at, parents))


def read_focus(body: list, line: int, found: dict) -> None:
    name = value(body, "id", "")
    if not isinstance(name, str) or not name:
        found["issues"].append(("bad", "no-id", line, "focus"))
        return
    found["defs"].append(("focus", name, line_of(body, "id", line)))
    text = value(body, "text", "")
    found["texts"].append((text if isinstance(text, str) and text else name, line_of(body, "id", line)))
    if value(body, "x") is None or value(body, "y") is None:
        found["issues"].append(("warn", "no-place", line, name))
    if value(body, "cost") is None:
        found["issues"].append(("warn", "no-cost", line, name))
    for key, v, at in body:
        if key in ("prerequisite", "mutually_exclusive") and isinstance(v, list):
            named = [(x, l) for k, x, l in v if k == "focus" and isinstance(x, str)]
            found["refs"] += [("focus", x, l) for x, l in named]
            if key == "mutually_exclusive":
                found["apart"] += [(name, x, l) for x, l in named if x != name]
            if any(x == name for x, _l in named):
                found["issues"].append(("bad", "itself", at, name, key))
        elif key == "relative_position_id" and isinstance(v, str):
            found["refs"].append(("focus", v, at))
        elif key == "icon" and isinstance(v, str) and v:
            found["pics"].append((v, at))
        elif key == "icon" and isinstance(v, list) and isinstance(value(v, "value"), str):
            found["pics"].append((value(v, "value"), at))


def read_events(root: list, found: dict) -> None:
    for k, v, line in root:
        if k == "add_namespace" and isinstance(v, str):
            found["spaces"].append(v)
        elif k in EVENT_KINDS and isinstance(v, list):
            name = value(v, "id", "")
            if not isinstance(name, str) or not name:
                found["issues"].append(("bad", "no-id", line, k))
                continue
            at = line_of(v, "id", line)
            found["defs"].append(("event", name, at))
            hidden = value(v, "hidden") == "yes"
            options = [(body, l) for key, body, l in v if key == "option" and isinstance(body, list)]
            if not hidden:
                if not options:
                    found["issues"].append(("bad", "no-option", at, name))
                for key in ("title", "desc"):
                    texts = [(x, l) for kk, x, l in v if kk == key]
                    if not texts:
                        found["issues"].append(("warn", "no-" + key, at, name))
                    for x, l in texts:
                        x = value(x, "text", "") if isinstance(x, list) else x
                        if isinstance(x, str) and x:
                            found["texts"].append((x, l))
                for body, l in options:
                    names = [x for kk, x, _l in body if kk == "name"]
                    if not names:
                        found["issues"].append(("warn", "no-name", l, name))
                    for x in names:
                        x = value(x, "text", "") if isinstance(x, list) else x
                        if x:
                            found["texts"].append((x, l))
            if isinstance(value(v, "picture"), str):
                found["pics"].append((value(v, "picture"), line_of(v, "picture", at)))
            if value(v, "is_triggered_only") == "yes":
                found["quiet"].append((name, at))
                if value(v, "mean_time_to_happen") is not None:
                    found["issues"].append(("warn", "mtth-idle", line_of(v, "mean_time_to_happen", at), name))
            if value(v, "is_triggered_only") != "yes" and value(v, "mean_time_to_happen") is None and value(v, "trigger") is None:
                found["issues"].append(("warn", "every-day", at, name))


def read_ideas(root: list, found: dict) -> None:
    for k, v, _line in root:
        if k != "ideas" or not isinstance(v, list):
            continue
        for cat, ideas, _at in v:
            for name, body, at in ideas if isinstance(ideas, list) else []:
                if not isinstance(body, list):
                    continue
                found["defs"].append(("idea", name, at))
                text = value(body, "name", "")
                if cat != "hidden_ideas":
                    found["texts"].append((text if isinstance(text, str) and text else name, at))
                pic = value(body, "picture", "")
                if isinstance(pic, str) and pic:
                    found["pics"].append((pic if pic.startswith("GFX_") else "GFX_idea_" + pic, line_of(body, "picture", at)))


LOC_LINE = re.compile(r'^[ \t]*([^\s:"#]+):\d*[ \t]*(.*)$')


def read_loc(raw: bytes, rel: str) -> dict:
    """The keys of a localisation file with their lines, and the slips that make the game skip them."""
    issues, keys = [], []
    if not raw.startswith(b"\xef\xbb\xbf"):
        issues.append(("bad", "bom", 1))
    text = raw.decode("utf-8-sig", errors="replace")
    named = re.search(r"_l_(\w+)\.yml$", rel)
    if not named:
        issues.append(("bad", "loc-name", 1))
    lang = ""
    for n, line in enumerate(text.split("\n"), 1):
        line = line.rstrip("\r")
        bare = line.strip()
        if not bare or bare[0] == "#":
            continue
        head = re.fullmatch(r"l_(\w+):\s*(?:#.*)?", bare)
        if head:
            lang = head[1]
            if named and named[1] != lang:
                issues.append(("bad", "loc-lang", n, lang, named[1]))
            continue
        if not lang:
            issues.append(("bad", "loc-head", n))
            lang = named[1] if named else "?"
        m = LOC_LINE.match(line)
        if not m:
            issues.append(("bad", "loc-line", n, bare[:80]))
            continue
        rest = m[2].strip()
        if not rest.startswith('"') or '"' not in rest[1:]:
            issues.append(("bad", "loc-quote", n, m[1]))
        keys.append((m[1], n))
    return {"issues": issues, "keys": keys, "lang": lang}


def read_sprites(text: str, _rel: str) -> dict:
    """The pictures an interface file names: (name, file, line)."""
    issues: list = []
    pics = []
    todo = nest(text, issues)
    while todo:
        k, v, line = todo.pop()
        if not isinstance(v, list):
            continue
        if k.lower().endswith("spritetype") or k.lower() == "progressbartype":
            low = {kk.lower(): x for kk, x, _l in v if isinstance(x, str)}
            if low.get("name"):
                pics.append((low["name"], re.sub(r"[\\/]+", "/", low.get("texturefile", "")).lstrip("/"), line))
        else:
            todo += v
    return {"issues": issues, "sprites": pics}


KINDS = ("focus", "event", "idea", "decision", "category", "character", "tech", "dynamic", "opinion", "tree",
         "org", "policy", "spec", "reward", "project", "upgrade", "goal", "rule", "template", "operation", "phase", "token")
ONCE = {"focus", "event", "idea", "decision", "character", "tech", "tree", "org", "project", "upgrade", "operation", "phase", "token"}  # defined twice, one of them is lost


def check(scripts: list, locs: list, sprites: list, known: dict[str, set], pictures: set, has_file, sure: bool, said: dict[str, set] | None = None) -> tuple[list, dict]:
    """(All that is wrong, what the code uses). What is wrong: [level, what, file, line, ...names]. `known`: what the game itself defines, by kind.
    `sure`: the game's files were read, so a name that is nowhere is a mistake and not only a question."""
    issues = [[i[0], i[1], rel, *i[2:]] for part in (scripts, locs, sprites) for rel, found in part for i in found["issues"]]
    defs: dict[str, dict] = {k: {} for k in KINDS}
    spaces, unnamed = {s for _rel, found in scripts for s in found["spaces"]}, set()
    for rel, found in scripts:
        for kind, name, line in found["defs"]:
            if kind not in defs:
                continue
            first = defs[kind].setdefault(name, (rel, line))
            if first != (rel, line) and kind in ONCE:
                issues.append(["bad", "twice", rel, line, kind, name, f"{first[0]}:{first[1]}"])
            space = name.rsplit(".", 1)[0]
            if kind == "event" and space not in spaces and not name.isdigit() and (rel, space) not in unnamed:
                unnamed.add((rel, space))  # one line for all events of a file
                issues.append(["bad", "namespace", rel, line, name, space])

    # Names that nothing defines
    near: dict = {}
    for rel, found in scripts:
        for kind, name, line in found["refs"]:
            if name in defs[kind] or name in known.get(kind, ()):
                continue
            if (kind, name) not in near:
                # The number of an event says nothing about which one was meant.
                close = difflib.get_close_matches(name, defs[kind], 1, 0.86) if kind != "event" and len(defs[kind]) < 6000 else []
                near[kind, name] = close[0] if close else ""
            ours = kind == "event" and name.rsplit(".", 1)[0] in spaces
            issues.append(["bad" if sure or ours or near[kind, name] else "maybe", "unknown", rel, line, kind, name, near[kind, name]])

    # Two focuses that exclude each other both have to say so; an event that waits to be called needs somebody who does.
    apart = {(a, b) for _rel, found in scripts for a, b, _line in found["apart"]}
    called = {name for _rel, found in scripts for kind, name, _line in found["refs"] if kind == "event"}
    for rel, found in scripts:
        issues += [["warn", "one-sided", rel, line, a, b] for a, b, line in found["apart"] if b in defs["focus"] and (b, a) not in apart]
        issues += [["maybe", "not-called", rel, line, name] for name, line in found["quiet"] if name not in called]

    # A shared focus is seen only where a tree names it, or one before it.
    taken, before = {x for _rel, found in scripts for x in found["taken"]}, {name: parents for _rel, found in scripts for name, _line, parents in found["loose"]}
    more = True
    while more:
        more = {name for name, parents in before.items() if name not in taken and any(p in taken for p in parents)}
        taken |= more
    for rel, found in scripts:
        issues += [["warn" if sure else "maybe", "no-tree", rel, line, name] for name, line, _parents in found["loose"] if name not in taken]

    own = {kind: {name for _rel, found in scripts for k, name, _line in found["defs"] if k == kind} | set(known.get(kind, ())) for kind in ("effect", "trigger", "modifier", "building", "ideology", "character")}
    slips, used = modcode.judge(scripts, own, said or {})
    issues += slips

    # Texts and pictures
    langs: dict[str, set] = defaultdict(set)
    seen: dict = {}
    for rel, found in locs:
        langs[found["lang"]].update(k for k, _n in found["keys"])
        for key, n in found["keys"]:
            first = seen.setdefault((found["lang"], key), (rel, n))
            if first != (rel, n) and "/replace/" not in rel and "/replace/" not in first[0]:
                issues.append(["warn", "loc-twice", rel, n, key, f"{first[0]}:{first[1]}"])
    texts = set().union(*langs.values()) if langs else set()
    told = set()
    for rel, found in scripts:
        for key, line in found["texts"]:
            if key in texts or key in told or key in known.get("text", ()) or " " in key or CHANGES.search(key):
                continue
            told.add(key)
            issues.append(["warn", "no-text", rel, line, key])
    drawn = {name for _rel, found in sprites for name, _file, _line in found["sprites"]}
    for rel, found in scripts:
        for name, line in found["pics"]:
            if name not in drawn and name not in pictures and not (name.startswith("GFX_") is False and "GFX_" + name in drawn):
                issues.append(["warn" if sure else "maybe", "no-picture", rel, line, name])
    for rel, found in sprites:
        for name, file, line in found["sprites"]:
            if file and not has_file(file):
                issues.append(["warn" if sure else "maybe", "no-file", rel, line, name, file])

    order = {"bad": 0, "warn": 1, "maybe": 2}
    issues.sort(key=lambda i: (order[i[0]], i[2], i[3]))
    return issues, used
