"""The land of the ready-made world: from the borders of today's regions to states, provinces and towns of 1936.

Reads the shapefiles of Natural Earth (public domain, naturalearthdata.com) and lands.txt. Needs numpy and Pillow,
which the studio itself does not: this runs only when the world is built anew."""
from __future__ import annotations

import math
import re
import struct
import unicodedata
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

WIDTH = 2816
WEST = -169.6            # the map begins in the Bering Strait
NORTH, SOUTH = 77.9, -56.0
SCALE = WIDTH / 360.0
miller = lambda lat: 1.25 * math.log(math.tan(math.pi / 4 + 0.4 * math.radians(lat)))
TOP = miller(NORTH)
HEIGHT = int((TOP - miller(SOUTH)) * WIDTH / (2 * math.pi))


def to_xy(lon: float, lat: float) -> tuple[float, float]:
    x = (lon - WEST) % 360 * SCALE
    return x, (TOP - miller(max(-85, min(85, lat)))) * WIDTH / (2 * math.pi)


def latitude_of_rows() -> np.ndarray:
    m = TOP - (np.arange(HEIGHT) + 0.5) * 2 * math.pi / WIDTH
    return np.degrees(2.5 * (np.arctan(np.exp(0.8 * m)) - math.pi / 4))


def unaccent(name: str) -> str:
    table = str.maketrans({"ł": "l", "Ł": "l", "ı": "i", "ø": "o", "Ø": "o", "đ": "d", "æ": "ae", "ß": "ss"})
    text = unicodedata.normalize("NFD", name.translate(table))
    return "".join(c for c in text if not unicodedata.combining(c)).lower()


def plain(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unaccent(name))


def dbf(path: Path) -> list[dict]:
    data = path.read_bytes()
    count, head, size = struct.unpack("<IHH", data[4:12])
    fields, at = [], 32
    while data[at] != 0x0D:
        fields.append((data[at : at + 11].split(b"\0")[0].decode(), data[at + 16]))
        at += 32
    rows = []
    for i in range(count):
        o, row = head + i * size + 1, {}
        for name, n in fields:
            row[name] = data[o : o + n].decode("utf-8", "replace").strip(" \0")
            o += n
        rows.append(row)
    return rows


def shapes(path: Path) -> list[list[list[tuple[float, float]]]]:
    data, at, found = path.read_bytes(), 100, []
    while at < len(data):
        n = struct.unpack(">I", data[at + 4 : at + 8])[0] * 2
        body, at = data[at + 8 : at + 8 + n], at + 8 + n
        if struct.unpack("<I", body[:4])[0] in (0, 1):
            found.append([])
            continue
        parts, points = struct.unpack("<2I", body[36:44])
        starts = [*struct.unpack(f"<{parts}I", body[44 : 44 + 4 * parts]), points]
        xy = np.frombuffer(body, "<f8", 2 * points, 44 + 4 * parts).reshape(-1, 2)
        found.append([xy[starts[k] : starts[k + 1]] for k in range(parts)])
    return found


def area(ring) -> float:
    x, y = ring[:, 0], ring[:, 1]
    return float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2  # negative: an outer ring


def draw(layer: ImageDraw.ImageDraw, ring, value: int) -> None:
    points = [to_xy(lon, lat) for lon, lat in ring]
    xs = [p[0] for p in points]
    if max(xs) - min(xs) < WIDTH / 2:
        layer.polygon(points, fill=value)
        return
    for shift in (0, -WIDTH):  # it lies across the edge of the map
        layer.polygon([(x + (WIDTH if x < WIDTH / 2 else 0) + shift, y) for x, y in points], fill=value)


class Zone:
    def __init__(self, owner, cores, count, places):
        self.owner, self.cores, self.count, self.places, self.towns, self.seeds = owner, cores.split(), count, places, [], []
        self.people, self.factories = 0.0, [0, 0, 0]  # in millions; civilian, military, dockyards


def read_lands(path: Path) -> list[Zone]:
    zones = []
    for line in path.read_text(encoding="utf-8").splitlines():
        parts = [p.strip() for p in line[1:].split("|")]
        if line.startswith("= "):
            zones.append(Zone(parts[0], parts[1], parts[2], [p.strip() for p in parts[3].split(";")]))
            zones[-1].people, zones[-1].factories = float(parts[4]), [int(n) for n in parts[5].split()]
        elif line.startswith("+ "):
            city, name, english, number, cores = (parts + [""] * 4)[:5]
            zones[-1].towns.append({"city": city, "tr": name, "en": english or name, "id": int(number or 0), "cores": [*zones[-1].cores, *cores.split()]})
    return zones


def smooth_noise(seed: int, cell: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    small = Image.fromarray(rng.standard_normal((HEIGHT // cell + 3, WIDTH // cell + 3)).astype("f4"))
    return np.asarray(small.resize((WIDTH, HEIGHT), Image.BICUBIC))


def components(cells: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Connected pieces of equal value: the piece of every point, and the size of every piece."""
    h, w = cells.shape
    starts = np.ones_like(cells, dtype=bool)
    starts[:, 1:] = cells[:, 1:] != cells[:, :-1]
    run = np.cumsum(starts.ravel()).reshape(h, w) - 1
    parent = list(range(int(run[-1, -1]) + 1))

    def top(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    same = cells[1:] == cells[:-1]
    pairs = np.unique(np.stack([run[:-1][same], run[1:][same]], 1), axis=0)
    for a, b in pairs.tolist():
        a, b = top(a), top(b)
        if a != b:
            parent[max(a, b)] = min(a, b)
    roots = np.array([top(i) for i in range(len(parent))])
    _names, label = np.unique(roots, return_inverse=True)
    piece = label[run]
    return piece, np.bincount(piece.ravel())


def build(source: Path, lands: Path, places_more: dict[str, tuple[float, float]], old_names: dict[str, tuple[str, str]]):
    file = lambda name, end: source / name / f"{name}{end}"
    units = dbf(file("ne_10m_admin_1_states_provinces", ".dbf"))
    borders = shapes(file("ne_10m_admin_1_states_provinces", ".shp"))
    towns = dbf(file("ne_10m_populated_places", ".dbf"))
    lat_row = latitude_of_rows()
    lon_col = (np.arange(WIDTH) + 0.5) / SCALE + WEST

    # Every region of today, the small ones last: they lie inside the large ones.
    image = Image.new("I", (WIDTH, HEIGHT), 0)
    layer = ImageDraw.Draw(image)
    rings = [(-area(r), i + 1, r) for i, parts in enumerate(borders) for r in parts if units[i]["admin"] != "Antarctica" and area(r) < 0]
    for _size, value, ring in sorted(rings, key=lambda r: -r[0]):
        draw(layer, ring, value)
    unit = np.asarray(image).copy()

    # The lakes that one can see
    image = Image.new("L", (WIDTH, HEIGHT), 0)
    layer = ImageDraw.Draw(image)
    for parts in shapes(file("ne_10m_lakes", ".shp")):
        for ring in parts:
            if area(ring) < -0.12:
                draw(layer, ring, 1)
    lake = np.asarray(image).astype(bool)

    # The zone of every point: whole countries, then regions, then boxes of degrees
    zones = read_lands(lands)
    by_admin = defaultdict(list)
    for i, u in enumerate(units):
        by_admin[u["admin"]].append(i + 1)
    zone_of_unit = np.zeros(len(units) + 1, np.int16)
    named, boxes = [], []
    for z, zone in enumerate(zones, 1):
        for place in zone.places:
            if m := re.fullmatch(r"(.+?) \[(.+)\]", place):
                boxes.append((z, m[1], [float(v) for v in m[2].split()]))
                assert m[1] in by_admin, place
            elif ": " in place:
                admin, wanted = place.split(": ", 1)
                wanted = {plain(w) for w in wanted.split(", ")}
                hits = [i for i in by_admin[admin] if plain(units[i - 1]["name"]) in wanted]
                missing = wanted - {plain(units[i - 1]["name"]) for i in hits}
                assert not missing, (admin, missing)
                named.append((z, hits))
            else:
                assert place in by_admin, place
                zone_of_unit[by_admin[place]] = z
    for z, hits in named:
        zone_of_unit[hits] = z
    zone = zone_of_unit[unit]
    for z, admin, (west, east, south, north) in boxes:
        inside = np.isin(unit, by_admin[admin]) & (lon_col >= west) & (lon_col <= east) & (lat_row >= south)[:, None] & (lat_row <= north)[:, None]
        zone[inside] = z
    zone[lake] = 0
    # The two Diomede islands are one spot at this size: armies would walk from Asia to America.
    zone[((lat_row > 65.5) & (lat_row < 66))[:, None] & (lon_col > -169.3) & (lon_col < -168.7)] = 0
    left = sorted({units[i - 1]["admin"] for i in np.unique(unit[(zone == 0) & ~lake]) if i})
    print("land of nobody:", ", ".join(left))

    # Towns: where they are, by any of their names
    index = defaultdict(list)
    for t in towns:
        t["at"] = (float(t["LONGITUDE"]), float(t["LATITUDE"]))
        t["pop"] = max(float(t["POP_MAX"] or 0), 1000)
        t["xy"] = tuple(int(v) for v in to_xy(*t["at"]))
        for key in {plain(n) for f in ("NAME", "NAMEASCII", "NAMEALT", "NAME_EN") for n in t[f].split("|")}:
            index[key].append(t)
    rx, ry = np.meshgrid(range(-14, 15), range(-14, 15))
    order = np.argsort((rx**2 + ry**2).ravel())
    near_x, near_y = rx.ravel()[order], ry.ravel()[order]

    def zone_at(xy, only=None):
        """The zone at a town: the nearest land, since harbours often lie a point off the coast."""
        x, y = np.clip(xy[0] + near_x, 0, WIDTH - 1), np.clip(xy[1] + near_y, 0, HEIGHT - 1)
        found = zone[y, x]
        hit = np.flatnonzero(found == only if only else found)
        reach = near_x[hit[:1]] ** 2 + near_y[hit[:1]] ** 2
        return (int(found[hit[0]]), int(x[hit[0]]), int(y[hit[0]])) if len(hit) and (only or reach[0] <= 9) else (0, *xy)

    states = []       # {owner, cores, tr, en, id, at (lon, lat), xy, zone}
    cell = np.zeros((HEIGHT, WIDTH), np.int32)
    warp_x, warp_y = smooth_noise(7, 9), smooth_noise(8, 9)
    counts = np.bincount(zone.ravel(), minlength=len(zones) + 1)
    in_zone = defaultdict(list)
    for t in towns:
        if 0 <= t["xy"][1] < HEIGHT:
            z, x, y = zone_at(t["xy"])
            t["land"] = (x, y)
            in_zone[z].append(t)
    problems = []

    def stamp(z, lon, lat):  # an island too small for the picture gets a few points
        x, y = (int(v) for v in to_xy(lon, lat))
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                if dx * dx + dy * dy <= 5 and 0 <= y + dy < HEIGHT and zone[y + dy, (x + dx) % WIDTH] in (0, z):
                    zone[y + dy, (x + dx) % WIDTH] = z

    for z, zn in enumerate(zones, 1):
        if zn.count == "each":
            continue
        seeds = []
        for t in zn.towns:
            key = plain(t["city"])
            if t["city"] in places_more:
                at, big = places_more[t["city"]], 20000
            else:
                hits = [h for h in index.get(key, []) if zone_at(h["xy"])[0] == z] or [h for h in index.get(key, []) if zone_at(h["xy"], z)[0] == z]
                hits = hits or ([h for h in index.get(key, []) if counts[z] < 60 and h["ADM0NAME"] and any(h["ADM0NAME"] in p for p in zn.places)])
                if not hits:
                    problems.append((zn.owner, t["city"], [(h["ADM0NAME"], h["at"]) for h in index.get(key, [])][:3]))
                    continue
                best = max(hits, key=lambda h: h["pop"])
                at, big = best["at"], best["pop"]
            if zone_at(tuple(int(v) for v in to_xy(*at)), z)[0] != z or counts[z] < 14:
                stamp(z, *at)
            seeds.append({**t, "at": at, "pop": big, "xy": zone_at(tuple(int(v) for v in to_xy(*at)), z)[1:]})
        want = max(int(zn.count), len(seeds))
        pool = [t for t in in_zone[z] if t["pop"] > 5000] or in_zone[z]
        while len(seeds) < want and pool:
            far = lambda t: min((math.hypot((t["at"][0] - s["at"][0]) * math.cos(math.radians(t["at"][1])), t["at"][1] - s["at"][1]) for s in seeds), default=30)
            best = max(pool, key=lambda t: t["pop"] ** 0.3 * far(t))
            if far(best) < 0.2:
                break
            tr, en = old_names.get(best["NAME"], (best["NAME_TR"] or best["NAME"], best["NAME_EN"] or best["NAME"]))
            seeds.append({"city": best["NAME"], "tr": tr, "en": en, "id": 0, "at": best["at"], "pop": best["pop"], "xy": best["land"]})
        if not seeds:
            problems.append((zn.owner, "no town at all", zn.places))
            continue
        zn.seeds = seeds

    counts = np.bincount(zone.ravel(), minlength=len(zones) + 1)
    all_units = np.unique(unit)
    place_y, place_x = np.nonzero(zone)
    values = zone[place_y, place_x]
    by_zone = np.argsort(values, kind="stable")
    place_y, place_x, values = place_y[by_zone], place_x[by_zone], values[by_zone]
    edges = np.searchsorted(values, np.arange(1, len(zones) + 2))
    for z, zn in enumerate(zones, 1):
        ys, xs = place_y[edges[z - 1] : edges[z]], place_x[edges[z - 1] : edges[z]]
        if not len(ys):
            problems.append((zn.owner, "no land", zn.places))
            continue
        mine = unit[ys, xs]
        lon, lat = lon_col[xs], lat_row[ys]
        if zn.count != "each" and not zn.seeds:
            continue
        if zn.count == "each":
            names, back, size = np.unique(mine, return_inverse=True, return_counts=True)
            middle = [(float(lon[back == k].mean()), float(lat[back == k].mean())) for k in range(len(names))]
            large = [k for k in range(len(names)) if size[k] >= 12 and names[k]]
            to = np.zeros(len(names), int)
            for k in range(len(names)):
                to[k] = k if k in large else min(large, key=lambda j: (middle[j][0] - middle[k][0]) ** 2 + (middle[j][1] - middle[k][1]) ** 2)
            first = {}
            for k in large:
                u = units[names[k] - 1]
                states.append({"owner": zn.owner, "cores": zn.cores, "tr": u["name_tr"] or u["name"], "en": u["name_en"] or u["name"], "id": 0, "zone": z, "at": middle[k]})
                first[k] = len(states)
            cell[ys, xs] = np.array([first[t] for t in to])[back]
            continue
        base = len(states)
        states += [{"owner": zn.owner, "cores": zn.cores, "zone": z, **s} for s in zn.seeds]
        if len(zn.seeds) == 1:
            cell[ys, xs] = base + 1
            continue
        # Whole regions go to the nearest seed; large ones, and those with two seeds, are cut between them.
        sx, sy = np.array([s["at"][0] for s in zn.seeds]), np.array([s["at"][1] for s in zn.seeds])
        spread = math.sqrt(len(ys) / len(zn.seeds)) / SCALE  # usual distance of two seeds in degrees
        wx, wy = lon + warp_x[ys, xs] * spread * 0.13, lat + warp_y[ys, xs] * spread * 0.09
        best, choice = np.full(len(ys), 1e9), np.zeros(len(ys), int)
        for k in range(len(sx)):
            d = ((wx - sx[k] + 180) % 360 - 180) * np.cos(np.radians(lat))
            d = d * d + (wy - sy[k]) ** 2
            closer = d < best
            best[closer], choice[closer] = d[closer], k
        names, back, size = np.unique(mine, return_inverse=True, return_counts=True)
        seed_units = defaultdict(list)
        for k, s in enumerate(zn.seeds):
            x, y = s["xy"]
            seed_units[int(unit[y, x])].append(k)
        for j, name in enumerate(names.tolist()):
            if not name or size[j] > 0.8 * len(ys) / len(zn.seeds) or len(seed_units[name]) > 1:
                continue
            here = back == j
            choice[here] = seed_units[name][0] if seed_units[name] else np.bincount(choice[here]).argmax()
        cell[ys, xs] = base + 1 + choice

    # Crumbs that touch another state of the same zone go to it.
    for _round in range(2):
        piece, size = components(cell)
        value = np.zeros(len(size), np.int32)
        value[piece.ravel()] = cell.ravel()
        biggest = np.zeros(len(states) + 1, np.int64)
        np.maximum.at(biggest, value, size)
        small = (value > 0) & (size < np.maximum(8, biggest[value] * 0.12)) & (size < biggest[value])
        votes = defaultdict(lambda: defaultdict(int))
        for a, b in (((slice(None), slice(1, None)), (slice(None), slice(None, -1))), ((slice(1, None), slice(None)), (slice(None, -1), slice(None)))):
            for p, q in ((a, b), (b, a)):
                hit = small[piece[p]] & (cell[q] > 0) & (cell[p] != cell[q])
                for i, v in zip(piece[p][hit].tolist(), cell[q][hit].tolist()):
                    votes[i][v] += 1
        change = value.copy()
        for i, v in votes.items():
            alike = {s: n for s, n in v.items() if states[s - 1]["zone"] == states[value[i] - 1]["zone"]}
            if alike:
                change[i] = max(alike, key=alike.get)
        cell = change[piece]

    for p in problems:
        print("problem:", p)
    sizes = np.bincount(cell.ravel(), minlength=len(states) + 1)
    for i, s in enumerate(states, 1):
        s["size"] = int(sizes[i])
    return {"cell": cell, "states": states, "zones": zones, "zone": zone, "lake": lake, "towns": towns, "unit": unit, "units": units, "lat": lat_row, "lon": lon_col}
