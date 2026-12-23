#!/usr/bin/env python3
"""Builds the studio's ready-made world (../../world) from the tables beside this file and Natural Earth.

    python3 build.py FOLDER_WITH_THE_SHAPEFILES

The folder holds, each unpacked in a folder of its own name: ne_10m_admin_1_states_provinces, ne_10m_populated_places,
ne_10m_lakes and ne_50m_geography_regions_polys, all from naturalearthdata.com (public domain). Written are the map,
the states, the countries with their armies and leaders, and the names in both languages. The laws, technologies,
weapons and focuses come from rules.py, which runs at the end."""
from __future__ import annotations

import math
import re
import struct
import sys
import zlib
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

import geography as geo
import rules

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "world"
OWN_IDS = 5001  # states without a well-known number begin here
SLOTS = {"small_island": 1, "pastoral": 1, "rural": 2, "town": 4, "large_town": 5, "city": 6, "large_city": 8, "metropolis": 10, "megalopolis": 12}
MOST_BUILT = 20  # factories in one state: with 25 places at most, some stay free
MIDDLE_EAST = ("Turkey", "Syria", "Lebanon", "Israel", "Palestine", "Jordan", "Iraq", "Iran", "Saudi Arabia", "Yemen", "Oman", "United Arab Emirates", "Qatar", "Bahrain", "Kuwait", "Cyprus", "Northern Cyprus")
SPIRITS = {"SOV": "SOV_great_purge", "ENG": "ENG_memory_of_the_trenches", "FRA": "FRA_divided_republic", "USA": "USA_great_depression", "CHI": "CHI_army_of_warlords"}
SPIRITS_1939 = {"SOV": "", "ENG": "ENG_steady_resolve", "FRA": "FRA_divided_republic", "USA": "USA_recovery", "CHI": "CHI_reformed_army"}  # in their place
FACTIONS = {"Allies": "WORLD_allies", "Chinese United Front": "WORLD_united_front"}
DIVISION = {"inf": "Infantry Division", "cav": "Cavalry Division", "mot": "Motorized Division", "arm": "Armoured Division", "gar": "Brigade"}
LAWS = {"disarmed": "disarmed_nation", "volunteer": "volunteer_only", "limited": "limited_conscription", "extensive": "extensive_conscription", "all": "all_adults_serve",
        "undisturbed": "undisturbed_isolation", "civilian": "civilian_economy", "partial": "partial_economic_mobilisation", "war": "war_economy",
        "export": "export_focus", "closed": "closed_economy", "free": "free_trade"}
IDEOLOGIES = ("democratic", "communism", "fascism", "neutrality")
line = lambda *kinds: " ".join(f"{kind} = {{ x = {i // 5} y = {i % 5} }}" for i, kind in enumerate(kinds))
TEMPLATES = {
    "inf": f"regiments = {{ {line(*['infantry'] * 9)} }} support = {{ engineer = {{ x = 0 y = 0 }} artillery = {{ x = 0 y = 1 }} }}",
    "gar": f"regiments = {{ {line(*['infantry'] * 4)} }}",
    "cav": f"regiments = {{ {line(*['cavalry'] * 6)} }} support = {{ recon = {{ x = 0 y = 0 }} }}",
    "mot": f"regiments = {{ {line(*['motorized'] * 7)} }} support = {{ engineer = {{ x = 0 y = 0 }} recon = {{ x = 0 y = 1 }} }}",
    "arm": f"regiments = {{ {line(*['light_armor'] * 5, *['motorized'] * 4)} }} support = {{ engineer = {{ x = 0 y = 0 }} recon = {{ x = 0 y = 1 }} }}",
}
# What is known at the start, by the number of research slots; and more in 1939
FEW = ["infantry_weapons", "tech_support", "tech_engineers", "gw_artillery", "electronic_mechanical_engineering", "basic_machine_tools", "early_fighter"]
SOME = [*FEW, "infantry_weapons1", "tech_recon", "motorised_infantry", "gwtank", "early_light_tank", "tech_mountaineers", "early_destroyer", "early_bomber", "concentrated_industry", "construction1"]
MANY = [*SOME, "interwar_antiair", "early_submarine", "early_light_cruiser", "early_battleship", "early_heavy_cruiser", "radio", "fuel_refining", "transport"]
TECHS = {2: FEW, 3: SOME, 4: MANY}
TECHS_1939 = ["infantry_weapons1", "infantry_weapons2", "support_weapons", "interwar_artillery", "artillery1", "basic_light_tank", "motorised_infantry", "gwtank", "early_light_tank", "improved_machine_tools", "construction1", "concentrated_industry", "concentrated_industry2",
              "fighter1", "early_bomber", "mechanical_computing", "tech_recon"]


def rows(name: str) -> list[list[str]]:
    lines = (HERE / name).read_text(encoding="utf-8").splitlines()
    return [[p.strip() for p in line.split("|")] for line in lines if line.strip() and not line.startswith("#")]


def write(rel: str, text: str) -> None:
    target = OUT / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8", newline="\n")


def shares(total: int, weights: list[float], most: int = 99) -> list[int]:
    """Whole numbers that add up to `total`, in proportion to the weights."""
    given = [0] * len(weights)
    for _ in range(total):
        i = max(range(len(weights)), key=lambda k: weights[k] / (given[k] + 0.7) if given[k] < most else -1)
        given[i] += 1
    return given


def terrain_map(source: Path, world: dict) -> tuple[np.ndarray, list[str]]:
    kinds = ["plains", "forest", "hills", "mountain", "desert", "jungle", "marsh", "urban"]
    regions = geo.dbf(source / "ne_50m_geography_regions_polys/ne_50m_geography_regions_polys.dbf")
    borders = geo.shapes(source / "ne_50m_geography_regions_polys/ne_50m_geography_regions_polys.shp")
    ground = np.zeros((geo.HEIGHT, geo.WIDTH), np.uint8)
    lat = world["lat"][:, None]
    ground[((lat > 53) & (lat < 68.5)).repeat(geo.WIDTH, 1)] = 1
    jungle = {"SELVAS", "CONGO BASIN", "AMAZON BASIN", "Niger Delta", "Mekong Delta", "Irrawaddy Delta", "CHAÎNE ANNAMITIQUE"}
    not_desert = {"PUNJAB", "CAATINGAS"}
    hills = {"BRAZILIAN HIGHLANDS", "DECCAN PLATEAU", "KATANGA PLATEAU", "YUNGUI PLATEAU", "SHAN PLATEAU", "COLORADO PLATEAU", "ALTI-PLANICIE MEXICANA", "ALLEGHENY PLATEAU",
             "CUMBERLAND PLAT.", "GUIANA SHIELD", "Adamawa Plateau", "Bié Plateau", "Huíla Plateau", "KAZAKH UPLAND", "STANOVOY UPLAND", "Loess Plateau", "PENÍNSULA IBÉRICA",
             "MONGOLIAN PLATEAU", "Ozark Plateau", "FRASER PLATEAU", "CENTRAL SIBERIAN PLATEAU", "PUTORANA PLATEAU", "Aldan Upland", "Siwalik Hills", "Central Highlands",
             "Dabie Mts.", "Nan Ling Mts.", "Wuyi Mts.", "EASTERN GHATS", "WESTERN GHATS", "Vindhya Range", "APPALACHIAN MTS.", "Serra do Mar", "Serra Geral", "APPENNINI",
             "GREAT DIVIDING RANGE", "URAL MOUNTAINS", "PIEDMONT", "Lesser Khingan Range", "GREATER KHINGAN RANGE", "CARPATHIAN MOUNTAINS", "CRYSTAL MOUNTAINS"}
    high = {"PLATEAU OF TIBET", "ALTIPLANO"}
    layers = defaultdict(list)
    for r, parts in zip(regions, borders):
        name, kind = r["NAME"], r["FEATURECLA"]
        value = (5 if name in jungle else 2 if name in hills else 3 if name in high or kind == "Range/mtn" else
                 4 if kind == "Desert" and name not in not_desert else 6 if kind == "Wetlands" else 1 if kind == "Tundra" else None)
        if value is not None:
            layers[value] += [p for p in parts if geo.area(p) < 0]
    image = Image.fromarray(ground)
    layer = ImageDraw.Draw(image)
    for value in (5, 4, 6, 1, 2, 3):
        for ring in layers[value]:
            geo.draw(layer, ring, value)
    return np.asarray(image), kinds


def main(source: Path) -> None:
    towns_known = {r[0]: (float(r[1]), float(r[2])) for r in rows("places.txt")}
    old = {r[0]: (r[1], r[2]) for r in rows("names.txt")}
    world = geo.build(source, HERE / "lands.txt", towns_known, old)
    states, cell, zones = world["states"], world["cell"], world["zones"]
    ground, kinds = terrain_map(source, world)

    # The numbers of the states, and the towns that lie in each
    taken, following = {s["id"] for s in states if s["id"]}, OWN_IDS
    for s in states:
        if not s["id"]:
            while following in taken:
                following += 1
            s["id"], following = following, following + 1
    assert len({s["id"] for s in states}) == len(states)
    inside = defaultdict(list)
    for t in world["towns"]:
        if 0 <= t["xy"][1] < geo.HEIGHT and "land" in t:
            x, y = t["land"]
            if cell[y, x]:
                inside[int(cell[y, x]) - 1].append(t)
    town_name = lambda t: old.get(t["NAME"], (t["NAME_TR"] or t["NAME"], t["NAME_EN"] or t["NAME"]))
    provinces, first_of = [], []  # province number = place in the list + 10
    for i, s in enumerate(states):
        chosen = []
        if "city" in s:
            chosen.append({"x": s["xy"][0], "y": s["xy"][1], "names": old.get(s["city"]) or next((town_name(t) for t in inside[i] if t["NAME"] == s["city"]), (s["city"], s["city"])), "pop": s["pop"]})
        room = max(1, min(4, 1 + s["size"] // 260)) + (1 if s["size"] > 3000 else 0)
        for t in sorted(inside[i], key=lambda t: -t["pop"]):
            x, y = t["land"]
            if len(chosen) < room and all(math.hypot(c["x"] - x, c["y"] - y) > max(4, math.sqrt(s["size"]) / 3.2) for c in chosen):
                chosen.append({"x": x, "y": y, "names": town_name(t), "pop": t["pop"]})
        if not chosen:
            ys, xs = np.nonzero(cell == i + 1)
            chosen = [{"x": int(xs[len(xs) // 2]), "y": int(ys[len(ys) // 2]), "names": None, "pop": 0}]
        s["towns"] = chosen
        first_of.append(len(provinces))
        provinces += [{**c, "state": i} for c in chosen]
    first_of.append(len(provinces))

    picture = np.zeros_like(cell)
    ys, xs = np.nonzero(cell)
    which = cell[ys, xs] - 1
    order = np.argsort(which, kind="stable")
    ys, xs, which = ys[order], xs[order], which[order]
    edges = np.searchsorted(which, np.arange(len(states) + 1))
    bend_x, bend_y = geo.smooth_noise(11, 7), geo.smooth_noise(12, 7)
    for i, s in enumerate(states):
        y, x = ys[edges[i] : edges[i + 1]], xs[edges[i] : edges[i + 1]]
        own = provinces[first_of[i] : first_of[i + 1]]
        bend = math.sqrt(max(1, len(y)) / len(own)) * 0.12
        away = np.stack([(x + bend_x[y, x] * bend - p["x"]) ** 2 + (y + bend_y[y, x] * bend - p["y"]) ** 2 for p in own])
        picture[y, x] = first_of[i] + away.argmin(0) + 10
    sea = np.isin(np.arange(len(provinces) + 10), [1])
    picture[(cell == 0)] = 1
    picture[world["lake"] & (cell == 0)] = 2
    count = np.zeros((len(provinces) + 10, len(kinds)), np.int64)
    np.add.at(count, (picture.ravel(), ground.ravel()), 1)
    water = np.zeros(len(states) + 1, bool)
    for a, b in ((cell[1:], picture[:-1]), (cell[:-1], picture[1:]), (cell[:, 1:], picture[:, :-1]), (cell[:, :-1], picture[:, 1:])):
        water[np.unique(a[(a > 0) & sea[b]])] = True
    table = ["0;0;0;0;land;false;unknown;0", "1;0;0;1;sea;true;ocean;0", "2;0;0;2;lake;false;lakes;0"]
    for k, p in enumerate(provinces):
        n, size = k + 10, count[k + 10].sum()
        share = count[n] / max(1, size)
        kind = 7 if p["pop"] > 1.6e6 and size < 700 else 3 if share[3] > 0.45 else 2 if share[3] + share[2] > 0.4 else int(share.argmax())
        p["kind"] = kinds[kind]
        table.append(f"{n};0;{n >> 8};{n & 255};land;{'true' if water[p['state'] + 1] else 'false'};{p['kind']};1")
    h, w = picture.shape
    listed = ("\n".join(table) + "\n").encode()
    planes = np.stack([picture & 255, picture >> 8, np.zeros_like(picture)], 1).astype(np.uint8)  # row, colour, column
    changed = planes.copy()
    changed[1:] ^= planes[:-1]
    packed = zlib.compressobj(9, zlib.DEFLATED, 31)
    data = packed.compress(struct.pack("<III", w, h, len(listed)) + listed + changed.tobytes()) + packed.flush()
    (OUT / "map").mkdir(parents=True, exist_ok=True)
    (OUT / "map/provinces.gz").write_bytes(data)
    print("map", w, h, len(provinces), "provinces", len(data) // 1024, "KB")

    # People, factories and what lies in the ground
    by_place = defaultdict(list)
    for i, s in enumerate(states):
        for key in {geo.plain(s.get("city", "")), geo.plain(s["en"]), geo.plain(s["tr"])} - {""}:
            by_place[key].append(i)

    def state_at(place: str, owner: str = "") -> int:
        found = by_place.get(geo.plain(place)) or [i for i in range(len(states)) if any(t["names"] and geo.plain(t["names"][1]) == geo.plain(place) for t in states[i]["towns"])]
        found = [i for i in found if states[i]["owner"] == owner] or found
        if not found:
            unknown.append(place)
        return found[0] if found else 0

    def check() -> None:
        assert not unknown, f"no state for {unknown}"

    unknown: list[str] = []

    riches = defaultdict(dict)
    for line in (HERE / "riches.txt").read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            what, places = line.split("=")
            for place in places.split(","):
                name, amount = place.strip().rsplit(" ", 1)
                i = next((i for i in by_place.get(geo.plain(name), [])), None)
                i = state_at(name) if i is None else i
                riches[i][what.strip()] = riches[i].get(what.strip(), 0) + float(amount)
    check()
    land = defaultdict(list)
    for i, s in enumerate(states):
        land[s["zone"]].append(i)
    for z, zone in enumerate(zones, 1):
        own = land[z]
        crowd = [sum(max(t["pop"], 4000) ** 0.75 for t in inside[i]) + 4000 for i in own]
        room = [states[i]["size"] ** 0.55 for i in own]
        weight = [0.7 * c / sum(crowd) + 0.3 * r / sum(room) for c, r in zip(crowd, room)]
        towns = [(sum(max(t["pop"], 4000) ** 0.9 for t in inside[i]) + 1) * riches[i].pop("industry", 1) for i in own]
        built = zip(*(shares(n, [t if name != "dockyard" or water[i + 1] else 0 for t, i in zip(towns, own)], 14)
                      for name, n in zip(("industrial_complex", "arms_factory", "dockyard"), zone.factories)))
        for i, w_, (civ, mil, nav) in zip(own, weight, built):
            s = states[i]
            s["people"] = max(200, int(zone.people * 1e6 * w_))
            s["built"] = {"industrial_complex": civ, "arms_factory": mil, "dockyard": nav if water[i + 1] else 0}
            wealth = sum(zone.factories) / max(0.05, zone.people)
            s["roads"] = max(1, min(5, round(0.6 + 1.6 * wealth ** 0.45 + 0.35 * math.log10(max(1, s["people"] / max(1, s["size"]) / 100)))))

    # No state holds more factories than it has places for: what is too much goes to the next ones of the country.
    for t in sorted({s["owner"] for s in states}):
        own = sorted((s for s in states if s["owner"] == t), key=lambda s: -s["people"])
        for s in own:
            while sum(s["built"].values()) > MOST_BUILT:
                k = max(("industrial_complex", "arms_factory", "dockyard"), key=s["built"].get)
                to = min((x for x in own if k != "dockyard" or water[states.index(x) + 1]), key=lambda x: (sum(x["built"].values()) + 1) / (x["people"] + 1))
                if to is s:
                    break
                s["built"][k] -= 1
                to["built"][k] += 1

    def category(s: dict) -> str:
        n, people = sum(s["built"].values()), s["people"]
        if s["size"] < 40 and people < 400000:
            return "tiny_island" if not n else "small_island"
        for limit, need, name in ((9e6, 9, "megalopolis"), (6e6, 7, "metropolis"), (3.5e6, 5, "large_city"), (2e6, 4, "city"), (1e6, 3, "large_town"), (4e5, 2, "town"), (1.2e5, 1, "rural")):
            if people * (0.35 + 0.13 * s["roads"]) >= limit or n >= need:
                return name
        return "pastoral" if people > 15000 else "wasteland"

    def more(value: str) -> dict[str, str]:
        found = {}
        for part in re.split(r",\s*(?=\w+ = )", value):
            if " = " in part:
                k, v = part.split(" = ", 1)
                found[k] = v.strip()
        return found

    dated, second = defaultdict(list), {}
    for r in rows("later.txt"):
        if re.match(r"\d", r[0]):
            for city in r[2].split(","):
                dated[state_at(city.strip())].append((r[0], r[1], r[3]))
        else:
            second[r[0]] = r
    countries = {r[0]: r for r in rows("countries.txt")}
    capital = {}
    for tag, r in countries.items():
        if len(r) > 4:
            capital[tag] = state_at(r[4], tag)
            if states[capital[tag]]["owner"] != tag:
                unknown.append(f"{tag}: {r[4]}")
        elif own := [i for i, s in enumerate(states) if tag in s["cores"]]:
            capital[tag] = max(own, key=lambda i: states[i]["people"])
    for tag, r in second.items():
        if "capital" in more(r[9]):
            capital[tag] = state_at(more(r[9])["capital"])
    check()
    missing = {t for s in states for t in (s["owner"], *s["cores"])} - countries.keys()
    assert not missing, missing
    chief = set(capital[t] for t, r in countries.items() if len(r) > 4)

    check()
    text = ["# Made by tools/world/build.py. Numbers up to 1000 are the well-known ones of the game, the others are the studio's own.\n"]
    turkish, english = {}, {}
    for i, s in enumerate(states):
        n, key = s["id"], f"STATE_{s['id']}"
        turkish[key], english[key] = s["tr"], s["en"]
        mine = provinces[first_of[i] : first_of[i + 1]]
        lines = [f"state = {{ id = {n} name = \"{key}\" manpower = {s['people']} state_category = {category(s)}"]
        if riches[i]:
            lines.append("\tresources = { " + " ".join(f"{k} = {v:g}" for k, v in riches[i].items()) + " }")
        lines.append("\thistory = { owner = " + s["owner"] + "".join(f" add_core_of = {c}" for c in s["cores"]))
        for k, p in enumerate(mine):
            province = first_of[i] + k + 10
            if p["names"]:
                worth = min(20, int((p["pop"] / 1e5) ** 0.62) + (k == 0))
                worth = 40 if k == 0 and i in chief and s["owner"] in ("GER", "ITA", "JAP", "SOV", "ENG", "FRA", "USA") else 15 + worth if k == 0 and i in chief else worth
                turkish[f"VICTORY_POINTS_{province}"], english[f"VICTORY_POINTS_{province}"] = p["names"]
                if worth:
                    lines.append(f"\t\tvictory_points = {{ {province} {worth} }}")
        built = {"infrastructure": s["roads"], **{k: v for k, v in s["built"].items() if v}}
        big = max((p["pop"] for p in mine), default=0)
        if s["roads"] > 2 or i in chief:
            built["air_base"] = min(8, s["roads"] + (i in chief) * 2)
        port = f" {first_of[i] + 10} = {{ naval_base = {max(1, min(10, round((big / 1.5e5) ** 0.6) + 1 + s['built']['dockyard'] // 2))} }}" if water[i + 1] and big > 20000 else ""
        lines.append("\t\tbuildings = { " + " ".join(f"{k} = {v}" for k, v in built.items()) + port + " }")
        lines += [f"\t\t{date} = {{ owner = {new}{''.join(f' add_core_of = {c}' for c in cores.split())} }}" for date, new, cores in dated[i]]
        if (extra := sum(s["built"].values()) + 2 - SLOTS.get(category(s), 0)) > 2:  # the great cities have more places than others of their kind
            lines[lines.index(next(x for x in lines if x.startswith("\thistory")))] += f" add_extra_state_shared_building_slots = {extra}"
        text.append("\n".join(lines) + "\n\t}\n\tprovinces = { " + " ".join(str(first_of[i] + k + 10) for k in range(len(mine))) + " }\n}\n")
    write("history/states/!studio.txt", "".join(text))

    # The continent of every state, by the country of today that most of it lies in. Russia ends at the Urals.
    continent = {}
    for r in geo.dbf(source / "ne_10m_admin_0_countries" / "ne_10m_admin_0_countries.dbf"):
        name = {"Oceania": "australia", "Seven seas (open ocean)": r["REGION_UN"].replace("Americas", "south_america")}.get(r["CONTINENT"], r["CONTINENT"])
        continent[r["ADM0_A3"]] = "middle_east" if r["ADMIN"] in MIDDLE_EAST else name.lower().replace(" ", "_")
    unit, most = world["unit"], {}
    on = (cell > 0) & (unit > 0)
    for (i, u), n in zip(*(x.tolist() for x in np.unique(np.stack([cell[on], unit[on]], 1), axis=0, return_counts=True))):
        most[i] = max(most.get(i, (0, 0)), (n, u))
    lies = defaultdict(list)
    for i, s in enumerate(states, 1):
        of = world["units"][most[i][1] - 1]["adm0_a3"] if i in most else ""
        lies["asia" if of == "RUS" and not 0 < s["xy"][0] / geo.SCALE + geo.WEST < 60 else continent.get(of, "")].append(s["id"])
    print("without a continent:", [s["tr"] for s in states if s["id"] in lies[""]])
    write("map/continents.txt", "# Made by tools/world/build.py.\n" + "".join(f"{k} = {{ {' '.join(map(str, v))} }}\n" for k, v in sorted(lies.items()) if k))

    # Which states touch, for the armies at the borders
    touch = defaultdict(set)
    for a, b in ((cell[1:], cell[:-1]), (cell[:, 1:], cell[:, :-1])):
        hit = (a != b) & (a > 0) & (b > 0)
        for p, q in np.unique(np.stack([a[hit], b[hit]], 1), axis=0).tolist():
            touch[p - 1].add(q - 1)
            touch[q - 1].add(p - 1)

    def army(tag: str, divisions: list[int], fleet: list[int], abroad: list[tuple[int, int]], owner: list[str], support: float = 0) -> str:
        own = [i for i in range(len(states)) if owner[i] == tag]
        home = [i for i in own if tag in states[i]["cores"]] or own
        out = {j: 1 for j, _n in abroad}
        border = [i for i in home if any(owner[j] != tag for j in touch[i])]
        weight = {i: 1 + (3 if i in border else 0) + (3 if i == capital[tag] else 0) + states[i]["people"] / 3e6 for i in home if i not in out}
        weight = weight or {own[0]: 1}
        small = divisions[0] <= 2
        kinds_ = ["gar"] * divisions[0] if small else ["inf"] * divisions[0]
        kinds_ += ["cav"] * divisions[1] + ["mot"] * divisions[2] + ["arm"] * divisions[3]
        places = [i for i, n in abroad for _ in range(n)]
        spots = list(weight)
        for i, n in zip(spots, shares(max(0, len(kinds_) - len(places)), [weight[i] for i in spots])):
            places += [i] * n
        lines = [f"division_template = {{ name = \"{DIVISION[k]}\" {TEMPLATES[k]} }}" for k in dict.fromkeys(kinds_)]
        lines.append("units = {")
        lines += [f"\tdivision = {{ location = {first_of[i] + 10} division_template = \"{DIVISION[k]}\" }}" for k, i in zip(kinds_, places)]
        planes, capital_ships, escorts, submarines = fleet
        ships = {"battleship": round(capital_ships * 0.6), "heavy_cruiser": round(capital_ships * 0.4) + escorts // 14, "light_cruiser": escorts // 6}
        ships["destroyer"], ships["submarine"] = escorts - ships["light_cruiser"] - escorts // 14, submarines
        if any(ships.values()):
            lines.append("\tfleet = { task_force = {")
            lines += [f"\t\t{' '.join(['ship = { definition = ' + kind + ' }'] * n)}" for kind, n in ships.items() if n]
            lines.append("\t} }")
        lines.append("}")
        if planes:
            wings = {"fighter_equipment_0": round(planes * 0.6), "CAS_equipment_1": round(planes * support)}
            wings["tac_bomber_equipment_0"] = planes - sum(wings.values())
            lines.append(f"air_wings = {{ {states[capital[tag]]['id']} = {{ {' '.join(f'{k} = {{ owner = {tag} amount = {n} }}' for k, n in wings.items() if n)} }} }}")
        n = len(kinds_)
        lines.append("instant_effect = {\n" + "\n".join(f"\tadd_equipment_to_stockpile = {{ type = {k} amount = {round(v * n)} producer = {tag} }}" for k, v in
                     (("infantry_equipment_0", 90), ("artillery_equipment_1", 3), ("support_equipment_1", 3))) + "\n}")
        return "\n".join(lines) + "\n"

    def places_of(value: str) -> list[tuple[int, int]]:
        return [(state_at(p.strip().rsplit(" ", 1)[0]), int(p.strip().rsplit(" ", 1)[1])) for p in value.split(",") if p.strip()]

    # The countries: laws, votes, leaders, armies; and once more as they stood in August 1939.
    people = {}

    def person(tag: str, name: str, kind: str) -> str:
        key = f"{tag}_{re.sub(r'[^a-z]+', '_', geo.unaccent(name)).strip('_')}"
        people.setdefault(key, (name, []))[1].append(kind)
        return key

    def start(tag: str, party: str, votes: str, leader: str, kind: str, values: str, laws: str, oob: str) -> list[str]:
        calm, eager = values.split()
        vote = 'last_election = "1935.6.7" election_frequency = 48 elections_allowed = yes' if party == "democratic" else "elections_allowed = no"
        key = person(tag, leader, kind)
        return [f'oob = "{oob}"', f"set_stability = {int(calm) / 100}", f"set_war_support = {int(eager) / 100}",
                f"set_politics = {{ ruling_party = {party} {vote} }}",
                "set_popularities = { " + " ".join(f"{k} = {v}" for k, v in zip(IDEOLOGIES, votes.split())) + " }",
                "add_ideas = { " + " ".join(LAWS[x] for x in laws.split()) + " }", f"recruit_character = {key}"]

    numbers = lambda value: [int(n) for n in value.split()]
    known = {tag: r for tag, r in countries.items() if len(r) > 4}
    lords = {tag: more(r[14])["lord"].split() for tag, r in known.items() if "lord" in more(r[14])}

    def ties(tag: str, extra: dict[str, str]) -> list[str]:
        lines = [f"declare_war_on = {{ target = {t} type = annex_everything }}" for t in extra.get("war", "").split()]
        lines += [f"create_faction = {FACTIONS[extra['faction']]}"] if extra.get("faction") else []
        lines += [f"add_to_faction = {t}" for t in extra.get("with", "").split()]
        return lines + [f"give_guarantee = {t}" for t in extra.get("guard", "").split() if t != "none"]

    then = [s["owner"] for s in states]
    for i, changes in dated.items():
        if changes:
            then[i] = max(changes, key=lambda c: [int(n) for n in c[0].split(".")])[1]
    for tag, r in sorted(countries.items()):
        for table, name in ((turkish, r[1]), (english, r[2])):
            table[tag] = table[f"{tag}_DEF"] = name
        lines = [f"capital = {states[capital[tag]]['id']}"] if tag in capital else []
        if tag in known:
            extra = more(r[14])
            lines += start(tag, *r[5:11], f"{tag}_1936")
            lines += [f"add_ideas = {SPIRITS[tag]}"] if tag in SPIRITS else []
            lines += [f"set_research_slots = {r[11]}", "set_technology = { " + " ".join(f"{t} = 1" for t in TECHS[int(r[11])]) + " }"]
            lines += ties(tag, {**extra, "faction": extra.get("faction", "") if tag == "ENG" else ""} if extra.get("faction") and tag != "ENG" else extra)
            lines += ["add_to_faction = " + t for t, o in known.items() if tag == "ENG" and t != "ENG" and more(o[14]).get("faction") == extra.get("faction")]
            lines += [f"set_autonomy = {{ target = {t} autonomy_state = autonomy_{kind} }}" for t, (lord, kind) in lords.items() if lord == tag]
            write(f"history/units/{tag}_1936.txt", army(tag, numbers(r[12]), numbers(r[13]), places_of(extra.get("at", "")), [s["owner"] for s in states], float(extra.get("cas", 0))))
        if tag in second:
            q = second[tag]
            extra = more(q[9])
            block = start(tag, *q[1:7], f"{tag}_1939") + ties(tag, extra)
            block += ["set_technology = { " + " ".join(f"{t} = 1" for t in TECHS_1939) + " }"] if tag in known else []
            if tag in SPIRITS and SPIRITS[tag] != SPIRITS_1939[tag]:
                block += [f"remove_ideas = {SPIRITS[tag]}"] + ([f"add_ideas = {SPIRITS_1939[tag]}"] if SPIRITS_1939[tag] else [])
            block += [f"set_autonomy = {{ target = {t} autonomy_state = autonomy_{more(o[9])['lord'].split()[1]} }}" for t, o in second.items() if more(o[9]).get("lord", "").startswith(tag)]
            lines += ["1939.8.14 = {", *(f"\t{x}" for x in block), "}"]
            write(f"history/units/{tag}_1939.txt", army(tag, numbers(q[7]), numbers(q[8]), places_of(extra.get("at", "")), then, float(extra.get("cas", 0))))
        write(f"history/countries/{tag} - {r[2]}.txt", "\n".join(lines) + "\n")

    check()
    write("common/country_tags/!studio.txt", "".join(f'{t} = "countries/{r[2]}.txt"\n' for t, r in countries.items()))
    write("common/countries/colors.txt", "".join(f"{t} = {{ color = rgb {{ {r[3]} }} }}\n" for t, r in countries.items()))
    write("common/characters/!studio.txt", "characters = {\n" + "".join(
        f"\t{key} = {{ name = \"{name}\"" + "".join(f" country_leader = {{ ideology = {kind} }}" for kind in dict.fromkeys(kinds_)) + " }\n" for key, (name, kinds_) in sorted(people.items())) + "}\n")
    for language, table in (("english", english), ("turkish", turkish)):
        write(f"localisation/{language}/names_l_{language}.yml", f"\ufeffl_{language}:\n" + "".join(f' {k}:0 "{v}"\n' for k, v in table.items()))
    print(len(states), "states", len(known), "countries", sum(s["people"] for s in states) // 10**6, "million people")
    rules.main()


if __name__ == "__main__":
    main(Path(sys.argv[1]))
