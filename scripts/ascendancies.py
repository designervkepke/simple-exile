"""Ascendancies for the page: portraits and node weights. Runs after build-tree.py with npm run data.

Node weight: how often players of the ascendancy take it. The shares are in scripts/usage.json: a one-time snapshot of
the poe.ninja heatmaps; this script never contacts poe.ninja. The shares were
read from node colours, so they are accurate to within a few percent.
If an ascendancy has no snapshot, the weight comes from the texts of its own nodes: closeness of a bonus × how much of it the node gives.
"""
import io, json, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image
from bonuses import GROUP, SIDE_OF, bonuses_of

sys.stdout.reconfigure(encoding="utf-8")
SRC = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/main/"
PUBLIC = Path(__file__).resolve().parent.parent / "public"
ART = PUBLIC / "ascendancies"
NOTABLE = 3                  # an ascendancy notable says more about it than a small node
WEAK = .2                    # a bonus mentioned only in passing does not count
FEATURES = 4                 # how many bonuses to suggest if the player picked none
SKIP = {"Attributes", "Jewel Sockets"}   # everyone needs these, not just one ascendancy
SCALE = 3                    # weight of a node that everyone takes: same as a notable
RARE = .03                   # nodes taken less often do not count: that is within the error of reading colours
SPELLS = {"Witch", "Sorceress", "Druid"}
DEFENCE = ("Armour", "Evasion", "Energy Shield")   # defence for Strength, Dexterity, Intelligence


def get(path):
    req = urllib.request.Request(SRC + path, headers={"User-Agent": "tree-data/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


data = json.loads(get("data.json"))
tree = json.loads((PUBLIC / "tree" / "tree.json").read_text("utf-8"))
hubs = set(tree["hubs"])
snapshot = Path(__file__).resolve().parent / "usage.json"
usage = json.loads(snapshot.read_text("utf-8"))["ascendancies"] if snapshot.exists() else {}
usable = [n["k"] in ("small", "notable") and i not in hubs for i, n in enumerate(tree["nodes"])]


def themes_of(ascendancy, parent):
    """Closeness of bonuses: the root of the share, so that the second and third are not lost next to the main one."""
    # An ascendancy variant (Abyssal Lich) uses the nodes of the main one and replaces some
    swaps = ascendancy.get("overridePairs") or {}
    got = {}
    for k, n in data["nodes"].items():
        if n.get("ascendancyId") != parent:
            continue
        stats = data["skillOverrides"][str(swaps[k])]["stats"] if k in swaps else n["stats"]
        for title in bonuses_of(stats):
            # The player picks the weapon, so we do not decide for them
            if title not in SKIP and GROUP[title] != "Weapons":
                got[title] = got.get(title, 0) + (NOTABLE if n.get("isNotable") else 1)
    top = max(got.values(), default=1)
    return {t: round((v / top) ** .5, 2) for t, v in sorted(got.items(), key=lambda p: (-p[1], p[0])) if v / top >= WEAK}


def features_of(themes, cls):
    """What to build if the player picked no bonuses. Both sides, damage and survival, must be present."""
    picked = list(themes)[:FEATURES]
    sides = {SIDE_OF.get(t) for t in picked}
    if "survival" not in sides:
        base = [cls["base_str"], cls["base_dex"], cls["base_int"]]
        picked.append(next((t for t in themes if SIDE_OF.get(t) == "survival"), DEFENCE[base.index(max(base))]))
    if "damage" not in sides:
        picked.append(next((t for t in themes if SIDE_OF.get(t) == "damage"), "Spell Damage" if cls["name"] in SPELLS else "Attack Damage"))
    return picked


def weights_of(themes, cls):
    own = tree["classes"].get(cls["name"], {"nodes": [], "bonuses": {}})
    replaced = {i for i, _ in own["nodes"]}
    total = {}
    for b in tree["bonuses"]:
        near = themes.get(b["title"])
        if not near:
            continue
        pairs = [(i, w) for i, w in zip(b["nodes"], b["worth"]) if i not in replaced] + own["bonuses"].get(b["title"], [])
        for i, worth in pairs:
            if usable[i]:
                total[i] = total.get(i, 0) + near * worth
    return {tree["ids"][i]: round(w, 2) for i, w in sorted(total.items())}


def bonuses_for(cls):
    """Bonus -> [(node, how much it gives)] on this class's tree, without attribute nodes and keystones."""
    own = tree["classes"].get(cls["name"], {"nodes": [], "bonuses": {}})
    replaced = {i for i, _ in own["nodes"]}
    return {b["title"]: [(i, w) for i, w in [*((i, w) for i, w in zip(b["nodes"], b["worth"]) if i not in replaced), *own["bonuses"].get(b["title"], [])] if usable[i]]
            for b in tree["bonuses"] if b["title"] not in SKIP}


def shares_of(name):
    return {tree["ids"].index(k): p for k, p in usage[name]["nodes"].items() if p >= RARE and k in known}


known = set(tree["ids"])
# How much of each bonus an average player of the ascendancy collects
amounts = {}
for cls in data["classes"]:
    for a in cls["ascendancies"]:
        if a["name"] in usage:
            shares = shares_of(a["name"])
            amounts[a["name"]] = {t: sum(shares.get(i, 0) * w for i, w in pairs) for t, pairs in bonuses_for(cls).items()}


def played_themes(name):
    """What the ascendancy lives on: what its players take a lot of, and noticeably more than others on average."""
    mean = {t: sum(a[t] for a in amounts.values()) / len(amounts) for t in amounts[name]}
    score = {t: v * min(3, v / mean[t]) for t, v in amounts[name].items() if v >= 1}
    top = max(score.values())
    return {t: round((v / top) ** .5, 2) for t, v in sorted(score.items(), key=lambda p: (-p[1], p[0])) if v / top >= WEAK / 2}


def played_weights(name):
    fits = lambda i: usable[i] or tree["nodes"][i]["k"] == "jewel"
    return {tree["ids"][i]: round(p * SCALE, 2) for i, p in sorted(shares_of(name).items()) if fits(i)}


def slug(name):
    return re.sub(r"[^a-z]+", "-", name.lower()).strip("-")


result, jobs = [], {}
for cls in data["classes"]:
    parent = None
    for at, a in enumerate(cls["ascendancies"], 1):
        if not a["name"]:            # not released yet
            continue
        if any(n.get("ascendancyId") == a["id"] for n in data["nodes"].values()):
            parent = a["id"]
        played = a["name"] in usage
        themes = played_themes(a["name"]) if played else themes_of(a, parent)
        if not themes:
            raise SystemExit(f"No bonuses found for ascendancy {a['name']}")
        weights = played_weights(a["name"]) if played else weights_of(themes, cls)
        result.append({"id": a["id"], "name": a["name"], "class": cls["name"], "image": slug(a["name"]),
                       "features": features_of(themes, cls), "themes": themes, "weights": weights})
        jobs.setdefault(cls["name"].lower(), []).append((f"class{cls['name']}:Class{at}", slug(a["name"])))


def paint(item):
    name, wanted = item
    frames = json.loads(get(f"assets/background-{name}.json"))["frames"]
    sheet = Image.open(io.BytesIO(get(f"assets/background-{name}.webp"))).convert("RGBA")
    for key, file in wanted:
        x, y, w, h = (frames[key]["frame"][k] for k in "xywh")
        art = sheet.crop((x, y, x + w, y + h))
        art.resize((800, 800), Image.LANCZOS).save(ART / f"{file}.webp", quality=80)
        # For the button: a larger figure without the dark edges
        art.crop((w * 15 // 100, h * 8 // 100, w * 85 // 100, h * 78 // 100)).resize((192, 192), Image.LANCZOS).convert("RGB").save(ART / f"{file}-small.webp", quality=80)


ART.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(4) as pool:
    list(pool.map(paint, jobs.items()))
(PUBLIC / "tree" / "ascendancies.json").write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), "utf-8")
for a in result:
    print(f"{a['name']} ({a['class']}, {'snapshot' if a['name'] in usage else 'from texts'}): {len(a['weights'])} nodes, {', '.join(a['features'])}")
