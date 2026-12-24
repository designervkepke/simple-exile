"""Скачивает официальную выгрузку дерева PoE2 и готовит данные для страницы.
Запуск после патча:  npm run data   (нужны Python и Pillow)
Источник: https://github.com/grindinggear/poe2-skilltree-export
"""
import io, json, math, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image
from bonuses import BONUSES, SIDE_OF, bonuses_of, group_of, needs_of, side_of, worths
from clusters import CUSTOM, THEMES

sys.stdout.reconfigure(encoding="utf-8")
SRC = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/main/"
OUT = Path(__file__).resolve().parent.parent / "public" / "tree"
SHEETS = ["skills", "frame", "mastery-effect-disabled", "group-background"]


def get(path):
    req = urllib.request.Request(SRC + path, headers={"User-Agent": "tree-data/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


paths = ["data.json"] + [f"assets/{s}.{e}" for s in SHEETS for e in ("json", "webp")]
with ThreadPoolExecutor(8) as pool:
    files = dict(zip(paths, pool.map(get, paths)))

data = json.loads(files["data.json"])
ascendancies = {c["name"]: [a["name"] for a in c["ascendancies"] if a.get("name")]
                for c in data["classes"] if c["ascendancies"]}
(OUT.parents[1] / "lib" / "ascendancies.json").write_text(
    json.dumps(ascendancies, ensure_ascii=False, indent=2) + "\n", "utf-8")
frames = {s: json.loads(files[f"assets/{s}.json"])["frames"] for s in SHEETS}
skills = Image.open(io.BytesIO(files["assets/skills.webp"])).convert("RGB")


def rect(sheet, key):
    f = frames[sheet].get(key)
    return [f["frame"][k] for k in "xywh"] if f else None


def icon_color(r):
    """Средний цвет иконки, поднятый до заметной яркости: им рисуются узлы издалека."""
    if not r:
        return "#8d8268"
    x, y, w, h = r
    c = skills.crop((x + w // 5, y + h // 5, x + w - w // 5, y + h - h // 5)).resize((1, 1), Image.BOX).getpixel((0, 0))
    mean = sum(c) / 3
    c = [mean + (v - mean) * 1.7 for v in c]
    k = 190 / max(max(c), 1)
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(v * k))) for v in c)


# Без восхождений: и сами их узлы, и скрытые узлы, которые открывает восхождение
raw = {k: n for k, n in data["nodes"].items()
       if k != "root" and not n.get("ascendancyId") and not n.get("unlockConstraint")}
linked = {k for k, n in raw.items() if any(o in raw for o in n["out"] + n["in"])}
# Узлы без связей (квестовые награды, помазания) к дереву не прикреплены
raw = {k: n for k, n in raw.items() if k in linked or n.get("isMastery")}

KINDS = {"keystone": "keystoneActive:", "notable": "notableActive:", "small": "normalActive:"}
nodes, index = [], {}
ATTRIBUTES = ("Strength", "Dexterity", "Intelligence")


def flat_attributes(stats):
    """Сколько Strength, Dexterity и Intelligence узел даёт сам, без выбора."""
    got = [0, 0, 0]
    for line in re.split(r"\n", "\n".join(stats)):
        m = re.fullmatch(r"\+(\d+) to (.+)", re.sub(r"\[(?:[^\]|]*\|)?([^\]]*)\]", r"\1", line))
        for i, name in enumerate(ATTRIBUTES) if m else ():
            if m[2] == "all Attributes" or name in m[2].split(" and "):
                got[i] += int(m[1])
    return got


for k, n in raw.items():
    kind = ("start" if "classStartIndex" in n else "mastery" if n.get("isMastery") else
            "jewel" if n.get("isJewelSocket") else "keystone" if n.get("isKeystone") else
            "notable" if n.get("isNotable") else "small")
    o = {"x": round(n["x"], 1), "y": round(n["y"], 1), "k": kind}
    if kind == "mastery":
        o["i"] = rect("mastery-effect-disabled", "masteryEffectInactive:" + n["activeEffectImage"])
    elif kind == "start":
        # Только классы, которые уже есть в игре
        o["n"] = " / ".join(data["classes"][c]["name"] for c in n["classStartIndex"] if data["classes"][c]["ascendancies"])
        base = data["classes"][n["classStartIndex"][0]]
        o["a"] = [base["base_str"], base["base_dex"], base["base_int"]]
    else:
        o["n"] = n["name"]
        o["s"] = n["stats"]
        if any(flat := flat_attributes(n["stats"])):
            o["a"] = flat
        if kind != "jewel":
            o["i"] = rect("skills", KINDS[kind] + n["icon"])
            o["c"] = icon_color(o["i"])
    index[k] = len(nodes)
    nodes.append(o)

edges = []
for k, n in raw.items():
    for t in n["out"]:
        m = raw.get(t)
        if not m or n.get("isMastery") or m.get("isMastery"):
            continue
        e = [index[k], index[t]]
        c = (next((c for c in n.get("connections", []) if str(c["to"]) == t), None)
             or next((c for c in m.get("connections", []) if str(c["to"]) == k), None))
        if c:
            if c["orbit"]:
                e += [round(c["orbitX"], 1), round(c["orbitY"], 1)]
        elif n["group"] == m["group"] and n["orbit"] == m["orbit"] and n["orbit"]:
            g = data["groups"][str(n["group"])]
            e += [round(g["x"], 1), round(g["y"], 1)]
        edges.append(e)



# Числа, которые можно складывать: не срок и не расстояние
AMOUNT = re.compile(r"\d+(?:\.\d+)?(?![\d.]| ?(?:seconds?|metres?)\b)")
MARKUP = re.compile(r"\[(?:[^\]|]*\|)?([^\]]*)\]")
SHOWN = 4


def total(members):
    """Что даёт ветка целиком: одинаковые эффекты сложены, самые частые сверху."""
    groups = {}
    for n in members:
        for line in [] if n.get("isKeystone") else n["stats"]:
            text = MARKUP.sub(r"\1", line)
            found = AMOUNT.findall(text)
            # more/less перемножаются, а при нескольких числах неясно, какое складывать
            can_sum = len(found) == 1 and not re.search(r"\b(more|less)\b", text)
            g = groups.setdefault(AMOUNT.sub("#", text) if can_sum else text, {"line": line, "sum": 0, "count": 0, "can_sum": can_sum})
            g["count"] += 1
            g["sum"] += float(found[0]) if can_sum else 0
    lines = []
    for g in sorted(groups.values(), key=lambda g: -g["count"]):
        if g["can_sum"]:
            # Число могло стоять и в разметке [Id|Текст], поэтому меняем только вне идентификаторов
            lines.append(re.sub(r"(\[[^\]|]*\|)|" + AMOUNT.pattern, lambda m: m[1] or f"{round(g['sum'], 2):g}", g["line"]))
        else:
            lines.append(g["line"] + (f" (×{g['count']})" if g["count"] > 1 else ""))
    if len(lines) > SHOWN + 1:
        lines = lines[:SHOWN] + [f"+{len(lines) - SHOWN} more effects"]
    sockets = sum(bool(n.get("isJewelSocket")) for n in members)
    lines += [f"Keystone: {n['name']}" for n in members if n.get("isKeystone")]
    return lines + ([f"{sockets} Jewel Socket" + "s" * (sockets > 1)] if sockets else [])


def branches():
    """Все ветки между узлами характеристик. Стартовые сети и одиночные узлы не сворачиваем."""
    neighbours = {k: set() for k in raw}
    for k, n in raw.items():
        for t in n["out"]:
            if t in raw:
                neighbours[k].add(t)
                neighbours[t].add(k)
    is_edge = lambda n: n.get("isGenericAttribute") or "classStartIndex" in n
    seen = set()
    for k in raw:
        if k in seen or is_edge(raw[k]) or raw[k].get("isMastery"):
            continue
        members, masteries, queue, at_start = {k}, set(), [k], False
        while queue:
            for t in neighbours[queue.pop()]:
                n = raw[t]
                at_start |= "classStartIndex" in n
                if n.get("isMastery"):
                    masteries.add(t)
                elif t not in members and not is_edge(n):
                    members.add(t)
                    queue.append(t)
        seen |= members
        if len(members) > 1 and not at_start:
            yield sorted(members), sorted(masteries)


def describe(members):
    """Название, пояснение и главное умение ветки: его иконка стоит на свёрнутом узле."""
    notables = [k for k in members if raw[k].get("isNotable")]
    if not notables:
        raise SystemExit(f"Ветка без значимых умений: {[raw[k]['name'] for k in members]}")
    own = [k for k in notables if raw[k]["name"] in CUSTOM]
    if len(own) > 1:
        raise SystemExit(f"У ветки два названия в CUSTOM: {[raw[k]['name'] for k in own]}")
    if own:
        used.add(raw[own[0]]["name"])
        return *CUSTOM[raw[own[0]]["name"]], own[0]
    votes = {}
    for k in members:
        n = raw[k]
        if not n.get("isNotable") and not n.get("isKeystone") and not n.get("isJewelSocket"):
            theme = next((i for i, t in enumerate(THEMES) if re.search(t[0], MARKUP.sub(r"\1", n["name"]))), None)
            if theme is not None:
                votes[theme] = votes.get(theme, 0) + 1
    if not votes:
        raise SystemExit(f"Для ветки с умением {raw[notables[0]]['name']} нет темы, добавьте её в clusters.py")
    pattern, title, hint = THEMES[min(votes, key=lambda i: (-votes[i], i))]
    fits = lambda k: sum(bool(re.search(pattern, MARKUP.sub(r"\1", s), re.I)) for s in raw[k]["stats"])
    return title, hint, max(notables, key=fits)


def place(members, masteries, taken, visible):
    """Свёрнутый узел встаёт в центр ветки, где игра рисует её символ, а если там тесно, то рядом."""
    middle = (sum(raw[k]["x"] for k in members) / len(members), sum(raw[k]["y"] for k in members) / len(members))
    spots = sorted(((raw[k]["x"], raw[k]["y"]) for k in masteries), key=lambda p: math.dist(p, middle))
    spots += [middle] + sorted(((raw[k]["x"], raw[k]["y"]) for k in members), key=lambda p: math.dist(p, middle))
    # Совсем тесно: пробуем сдвинуться от центра
    spots += [(middle[0] + d * math.cos(a), middle[1] + d * math.sin(a)) for d in (80, 160, 240) for a in (i * math.pi / 6 for i in range(12))]
    room = lambda p: min(min((math.dist(p, o) for o in taken), default=9e9) - 290, min(math.dist(p, o) for o in visible) - 200)
    return next((p for p in spots if room(p) >= 0), None) or max(spots, key=room)


used = set()
names = [n["name"] for n in raw.values() if n.get("isNotable")]
if twice := [n for n in CUSTOM if names.count(n) > 1]:
    raise SystemExit(f"Умения с таким именем встречаются дважды, для CUSTOM возьмите другое: {twice}")
found = list(branches())
folded = {k for members, _ in found for k in members}
visible = [(n["x"], n["y"]) for k, n in raw.items() if k not in folded and not n.get("isMastery")]
# Символы веток: связаны с узлом, а если связи нет, то стоят с узлами в одной группе
symbols, groups = {}, {}
for i, (members, masteries) in enumerate(found):
    symbols.update({k: i for k in masteries})
    groups.update({raw[k]["group"]: i for k in members})
for k, n in raw.items():
    if n.get("isMastery") and k not in symbols and n.get("group") in groups:
        symbols[k] = groups[n["group"]]
found = [(members, sorted(k for k in symbols if symbols[k] == i)) for i, (members, _) in enumerate(found)]
clusters, taken = [], []
for members, masteries in sorted(found, key=lambda b: len(b[0])):   # маленьким веткам выбирать почти не из чего, они первые
    title, hint, main = describe(members)
    x, y = place(members, masteries, taken, visible)
    taken.append((x, y))
    clusters.append({"title": title, "hint": hint, "main": index[main],
                     "total": total([raw[k] for k in [main, *(k for k in members if k != main)]]),
                     "nodes": sorted(index[k] for k in members), "symbols": [index[k] for k in masteries],
                     "x": round(x, 1), "y": round(y, 1)})
if set(CUSTOM) - used:
    raise SystemExit(f"Этих умений больше нет в дереве, поправьте CUSTOM: {sorted(set(CUSTOM) - used)}")


F = lambda name: rect("frame", "frame:" + name)
# Магистрали: узлы характеристик, связанные между собой, без тупиков
hubs = {index[k] for k, n in raw.items() if n.get("isGenericAttribute")}
roads = set(hubs)
while dead := {i for i in roads if sum(i in e[:2] and e[0] in roads and e[1] in roads for e in edges) < 2}:
    roads -= dead

# Стартовые сети: всё, до чего можно дойти от старта, не выходя на магистрали
folded = {i for c in clusters for i in c["nodes"]}
home = {i for i, n in enumerate(nodes) if n["k"] == "start"}
while more := {j for a, b, *_ in edges for i, j in ((a, b), (b, a)) if i in home} - home - hubs - folded:
    home |= more
home = {i for i in home if nodes[i]["k"] != "start"}

# Во что превращается узел Attribute, когда игрок выбрал характеристику
attributes = []
for name in ATTRIBUTES:
    o = next(o for o in data["skillOverrides"].values() if o["name"] == name and o["stats"] == [f"+5 to [{name}]"])
    icon = rect("skills", KINDS["small"] + o["icon"])
    attributes.append({"i": icon, "c": icon_color(icon)})

by_bonus = {}
for i, n in enumerate(nodes):
    for title in bonuses_of(n.get("s", [])) if n["k"] in ("small", "notable", "keystone", "jewel") else []:
        by_bonus.setdefault(title, []).append(i)
if empty := [t for items in BONUSES.values() for t in items if t not in by_bonus]:
    raise SystemExit(f"BONUSES: ни одного узла для {empty}")
worth = worths(nodes)
bonuses = [{"title": t, "group": g, **({"side": SIDE_OF[t]} if t in SIDE_OF else {}), "nodes": by_bonus[t], "worth": [round(worth.get((i, t), 1), 2) for i in by_bonus[t]]} for g, items in BONUSES.items() for t in items]
# У гнёзд нет текста эффекта, поэтому их бонус собираем по виду узла. Пустое гнездо даёт не меньше заметного узла: в него встаёт самоцвет
jewels = [i for i, n in enumerate(nodes) if n["k"] == "jewel"]
bonuses.insert(0, {"title": "Jewel Sockets", "group": "Jewels", "nodes": jewels, "worth": [3] * len(jewels)})

# В какую группу итогов попадает каждая строка эффекта. Строки делим так же, как linesOf в lib/summary.ts
def effects_of(n):
    return [l for s in n.get("s", []) for l in re.split(r"(?<!up to)\n(?=[\[A-Z0-9+-])", s)] if n["k"] != "keystone" else []


# У некоторых классов часть узлов у старта своя. Храним только то, что отличается от общего дерева.
# Вид узла (обычный или значимый) берём у общего: в подменах GGG пометка isNotable стоит не там
classes = {}
for c in data["classes"]:
    own = {}
    for k, other in (c.get("overridePairs") or {}).items() if c["ascendancies"] else ():
        if k not in index:      # узел восхождения, на странице его нет
            continue
        o, kind = data["skillOverrides"][str(other)], nodes[index[k]]["k"]
        if (o["name"], o["stats"], o["icon"]) == (raw[k]["name"], raw[k]["stats"], raw[k]["icon"]):
            continue
        icon = next((r for key in (kind, "small", "notable") if (r := rect("skills", KINDS[key] + o["icon"]))), None)
        if not icon:
            raise SystemExit(f"Нет иконки у узла {o['name']} класса {c['name']}")
        flat = flat_attributes(o["stats"])
        own[index[k]] = {"k": kind, "n": o["name"], "s": o["stats"], "i": icon, "c": icon_color(icon), **({"a": flat} if any(flat) else {})}
    if not own:
        continue
    at, mine = list(own), list(own.values())
    value, gives, own_sides = worths(mine, nodes), {}, {"survival": [], "damage": []}
    for j, n in enumerate(mine):
        for title in bonuses_of(n["s"]):
            gives.setdefault(title, []).append([at[j], round(value.get((j, title), 1), 2)])
        if side := side_of(n["s"]):
            own_sides[side].append(at[j])
    classes[c["name"]] = {
        "nodes": [[i, {f: v for f, v in n.items() if f != "k"}] for i, n in own.items()], "bonuses": gives, "sides": own_sides,
        "needs": [[at[j], need] for j, n in enumerate(mine) if (need := needs_of(n["s"]))]}

effects = {}
for n in [*nodes, *({"k": "small", **n} for c in classes.values() for _, n in c["nodes"])]:
    for line in effects_of(n):
        if group := group_of(line):
            effects[line] = group
# Узлы, которым для пользы нужен другой бонус: «Damage against Blinded Enemies» без ослепления ничего не даёт
needs = [[i, found] for i, n in enumerate(nodes) if n["k"] in ("small", "notable") and (found := needs_of(n.get("s", [])))]
# Узлы только про выживаемость или только про урон, для ползунка в автоподборе
sides = {"survival": [], "damage": []}
for i, n in enumerate(nodes):
    if n["k"] in ("small", "notable") and (side := side_of(n.get("s", []))):
        sides[side].append(i)

tree = {
    "bonuses": bonuses, "needs": needs, "sides": sides, "roads": sorted(roads), "hubs": sorted(hubs), "home": sorted(home), "attributes": attributes, "effects": effects, "ids": list(index), "names": [raw[k].get("id") or "" for k in index], "nodes": nodes, "classes": classes, "edges": edges, "clusters": clusters,
    "frames": {"small": F("PSSkillFrame"), "notable": F("NotableFrameUnallocated"),
               "keystone": F("KeystoneFrameUnallocated"), "jewel": F("JewelFrameUnallocated"),
               "smallHover": F("PSSkillFrameActive"), "notableHover": F("NotableFrameAllocated"),
               "keystoneHover": F("KeystoneFrameAllocated"), "jewelHover": F("JewelFrameAllocated")},
    "ring": rect("group-background", "startNode:MainCircle"),
}
OUT.mkdir(parents=True, exist_ok=True)
for s in SHEETS:
    (OUT / f"{s}.webp").write_bytes(files[f"assets/{s}.webp"])
(OUT / "tree.json").write_text(json.dumps(tree, ensure_ascii=False, separators=(",", ":")), "utf-8")
# Список для просмотра: что как названо
by_title = {}
for c in clusters:
    by_title.setdefault(c["title"], []).append(c)
rows = []
for title, same in sorted(by_title.items()):
    hints = {}
    for c in same:
        hints.setdefault(c["hint"], []).append(nodes[c["main"]]["n"].strip())
    for hint, names in hints.items():
        rows.append(f"| {title} | {hint} | {len(names)} | {', '.join(names[:3])}{'…' if len(names) > 3 else ''} |")
(Path(__file__).resolve().parent.parent / "clusters.md").write_text(
    f"# Кластеры упрощённого вида\n\nВеток: {len(clusters)}, разных названий: {len(by_title)}. Файл собирается сам, "
    "правки вносятся в `scripts/clusters.py`.\n\n| Название | Пояснение | Веток | Главные умения |\n|---|---|---|---|\n" + "\n".join(rows) + "\n", "utf-8")
print(f"узлов: {len(nodes)}, связей: {len(edges)}, веток: {len(clusters)}")
