"""Walks the code in the files of a mod: which commands, conditions and modifiers are used, in what kind of block and in
whose scope. `read_code` looks at one file by itself; `judge` then says what of it the game does not know or would refuse.

The names come from script_names.json: only names and the scopes they work in, collected from the public documentation."""
from __future__ import annotations

import difflib
import json
import re
from functools import lru_cache
from pathlib import Path

NAMES_FILE = Path(__file__).with_name("script_names.json")

# Which blocks of a file hold what; the same words mean the same in every folder.
CONDITIONS = set("""available visible allowed allowed_civil_war bypass cancel cancel_trigger remove_trigger activation allow_branch trigger
    limit target_trigger target_root_trigger enable do_effect highlight_states_trigger custom_cost_trigger can_take_level can_lose_level
    state_trigger available_trigger visible_trigger can_be_adopted can_be_removed equipment_allowed joint_trigger show_major""".split())
COMMANDS = set("""completion_reward select_effect bypass_effect complete_effect remove_effect cancel_effect timeout_effect immediate after effect
    on_add on_remove country_effects scientist_effects facility_state_effects state_effects reward complete_tooltip
    completion_reward_joint_originator completion_reward_joint_member""".split())
CHANCES = set("ai_will_do ai_chance mean_time_to_happen weight score ai_weight".split())
MODIFIERS = set("""modifier modifiers targeted_modifier state_modifiers country_modifiers hidden_modifier non_shared_modifier
    corps_commander_modifier field_marshal_modifier""".split())
CHANCE_WORDS = set("factor base add days months years hours value".split())
# Between the commands or conditions of a block, but neither: how a loop runs, what a tooltip says.
SETTINGS = set("""limit tooltip random_select_amount include_invisible prioritize chance seed log amount count break array value index
    start end compare add variable name icon generate_only seasonal text localization_key debug trait_name display_individual_scopes
    original_tag original_tag_to_check origin_country has_name""".split())
JOINERS = {"and", "or", "not", "if", "else", "else_if", "hidden_trigger", "hidden_effect", "custom_trigger_tooltip", "custom_override_tooltip", "count_triggers", "effect_tooltip", "random",
           "while_loop_effect", "for_loop_effect", "for_each_loop", "for_each_scope_loop", "any_of", "all_of", "any_of_scopes", "all_of_scopes", "random_scope_in_array"}
SWITCHED = {"for_each_scope_loop", "any_of_scopes", "all_of_scopes", "random_scope_in_array"}  # in the scope of whatever stands in the list
TO_COUNTRY = {"owner", "controller", "occupied", "occupier", "overlord", "faction_leader", "original_owner", "original_controller"}
HERE = {"this", "root", "prev", "from"}
LIST_SCOPE = re.compile(r"^(?:every|random|any|all)_")
NOUNS = ((re.compile("state"), "STATE"), (re.compile("military_industrial"), "INDUSTRIAL_ORG"), (re.compile("special_project"), "SPECIAL_PROJECT"),
         (re.compile("leader|operative|character|scientist|general|admiral"), "CHARACTER"), (re.compile("division|purchase|contract|combatant|region|raid"), ""),
         (re.compile("countr|ally|allied|enemy|neighbor|subject|member|guarant|claimant|puppet"), "COUNTRY"))
EVENTS = {"country_event": "COUNTRY", "news_event": "COUNTRY", "state_event": "STATE", "unit_leader_event": "CHARACTER", "operative_leader_event": "CHARACTER"}
# Words of the language itself: how blocks are joined and where they lead. Not every one of them is in the documentation.
GRAMMAR = JOINERS | {"else", "capital_scope", "random_list", "meta_effect", "meta_trigger", "break", "limit"}
BUILDINGS = set("""infrastructure industrial_complex arms_factory dockyard air_base naval_base bunker coastal_bunker anti_air_building radar_station
    synthetic_refinery fuel_silo rocket_site nuclear_reactor supply_node rail_way nuclear_facility naval_facility air_facility land_facility
    dam mountain_dam commercial_nuclear_reactor landmark stronghold_network gun_emplacement naval_headquarters naval_supply_hub""".split())
IDEOLOGIES = {"democratic", "communism", "fascism", "neutrality"}
HISTORY = set("capital oob set_oob set_naval_oob set_air_oob owner controller victory_points buildings set_convoys recruit_character".split())
PUT_TOGETHER = re.compile(r"[\[\]@^?:]")
TAG = re.compile(r"^[A-Z][A-Z0-9]{2}$")
PERSON = re.compile(r"^[A-Z][A-Z0-9]{2}_\w+$")  # characters are named so, and their name leads to them
DATE = re.compile(r"^\d+\.\d+\.\d+")
MOST = 6  # lines kept of the same slip in one file


class Code:
    """What is used in a file: (kind, name, scope) -> [how often, lines]; and what stands in the wrong place."""

    def __init__(self) -> None:
        self.uses: dict[tuple, list] = {}

    def use(self, kind: str, name: str, scope: str, line: int) -> None:
        if not name or PUT_TOGETHER.search(name):
            return
        seen = self.uses.setdefault((kind, name, scope), [0, []])
        seen[0] += 1
        if len(seen[1]) < MOST:
            seen[1].append(line)

    # commands and conditions alike; `scopes`: from the first scope of the block to the one it is in now
    def block(self, items: list, kind: str, scopes: tuple) -> None:
        for k, v, line in items:
            low = k.lower()
            if not k:
                continue
            if low == "limit":
                if isinstance(v, list):
                    self.block(v, "trigger", scopes)
                continue
            if low == "random_list" or (kind == "effect" and k == "random_events"):
                for chance, inner, _at in v if isinstance(v, list) else []:
                    if isinstance(inner, list) and chance not in ("modifier", "log", "seed"):
                        self.weighed(inner, kind, scopes)
                continue
            if low in JOINERS:
                self.use(kind, k, scopes[-1], line)
                if isinstance(v, list):
                    inner = (*scopes, "") if low in SWITCHED else scopes
                    self.block([e for e in v if e[0].lower() not in SETTINGS or e[0] == "limit"], kind, inner)
                continue
            if low in ("meta_effect", "meta_trigger"):
                self.use(kind, k, scopes[-1], line)
                for key, inner, _at in v if isinstance(v, list) else []:
                    if key == "text" and isinstance(inner, list):
                        self.block(inner, kind, scopes)
                continue
            to = scope_after(k, scopes)
            if to is not None and isinstance(v, list):
                if LIST_SCOPE.match(k) or low == "capital_scope":
                    self.use(kind, k, scopes[-1], line)
                self.block([e for e in v if e[0].lower() not in SETTINGS or e[0] == "limit"], kind, (*scopes, to))
                continue
            self.use(kind, k, scopes[-1], line)
            if isinstance(v, list) and PERSON.match(k):  # a person, or else `judge` says that nobody knows the name
                self.block(v, kind, (*scopes, ""))
                continue
            for key, inner, _at in v if isinstance(v, list) else []:  # what a command does later stands in its own block
                if isinstance(inner, list) and (key in COMMANDS or key.startswith("on_")):
                    self.block(inner, "effect", ("",))

    def weighed(self, items: list, kind: str, scopes: tuple) -> None:
        """A branch of a random list, or the weight of a choice: numbers, and modifiers with conditions."""
        rest = []
        for k, v, line in items:
            if k == "modifier" and isinstance(v, list):
                self.block([e for e in v if e[0] not in CHANCE_WORDS], "trigger", scopes)
            else:
                rest.append((k, v, line))
        self.block(rest, kind, scopes)

    def chance(self, items: list, scopes: tuple) -> None:
        for k, v, _line in items:
            if k == "modifier" and isinstance(v, list):
                self.block([e for e in v if e[0] not in CHANCE_WORDS], "trigger", scopes)

    def numbers(self, items: list) -> None:
        for k, v, line in items:
            if isinstance(v, list):
                if k in MODIFIERS:
                    self.numbers(v)
            elif k and k not in ("tag", "icon", "name", "desc", "custom_modifier_tooltip", "enable_for_controllers"):
                self.use("modifier", k, "", line)

    def structure(self, items: list, scope: str) -> None:
        """Everything that is not code itself: goes down until code begins."""
        for k, v, _line in items:
            if not isinstance(v, list):
                continue
            if k in CONDITIONS:
                self.block(v, "trigger", ("",) if k in ("target_trigger", "highlight_states_trigger", "state_trigger") else (scope,))
            elif k in COMMANDS or k.startswith("on_"):
                self.block(v, "effect", (scope,))
            elif k in CHANCES:
                self.chance(v, (scope,))
            elif k in MODIFIERS:
                if any(e[0] in ("factor", "add", "base") for e in v):  # the weight of a choice, under a name of its own
                    self.chance([(k, v, _line)], (scope,))
                else:
                    self.numbers(v)
            else:
                self.structure(v, scope)


def scope_after(key: str, scopes: tuple):
    """The scope that a key leads to: COUNTRY, STATE..., '' when only the game can tell; None: it is no scope."""
    if TAG.match(key):
        return "COUNTRY" if key not in ("AND", "NOT") else None
    if key.isdigit():
        return "STATE"
    if key.startswith(("var:", "event_target:", "global_event_target:", "mio:", "sp:", "token:", "character:")) or "." in key and (TAG.match(key.split(".")[0]) or key.split(".")[0].isdigit() or key.split(".")[0].lower() in HERE | TO_COUNTRY | {"capital"}):
        return ""
    low = key.lower()
    if low == "this":
        return scopes[-1]
    if low == "root":
        return scopes[0]
    if low == "prev":
        return scopes[-2] if len(scopes) > 1 else ""
    if low == "from":
        return ""
    if low in TO_COUNTRY:
        return "COUNTRY"
    if low in ("capital_scope", "capital"):
        return "STATE"
    if LIST_SCOPE.match(key):
        for noun, scope in NOUNS:
            if noun.search(key):
                return scope
    return None


def read_code(root: list, folder: str) -> dict:
    """What the code of one file uses, as (kind, name, scope) -> [count, lines]."""
    code = Code()
    if folder == "common/scripted_effects":
        for _k, v, _line in root:
            if isinstance(v, list):
                code.block(v, "effect", ("",))
    elif folder == "common/scripted_triggers":
        for _k, v, _line in root:
            if isinstance(v, list):
                code.block(v, "trigger", ("",))
    elif folder == "common/on_actions":
        for _k, v, _line in root:
            for name, body, line in v if isinstance(v, list) else []:
                code.use("moment", name, "", line)
                for k, x, _at in body if isinstance(body, list) else []:
                    if k == "effect" and isinstance(x, list):
                        # Nobody is meant on the day the game starts: every command needs its country first.
                        code.block(x, "effect", ("NONE" if name == "on_startup" else "COUNTRY" if re.match(r"on_(daily|weekly|monthly)", name) else "",))
    elif folder == "events" or folder.startswith("events/"):
        for k, v, _line in root:
            if k in EVENTS and isinstance(v, list):
                scope = EVENTS[k]
                for key, x, _at in v:
                    if key == "option" and isinstance(x, list):
                        code.block([e for e in x if e[0] not in ("name", "ai_chance", "trigger", "original_recipient_only")], "effect", (scope,))
                        code.structure([e for e in x if e[0] in ("ai_chance", "trigger", "name")], scope)
                    else:
                        code.structure([(key, x, _at)], scope)
    elif folder == "common/dynamic_modifiers":
        for _k, v, _line in root:
            if isinstance(v, list):
                code.structure([e for e in v if e[0] in CONDITIONS], "")
                code.numbers([e for e in v if not isinstance(e[1], list)])
    elif folder == "common/country_leader":
        for _k, v, _line in root:
            for _name, body, _at in v if isinstance(v, list) else []:
                if isinstance(body, list):
                    code.structure([e for e in body if isinstance(e[1], list)], "")
                    code.numbers([e for e in body if e[0] not in ("random", "sprite", "command_cap", "ai_strategy", "type", "slot", "ledger")])
    elif folder == "history/countries":
        history(code, root, "COUNTRY")
    elif folder == "history/states":
        for k, v, _line in root:
            if k == "state" and isinstance(v, list):
                for key, x, _at in v:
                    if key == "history" and isinstance(x, list):
                        history(code, x, "STATE")
    elif folder == "common/technologies":
        known = documented()["modifier"]
        for k, v, _line in root:
            for _name, body, _at in v if k == "technologies" and isinstance(v, list) else []:
                if isinstance(body, list):
                    code.structure(body, "COUNTRY")
                    code.numbers([e for e in body if e[0] in known])
    elif folder == "common/modifier_definitions" or folder.startswith(("history/", "common/ai_", "common/names", "common/countries", "common/units", "common/unit_tags", "common/country_tags", "common/unit_leader", "common/abilities", "common/doctrines", "common/scripted_localisation", "common/raids", "common/operations")):
        pass
    else:
        scope = "COUNTRY" if folder.startswith(("common/national_focus", "common/decisions", "common/ideas", "common/ideologies", "common/continuous_focus", "common/bop")) else ""
        if folder == "common/national_focus":
            root = [(k, [("ai_will_do" if key == "country" else key, x, at) for key, x, at in v] if isinstance(v, list) else v, line) for k, v, line in root]
        code.structure(root, scope)
    return code.uses


def history(code: Code, items: list, scope: str) -> None:
    for k, v, line in items:
        if DATE.match(k) and isinstance(v, list):
            history(code, v, scope)
        elif k not in HISTORY:
            code.block([(k, v, line)], "effect", (scope,))


@lru_cache(1)
def documented() -> dict:
    """name -> the scopes it works in (an empty set: in all), for commands and conditions; the names of modifiers and moments."""
    raw = json.loads(NAMES_FILE.read_text(encoding="utf-8"))
    def by_name(part: dict) -> dict:
        return {name: frozenset() if scopes == "any" else frozenset(scopes.split()) for scopes, names in part.items() for name in names.split()}
    patterns = "|".join(re.escape(p).replace("<", "\0").replace(">", "\1") for p in raw["modifierPatterns"])
    return {"effect": by_name(raw["effects"]), "trigger": by_name(raw["triggers"]), "modifier": set(raw["modifiers"].split()),
            "pattern": re.compile("^(?:" + re.sub("\0[^\1]*\1", r"\\w+", patterns) + r"|modifier_army_sub_unit_\w+)$", re.I), "moment": set(raw["onActions"].split())}


def judge(scripts: list, own: dict[str, set], said: dict[str, set]) -> tuple[list, dict]:
    """(issues, what is used). `own`: names the mod or the game defines itself, by kind: effect, trigger, modifier, building, ideology.
    `said`: names in the documentation of the installed game, which may be newer than the list here."""
    names, issues = documented(), []
    used: dict[str, dict] = {"effect": {}, "trigger": {}, "modifier": {}, "moment": {}}
    near: dict = {}
    def closest(kind: str, name: str) -> str:
        if (kind, name) not in near:
            pool = [*names[kind], *own.get(kind, ())]
            close = difflib.get_close_matches(name, pool, 1, 0.84)
            near[kind, name] = close[0] if close else ""
        return near[kind, name]
    lower = {kind: {n.lower() for n in names[kind]} for kind in ("effect", "trigger", "modifier")}
    ours = {n.lower() for n in own.get("modifier", ())}
    for rel, found in scripts:
        for (kind, name, scope), (count, lines) in found.get("code", {}).items():
            def tell(level: str, what: str, *more) -> None:
                issues.extend([level, what, rel, line, *more] for line in lines)
            if name in own.get(kind, ()) or kind in ("effect", "trigger") and name in own.get("character", ()):
                continue  # what the mod wrote itself is looked at where it is written
            if kind == "moment":
                base = re.sub(r"_[A-Z][A-Z0-9]{2}$", "", name)
                if base not in names["moment"]:
                    tell("bad" if closest(kind, base) else "maybe", "no-moment", name, closest(kind, base))
                    continue
            elif kind == "modifier":
                # The game reads the names of modifiers in capitals as well as in small letters.
                if name.lower() not in lower[kind] and not names["pattern"].match(name) and name.lower() not in ours:
                    tell("bad" if closest(kind, name) else "maybe", "no-modifier", name, closest(kind, name))
                    continue
            else:
                other = "trigger" if kind == "effect" else "effect"
                scopes = names[kind].get(name)
                if scopes is None and name.lower() in lower[kind]:
                    scopes = frozenset()
                if scopes is None and (name.lower() in GRAMMAR or LIST_SCOPE.match(name) or kind == "trigger" and (name in BUILDINGS or name in IDEOLOGIES or name in own.get("building", ()) or name in own.get("ideology", ()))):
                    scopes = frozenset()
                if scopes is None and name in said.get(kind, ()):
                    scopes = frozenset()
                if scopes is None:
                    if name in names[other] or name in own.get(other, ()):
                        tell("bad", "misplaced", name, kind)
                    else:
                        tell("bad" if closest(kind, name) else "maybe", "no-command", name, kind, closest(kind, name))
                    continue
                if scope and scopes and scope not in scopes:
                    tell("bad" if scope == "NONE" else "warn", "scope", name, kind, scope, " ".join(sorted(scopes)))
            seen = used[kind].setdefault(name, [0, rel, lines[0]])
            seen[0] += count
    return issues, used
