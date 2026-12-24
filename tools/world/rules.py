#!/usr/bin/env python3
"""Writes the rules of the ready-made world (laws, people, technologies, weapons, battalions, focuses, history) from the
tables beside this file. Needs nothing but the state names that build.py has written, which calls this at its end.

    python3 rules.py

The files are called !studio because the studio reads a folder in the order of the names: whatever a mod defines
under the same name comes later and counts."""
from __future__ import annotations

import math
import re
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "world"
NOTE = "# Made by tools/world/rules.py.\n"
FULL = {"sa": "soft_attack", "ha": "hard_attack", "de": "defense", "br": "breakthrough", "ap": "ap_attack", "ar": "armor_value", "hd": "hardness", "sp": "maximum_speed"}
SEA = {"convoy", "submarine", "screen_ship", "capital_ship"}
# name in the scripts: Turkish | English
WORDS = {
    "democratic": "Demokrasi | Democracy", "communism": "Komünizm | Communism", "fascism": "Faşizm | Fascism", "neutrality": "Tarafsızlık | Neutrality",
    "conservatism": "Muhafazakârlık | Conservatism", "liberalism": "Liberalizm | Liberalism", "socialism": "Sosyal Demokrasi | Social Democracy",
    "marxism": "Marksizm | Marxism", "leninism": "Leninizm | Leninism", "stalinism": "Stalinizm | Stalinism", "anti_revisionism": "Revizyonizm Karşıtlığı | Anti-Revisionism",
    "nazism": "Nasyonal Sosyalizm | National Socialism", "fascism_ideology": "Faşizm | Fascism", "falangism": "Falanjizm | Falangism", "rexism": "Reksizm | Rexism",
    "despotism": "Otoriter Yönetim | Authoritarian Rule", "oligarchism": "Oligarşi | Oligarchy", "moderatism": "Ilımlı Yönetim | Moderate Rule", "centrism": "Merkez | Centrism",
    "oil": "Petrol | Oil", "aluminium": "Alüminyum | Aluminium", "rubber": "Kauçuk | Rubber", "tungsten": "Tungsten | Tungsten", "steel": "Çelik | Steel", "chromium": "Krom | Chromium",
    "WORLD_axis": "Mihver | The Axis", "WORLD_comintern": "Komintern | The Comintern", "WORLD_balkan_pact": "Balkan Paktı | The Balkan Pact",
    "WORLD_between_the_seas": "Denizler Arası İttifak | The Intermarium", "WORLD_united_front": "Birleşik Cephe | The United Front", "WORLD_own_alliance_name": "[ROOT.GetName] İttifakı | [ROOT.GetName] Alliance",
    "WORLD_1936": "Barışın Son Yılları | The Last Years of Peace", "WORLD_1939": "Savaşın Eşiğinde | On the Brink of War",
    "WORLD_ethiopia": "Etiyopya'nın ilhakı | The annexation of Ethiopia",
    "Infantry Division": "Piyade Tümeni | Infantry Division", "Cavalry Division": "Süvari Tümeni | Cavalry Division", "Motorized Division": "Motorize Tümen | Motorized Division",
    "Armoured Division": "Zırhlı Tümen | Armoured Division", "Brigade": "Tugay | Brigade",
    "WORLD_allies": "Müttefikler | The Allies",
    "political_advisor": "Siyasi Danışman | Political Advisor", "theorist": "Kuramcı | Theorist", "army_chief": "Ordu Komutanı | Chief of the Army", "navy_chief": "Donanma Komutanı | Chief of the Navy",
    "air_chief": "Hava Kuvvetleri Komutanı | Chief of the Air Force", "high_command": "Yüksek Komuta | High Command", "tank_manufacturer": "Tank Tasarımcısı | Tank Designer",
    "naval_manufacturer": "Gemi Tasarımcısı | Ship Designer", "aircraft_manufacturer": "Uçak Tasarımcısı | Aircraft Designer", "materiel_manufacturer": "Silah Üreticisi | Arms Maker",
    "industrial_concern": "Sanayi Kuruluşu | Industrial Concern", "mobilization_laws": "Askerlik Yasası | Conscription Law", "economy": "Ekonomi Yasası | Economy Law", "trade_laws": "Ticaret Yasası | Trade Law",
}
CATEGORIES = {  # research categories, as the bonuses name them
    "industry": "Sanayi | Industry", "electronics": "Elektronik | Electronics", "infantry_weapons": "Piyade silahları | Infantry weapons", "artillery": "Topçu | Artillery", "armor": "Zırhlı araçlar | Armour",
    "motorized_equipment": "Motorlu araçlar | Motor vehicles", "naval_equipment": "Gemiler | Ships", "air_equipment": "Uçaklar | Aircraft", "light_fighter": "Avcı uçakları | Fighters",
    "tactical_bomber": "Bombardıman uçakları | Bombers", "cas_bomber": "Yakın destek uçakları | Close air support", "nuclear": "Atom araştırması | Atomic research", "computing_tech": "Hesaplama | Computing",
    "radar_tech": "Radar | Radar", "synth_resources": "Sentetik ürünler | Synthetics", "excavation_tech": "Kazı | Excavation", "construction_tech": "İnşaat | Construction", "support_tech": "Destek bölükleri | Support companies",
    "cat_heavy_armor": "Ağır tanklar | Heavy tanks", "cat_medium_armor": "Orta tanklar | Medium tanks", "cat_light_armor": "Hafif tanklar | Light tanks", "cat_anti_air": "Uçaksavar | Anti-air", "cat_anti_tank": "Tanksavar | Anti-tank",
    "ss_tech": "Denizaltılar | Submarines", "cv_tech": "Uçak gemileri | Carriers", "rocketry": "Roketler | Rockets",
}


def table(name: str, split: str = "|") -> list[list[str]]:
    lines = (HERE / name).read_text(encoding="utf-8").splitlines()
    return [[p.strip() for p in line.split(split)] for line in lines if line.strip() and not line.startswith("#")]


def on_map(lon: float, lat: float) -> tuple[float, float]:
    """Where a point of the earth lies on the map, as parts of its width. geography.py draws it like this."""
    miller = lambda v: 1.25 * math.log(math.tan(math.pi / 4 + 0.4 * math.radians(v)))
    return (lon + 169.6) % 360 / 360, (miller(77.9) - miller(lat)) / (2 * math.pi)


def write(rel: str, text: str) -> None:
    target = OUT / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8", newline="\n")


def main() -> None:
    names: dict[str, tuple[str, str]] = {k: tuple(v.split(" | ")) for k, v in {**WORDS, **CATEGORIES}.items()}
    english = (OUT / "localisation/english/names_l_english.yml").read_text(encoding="utf-8-sig")
    number_of = {name.replace(" ", "_").replace("'", ""): n for n, name in re.findall(r' STATE_(\d+):0 "(.*)"', english)}

    def script(text: str) -> str:
        """@Name of a state -> its number."""
        return re.sub(r"@([\w\-.]+)", lambda m: number_of[m[1]], text)

    # Technologies
    folder, techs, order = "", {}, {}
    for r in table("techs.txt"):
        if r[0].startswith("= "):
            folder = r[0][2:]
            names[folder] = (r[1], r[2])
            continue
        name, after, year, cost, cats, mods, gives, tr, en = r
        needs, _x, rivals = after.partition("x ") if " x " in f" {after}" else (after, "", "")
        techs[name] = {"folder": folder, "after": needs.split(), "xor": rivals.split(), "year": year, "cost": cost, "cats": cats, "mods": mods, "gives": gives.split(), "to": []}
        names[name] = (tr, en)
        order.setdefault(folder, []).append(name)
    for name, t in techs.items():
        for p in t["after"]:
            techs[p]["to"].append(name)
    buildings = {"radar_station", "nuclear_reactor", "fuel_silo", "synthetic_refinery"}
    lines = [NOTE, "technologies = {\n"]
    for folder, members in order.items():
        depth = {}
        for name in members:
            depth[name] = 1 + max((depth.get(p, 0) for p in techs[name]["after"]), default=-1)
            t = techs[name]
            gives = [g for g in t["gives"] if g not in buildings]
            lines.append(f"\t{name} = {{ research_cost = {t['cost']} start_year = {t['year']} folder = {{ name = {folder} position = {{ x = 0 y = {depth[name]} }} }}")
            lines.append(f" categories = {{ {t['cats']} }} {t['mods']}")
            lines += [f" path = {{ leads_to_tech = {n} research_cost_coeff = 1 }}" for n in t["to"]]
            lines += [f" xor = {{ {' '.join(t['xor'])} }}"] if t["xor"] else []
            lines += [f" enable_equipments = {{ {' '.join(gives)} }}"] if gives else []
            lines += [f" enable_building = {{ building = {g} level = 1 }}" for g in t["gives"] if g in buildings]
            lines.append(" }\n")
    # Doctrines are technologies that experience buys. Of the first steps of one kind only one can be taken.
    ways, steps = [], []
    for r in table("doctrines.txt"):
        if r[0].startswith("= "):
            ways.append((r[0][2:], r[1]))
            names[r[0][2:]] = (r[2], r[3])
            continue
        name, after, price, mods, tr, en = r
        steps.append((name, after, price, mods, *ways[-1]))
        names[name] = (tr, en)
    for name, after, price, mods, way, kind in steps:
        rivals = [s[0] for s in steps if not s[1] and s[5] == kind and s[0] != name] if not after else []
        lines.append(f"\t{name} = {{ doctrine = yes xp_research_type = {kind} xp_unlock_cost = {price} folder = {{ name = {way} position = {{ x = 0 y = 0 }} }} categories = {{ {'land' if kind == 'army' else 'naval' if kind == 'navy' else 'air'}_doctrine {way} }} {mods}"
                     + "".join(f" path = {{ leads_to_tech = {s[0]} research_cost_coeff = 1 }}" for s in steps if s[1] == name)
                     + (f" xor = {{ {' '.join(rivals)} }}" if rivals else "") + " }\n")
    write("common/technologies/!studio.txt", "".join(lines) + "}\n")

    # The seas, as points on the map's picture
    seas = []
    for name, points, tr, en in table("seas.txt"):
        names[f"WORLD_SEA_{name}"] = (tr, en)
        seas.append(f"\t{name} = {{ {' '.join('{:.4f} {:.4f}'.format(*on_map(*map(float, p.split()))) for p in points.split(';'))} }}\n")
    write("map/seas.txt", NOTE + "seas = {\n" + "".join(seas) + "}\n")

    # Commanders
    lines = [NOTE, "characters = {\n"]
    for r in table("commanders.txt", "\n"):
        tag, people = r[0].split(":", 1)
        for text in people.split(";"):
            name, role, skill, traits = (p.strip() for p in text.split("|"))
            plain = unicodedata.normalize("NFKD", name.replace("ı", "i").replace("Ł", "L").replace("ł", "l")).encode("ascii", "ignore").decode()
            kind = {"l": "corps_commander", "m": "field_marshal", "s": "navy_leader"}[role]
            lines.append(f"\t{tag}_cmd_{re.sub(r'[^a-z]+', '_', plain.lower()).strip('_')} = {{ name = \"{name}\" {kind} = {{ skill = {skill} traits = {{ {traits} }} }} }}\n")
    write("common/characters/!studio_commanders.txt", "".join(lines) + "}\n")

    # Weapons and battalions
    weapons, units, archetype, before, kind = ["equipments = {\n"], ["sub_units = {\n"], "", "", ""
    for r in table("weapons.txt"):
        if r[0].startswith("= "):
            archetype, before, kind = r[0][2:], "", r[1]
            names[archetype] = (r[2], r[3])
            weapons.append(f"\t{archetype} = {{ is_archetype = yes is_buildable = no type = {kind} interface_category = {'interface_category_' + kind} }}\n")
        elif r[0].startswith("* "):
            name, group, men, days, width, hp, org, morale, speed, need, ground, tr, en = r
            name = name[2:]
            names[name] = (tr, en)
            place = re.findall(r"(\w+) (-?[\d.]+) (-?[\d.]+)", ground)
            needs = re.findall(r"(\w+) (\d+)", need)
            units.append(f"\t{name} = {{ group = {'support' if group == 'support' else 'infantry'} manpower = {men} training_time = {days} combat_width = {width} max_strength = {hp} max_organisation = {org} default_morale = {morale}"
                         + (f" maximum_speed = {speed}" if speed != "0" else "") + " need = { " + " ".join(f"{k} = {n}" for k, n in needs) + " }"
                         + "".join(f" {k} = {{ attack = {a} defence = {d} }}" for k, a, d in place) + " }\n")
        else:
            name, year, cost, res, fight, tr, en = r
            names[name] = (tr, en)
            pairs = lambda text: re.findall(r"(\w+) ([\d.]+)", text)
            weapons.append(f"\t{name} = {{ archetype = {archetype}" + (f" parent = {before}" if before else "") + f" year = {year} build_cost_ic = {cost} resources = {{ {' '.join(f'{k} = {n}' for k, n in pairs(res))} }}"
                           + "".join(f" {FULL[k]} = {n}" for k, n in pairs(fight)) + (f" type = {kind}" if kind in SEA else "") + " }\n")
            before = name
    write("common/units/equipment/!studio.txt", NOTE + "".join(weapons) + "}\n")
    write("common/units/!studio.txt", NOTE + "".join(units) + "}\n")
    known = {m for line in weapons for m in re.findall(r"^\t(\w+) =", line)}
    unknown = {g for t in techs.values() for g in t["gives"]} - known - buildings
    assert not unknown, unknown
    unused = known - {g for t in techs.values() for g in t["gives"]} - {m for line in weapons if "is_archetype" in line for m in re.findall(r"^\t(\w+) =", line)}
    assert not unused, f"no technology gives {unused}"

    # Laws, people, companies and spirits
    category, designer, lists = "", False, {}
    for r in table("ideas.txt"):
        if r[0].startswith("= "):
            category, *more = r[0][2:].split()
            lists[category] = ["\t\tlaw = yes\n"] if category in ("mobilization_laws", "economy", "trade_laws") else ["\t\tdesigner = yes\n"] if more else []
            continue
        name, when, what, tr, en = r
        usual, name = name.startswith("* "), name.removeprefix("* ")
        names[name] = (tr, en)
        research = re.findall(r"\br (\w+) ([\d.]+)", what)
        mods = re.sub(r"\br \w+ [\d.]+", "", what).strip()
        job = category != "country"
        against = "_drift" in mods and "NOT = { has_government" in when  # works for another kind of government
        wish = 0 if category in ("mobilization_laws", "economy", "trade_laws") else 1
        lists[category].append(f"\t\t{name} = {{" + (" default = yes" if usual else "") + (f" {when}" if when else "") + (f" cost = {100 if 'manufacturer' in category or 'concern' in category else 150}" if job else "")
                               + (" removal_cost = -1" if not wish else "") + (f" modifier = {{ {mods} }}" if mods else "")
                               + (f" research_bonus = {{ {' '.join(f'{k} = {n}' for k, n in research)} }}" if research else "") + (LAW_WISH.get(name, "") if not wish else " ai_will_do = { factor = 0.1 modifier = { factor = 0 is_historical_focus_on = yes } }" if against else " ai_will_do = { factor = 1 }" if job else "") + " }\n")
        for k, _n in research:
            assert any(k in t["cats"].split() for t in techs.values()), f"{name}: no technology is of the kind {k}"
    write("common/ideas/!studio.txt", NOTE + "ideas = {\n" + "".join(f"\t{c} = {{\n{''.join(body)}\t}}\n" for c, body in lists.items()) + "}\n")
    write("common/ideologies/!studio.txt", NOTE + """ideologies = {
	democratic = { types = { conservatism = { } liberalism = { } socialism = { } } color = { 60 110 190 } }
	communism = { types = { marxism = { } leninism = { } stalinism = { } anti_revisionism = { } } color = { 180 50 45 } }
	fascism = { types = { nazism = { } fascism_ideology = { } falangism = { } rexism = { } } color = { 120 85 60 } }
	neutrality = { types = { despotism = { } oligarchism = { } moderatism = { } centrism = { } } color = { 130 130 130 } }
}
""")
    write("common/bookmarks/!studio.txt", NOTE + "bookmarks = {\n" + "".join(f'\tbookmark = {{ name = "{name}" date = {date}.12{more} }}\n' for name, date, more in (("WORLD_1936", "1936.1.1", ""), ("WORLD_1939", "1939.8.14", " threat = 22"))) + "}\n")

    # The focus trees: one that every country has, and a branch of their own for some
    trees, tag, ids = {}, "", {}
    for r in table("focuses.txt"):
        if r[0].startswith("= "):
            tag = r[0][2:]
            trees[tag] = []
            continue
        name, after, place, days, icon, available, bypass, reward, tr, en = r
        parents, _x, rivals = after.partition("x ") if after.startswith("x ") or " x " in after else (after, "", "")
        x, y = place.split()
        ids[name] = tag
        names[name] = (tr, en)
        trees[tag].append((name, [p.split("/") for p in parents.split()], rivals.replace("x ", "").split(), x, y, int(days) / 7, icon, script(available), script(bypass), script(reward)))
    # What the computer prefers among them
    weights = {}
    for who, base, when in table("weights.txt"):
        changes = [c.partition("<") for c in when.split(" ; ") if c.strip()]
        text = f"base = {base}" + "".join(f" modifier = {{ factor = {n.strip()} {script(c.strip()).replace('history', 'is_historical_focus_on = yes')} }}" for n, _lt, c in changes)
        for name in who.split():
            assert name in ids and name not in weights, name
            weights[name] = text
    for tag, focuses in trees.items():
        lines = [NOTE, "focus_tree = {\n", f"\tid = {'world_tree' if tag == '*' else f'world_tree_{tag}'}\n", "\tcountry = { factor = 1 }\n" if tag == "*" else f"\tcountry = {{ factor = 0 modifier = {{ add = 10 tag = {tag} }} }}\n"]
        for name, parents, rivals, x, y, cost, icon, available, bypass, reward in focuses:
            for p in [*(p for group in parents for p in group), *rivals]:
                assert ids.get(p) == tag, (name, p)
            for i in re.findall(r"\badd_ideas = (\w+)|\b(?:add|remove)_idea = (\w+)", reward):
                assert "".join(i) in names, (name, i)
            lines.append(f"\tfocus = {{\n\t\tid = {name}\n\t\ticon = GFX_goal_{icon}\n\t\tx = {x}\n\t\ty = {y}\n\t\tcost = {cost:g}\n"
                         + "".join("\t\tprerequisite = { " + " ".join(f"focus = {p}" for p in group) + " }\n" for group in parents)
                         + (f"\t\tmutually_exclusive = {{ {' '.join(f'focus = {p}' for p in rivals)} }}\n" if rivals else "")
                         + (f"\t\tavailable = {{ {available} }}\n" if available else "") + (f"\t\tbypass = {{ {bypass} }}\n" if bypass else "")
                         + (f"\t\tai_will_do = {{ {weights[name]} }}\n" if name in weights else "")
                         + f"\t\tcompletion_reward = {{ {reward} }}\n\t}}\n")
        write(f"common/national_focus/{'world' if tag == '*' else tag}.txt", "".join(lines) + "}\n")

    # The focuses that go on and on
    lines = [NOTE, "continuous_focus_palette = {\n\tid = world_steady\n\tdefault = yes\n"]
    for name, available, cost, ai, change, tr, en in table("steady.txt"):
        names[name] = (tr, en)
        lines.append(f"\tfocus = {{\n\t\tid = {name}\n\t\tdaily_cost = {cost}\n" + (f"\t\tavailable = {{ {script(available)} }}\n" if available else "")
                     + f"\t\tmodifier = {{ {change} }}\n\t\tai_will_do = {{ {ai} }}\n\t}}\n")
    write("common/continuous_focus/!studio.txt", "".join(lines) + "}\n")

    # History of the others
    days, last = ["timeline = {\n"], 0
    for i, r in enumerate(table("timeline.txt")):
        date, who, what, only, tr, en = (r + [""] * 6)[:6]
        full, date = " full = yes" if date.endswith("+") else "", date.rstrip("+")
        now = int("".join(p.zfill(2) for p in date.split(".")))
        assert now >= last, date
        last = now
        if re.fullmatch(r"\w+", what):
            assert ids.get(what) == who, what
            days.append(f"\tday = {{ date = {date} tag = {who}{full} focus = {what}" + (f" available = {{ {script(only)} }}" if only else "") + " }\n")
        else:
            key = f"WORLD_day_{date.replace('.', '_')}_{who}"
            assert key not in names, key
            names[key] = (tr, en)
            days.append(f"\tday = {{ date = {date} tag = {who}{full} name = {key} available = {{ {script(only)} }} effect = {{ {script(what)} }} }}\n")
    write("history/timeline.txt", NOTE + "".join(days) + "}\n")

    for i, language in enumerate(("turkish", "english")):
        write(f"localisation/{language}/rules_l_{language}.yml", f"\ufeffl_{language}:\n" + "".join(f' {"WORLD_" * (" " in k or k == "Brigade") + k.replace(" ", "_")}:0 "{v[i]}"\n' for k, v in names.items()))
    print(len(techs), "technologies", len(known), "weapons", sum(map(len, lists.values())), "ideas", len(ids), "focuses", len(days) - 1, "days of history")


# How much a government wants a law, when the studio plays by itself
LAW_WISH = {name: f" ai_will_do = {{ factor = {n} }}" for name, n in {
    "disarmed_nation": 0, "volunteer_only": 1, "limited_conscription": 3, "extensive_conscription": 6, "service_by_requirement": 7, "all_adults_serve": 1, "scraping_the_barrel": 2,
    "undisturbed_isolation": 0, "isolation": 0, "civilian_economy": 1, "low_economic_mobilisation": 3, "partial_economic_mobilisation": 5, "war_economy": 8, "tot_economic_mobilisation": 9,
    "free_trade": 3, "export_focus": 2, "limited_exports": 1, "closed_economy": 0}.items()}


if __name__ == "__main__":
    main()
