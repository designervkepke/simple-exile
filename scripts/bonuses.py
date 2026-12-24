"""Bonuses for the filter on the page. Edit freely, then run: npm run data

BONUSES: group -> {bonus title: what to look for in a node's effect}.
Conditions such as “while Shapeshifted” and “if you have Energy Shield” are cut off before matching,
except for what is listed in WHOLE, and effects for minions, companions and totems count only in the Allies group.
"""
import re
import statistics

BONUSES = {
    "Defence": {
        "Life": r"(increased|to) maximum Life\b|increased Life (and Mana )?(Regeneration|Recovery)(?! from Flasks)|Regenerate .*Life|(?<!Cannot )(Recover|Gain) [^,]*\bLife\b|Life gained|^\+\S+ Life\b|Recouped as Life|amount of Life Leeched|Damage Leeched|Leech .*Life \S+ faster|speed of Recoup",
        "Energy Shield": r"increased (maximum |maximum Life, Mana and |Armour, Evasion and )?Energy Shield|to maximum Energy Shield|faster start of Energy Shield|(?<!cannot )(Recover|Gain) [^,]*Energy Shield|(as|to) (extra )?(maximum )?Energy Shield$|Recouped as .*Energy Shield",
        "Armour": r"(?<!\S)(?<!Break )\S+ (increased|more) Armour(?! Break)|\+\S+ to Armour|Armour also applies|as extra Armour|^Gain Armour|Defend with|Evasion Rating to Armour",
        "Evasion": r"increased (Armour and |Armour, )?Evasion|\+\S+ to Evasion",
        "Deflection": r"Deflect",
        "Block": r"\bBlock\b",
        "Resistances": r"\+\S+ to .*Resistances?\b",
        "Stun Defence": r"Stun Threshold|Stun Recovery|Stun buildup empties|Cannot be (Light )?Stunned|Avoid being Stunned|only cause .*Stun buildup",
        "Ailment Defence": r"(Ailment|Freeze) (and Stun )?Threshold|reduced .*(Shock|Chill|Ignite|Freeze|Bleeding|Poison|Ailments).* on you|(Immune to|Cannot be|Unaffected by) (Bleed|Poison|Shock|Chill|Freez|Froz|Ignit|Maim|Electrocut|Chaos Damage and Bleed)|cannot inflict (Bleed|Maim)|^Remove (all )?(Damaging Ailments|Bleed|Ignite|Chill|Shock)|Ailments Cannot Be inflicted on you|immunity to an Elemental Ailment",
        "Slow & Curse Defence": r"Slowing Potency of Debuffs on You|Debuffs on you expire|(effect of (Curses|Withered)|Curse) on you|Remove a Curse|(Immune to|cannot inflict) (Maim|Hinder)|Unaffected by .*(Slow|Curse)",
    },
    "Damage": {
        "All Damage": r"^\S+ increased Damage( with Hits)?$|Damage with Hits (is|to be) Lucky",
        "Attack Damage": r"increased (Melee |Projectile )?Attack (Area |Physical |Cold )?Damage|Attack Skills deal|increased .*Damage with (Bows?|Crossbows?|Quarterstaves|Spears?|Swords?|Axes|Maces|Flails|Daggers|One Handed|Two Handed|Attack)|Attacks deal .*Damage|increased Melee Damage|Damage with Attacks|Attacks Gain",
        "Spell Damage": r"(?<!reduced )Spell (Area )?Damage|Spells (deal|Gain) \d",
        "Physical Damage": r"increased (Global |Attack )?Physical Damage|Extra Physical Damage|\bImpales?\b",
        "Fire Damage": r"increased .*\bFire Damage|Extra Fire Damage|Penetrates \S+ .*Fire Resistance|Level of all Fire Skills|have -\S+ to Fire Resistance|Converted to Fire Damage",
        "Cold Damage": r"increased .*\bCold Damage|Extra Cold Damage|Penetrates \S+ .*Cold Resistance|Level of all Cold Skills|have -\S+ to Cold Resistance",
        "Lightning Damage": r"increased .*\bLightning Damage|Extra Lightning Damage|Penetrates \S+ .*Lightning Resistance|Level of all Lightning Skills|have -\S+ to Lightning Resistance|Lightning Damage with Hits to be Lucky|more Maximum Lightning Damage",
        "Elemental Damage": r"increased .*\bElemental Damage|Extra Elemental Damage|Penetrates \S+ .*Elemental Resistances|Exposure|Enemy Monster Elemental Resistance|ignore .*Elemental Resistances",
        "Chaos Damage": r"increased .*\bChaos Damage|Extra Chaos Damage|Withered|Decay inflicted|Level of all Chaos Skills|have -\S+ to Chaos Resistance|\bWither on Hit",
        "Critical Hits": r"increased .*Critical (Hit Chance|Damage|Spell Damage)|to Critical Hit Chance|to .*Critical Damage Bonus|gain .*Critical Damage Bonus|deal(t)? a Critical Hit|with Critical Hits|^Critical Hits|Spell Critical Hits",
        "Thorns": r"\bThorns\b",
        "Accuracy": r"increased Accuracy|\+\S+ to Accuracy|reduced penalty to Accuracy|Accuracy Rating (is Doubled|equal to)",
        "Area of Effect": r"(increased|more) (?!Presence).*(?<!Presence )Area of Effect|increased (Spell |Attack )?Area Damage",
        "Projectiles": r"(?<!against )Projectile|Pierc|\bChain\b|\bFork",
    },
    "Speed": {
        "Attack Speed": r"increased (Melee )?(Attack|Skill|Attack and Cast) Speed",
        "Cast Speed": r"increased (Cast|Skill|Attack and Cast) Speed",
        "Movement Speed": r"increased Movement Speed(?! Penalty)|reduced Movement Speed Penalty",
        "Cooldowns": r"increased .*Cooldown Recovery|Cooldown Use",
    },
    "Effects on enemies": {
        "Bleeding": r"Bleed",
        "Poison": r"Poison",
        "Ignite": r"Ignit|Flammability|Burning",
        "Freeze & Chill": r"Freez(?!e (and Stun )?Threshold)|Frozen|Chill",
        "Shock & Electrocute": r"\bShock|Electrocut",
        "Stun": r"Stun Buildup(?! empties)|Heavy Stun\b(?! buildup)|(?<!being )Stunned|Daze",
        "Armour Break": r"Armour Break(?! taken)|Break .*Armour|Broken Armour",
        "Curses & Marks": r"Curse|\bMark",
        "Ailments": r"Ailments?\b(?! (and Stun )?Threshold)",
        "Blind": r"Blind",
        "Slow & Pin": r"Slow Magnitude|\bPin|Immobilis|Hinder|Maim|Slowed",
    },
    "Resources": {
        "Mana": r"increased (Life and )?Mana (Regeneration|Recovery)|increased (Mana )?Cost Efficiency|taken from Mana before Life|Mana gained|(increased|to) maximum (Life, )?Mana|Regenerate .*Mana|(Recover|Gain) [^,]*\bMana\b|Recouped as .*Mana|Mana Leeched|Leech .*Mana \S+ faster",
        "Spirit & Reservation": r"(increased|more) .*Reservation Efficiency|to Spirit\b|increased Spirit\b",
        "Flasks & Charms": r"Flask|Charm",
        # “Endurance, Frenzy and Power Charge Duration” improves all three kinds
        "Endurance Charges": r"Endurance(, Frenzy and Power)? Charge",
        "Frenzy Charges": r"Frenzy( and Power)? Charge",
        "Power Charges": r"Power Charge",
        "Rage": r"\bRage\b",
        "Attributes": r"to (Strength|Dexterity|Intelligence|any Attribute|all Attributes)|increased (Strength|Dexterity|Intelligence|Attributes)",
    },
    "Allies": {
        "Minions": r"(?<!non-)Minion|Command Skill|Offering|Puppet Master",
        "Companions": r"(?<!non-)Companion",
        "Totems": r"Totem|Ballista",
    },
    "Weapons": {
        "Bows": r"\bBows?\b|Arrow|Quiver",
        "Crossbows": r"Crossbow|Bolt Speed",
        "Spears": r"\bSpears?\b",
        "Quarterstaves": r"Quarterstaff|Quarterstaves",
        "Swords": r"\bSwords?\b|Ready Stance|Readied|Buried Blade",
        "Axes": r"\bAxes?\b",
        "Maces": r"\bMaces?\b",
        "Flails": r"\bFlails?\b",
        "Daggers": r"\bDaggers?\b",
        "Two-Handed": r"Two[ -]Handed",
        "Dual Wielding": r"Dual Wield",
        "Shields": r"\bShields?\b(?<!Energy Shield)|Blocking",
    },
    "Playstyle": {
        "Warcries": r"Warcr|Empowered",
        "Slams": r"\bSlams?\b|Aftershock|Fissure|Jagged Ground",
        "Parry": r"\bParr(y|ied|ying)\b",
        "Traps & Hazards": r"\bTraps?\b|Hazard",
        "Grenades": r"Grenade",
        "Triggered Skills": r"Trigger(ed)? (Skill|Spell|a Skill)|Meta Skill|Invocat|Invoked",
        "Presence & Auras": r"Presence Area|\bAura|(Allies|Enemies) in your Presence|enter your Presence",
        "Shapeshifting": r"Shapeshift",
        "Skill Duration": r"increased Skill Effect Duration",
    },
}

# Here the mention itself matters, even in a condition: “Damage while Shapeshifted” is a bonus for shapeshifters. Whole groups or single bonuses
WHOLE = {"Allies", "Weapons", "Playstyle", "Endurance Charges", "Frenzy Charges", "Power Charges", "Block", "Flasks & Charms", "Rage", "Spirit & Reservation", "Thorns"}
# Damage against ignited enemies is for those who ignite, and critical damage bonus is for those who crit. The condition matters here
# too, but only if it is about the enemy and not about you being ignited or stunned
HOSTILE = {"Effects on enemies", "Critical Hits", "Projectiles"}
SELF = re.compile(r"while (on )?(Ignited|Chilled|Shocked)|you('ve| have| haven't)? been (Heavy )?Stunned|when Stunned|each time you've been|affected by any|against you|against Projectile|Hits taken|immunity|You are Unaffected", re.I)
ALLIES = re.compile(r"^(Your )?(Minions?|Companions?|Totems?|Shades?|Offerings?|Allies|Ballistas?|Spectres?|Sentinels?)\b|\b(Totem|Ballista|Minion|Companion|Shade|Offering) |by Totems|Undead Minions")
# “Enemies Frozen by you have -10% to Cold Resistance” improves cold damage
WEAKENED = re.compile(r"^Enemies .* have -\S+ to .*Resistance")
# Protection from poison and penalties do not improve poison
NOT_OFFENCE = re.compile(r"\bon you\b|^(Immune|Remove|You cannot be|Cannot be)|cannot inflict|^\S+ reduced (?!.*Movement|.*[Pp]enalty)")
MARKUP = re.compile(r"\[(?:[^\]|]*\|)?([^\]]*)\]")
CONDITION = re.compile(r"(?<=\S)\s(while|if|when|whenever|per|for each|for every|against|during|after|unless|based on)\b.*", re.S)
OTHERS = re.compile(r"^(Your )?(Minions?|Companions?|Totems?|Shades?|Offerings?|Allies|Enemies|Ballistas?|Spectres?|Sentinels?)\b|Damage (from Hits )?is taken from your|\b(Totem|Ballista|Minion|Companion|Shade|Offering) |by Totems")


def lines_of(stats):
    return [part.replace("\n", " ") for s in stats for part in re.split(r"\n(?=[A-Z0-9+])", MARKUP.sub(r"\1", s))]


def bonuses_of(stats):
    """Which bonuses a node with these effects gives."""
    lines = lines_of(stats)
    own = [l for l in (CONDITION.sub("", l) for l in lines) if not OTHERS.search(l)]
    damage = [l for l in own if not NOT_OFFENCE.search(l)] + [l for l in lines if WEAKENED.search(l)]
    hostile = [l for l in lines if not (ALLIES.search(l) or NOT_OFFENCE.search(l) or SELF.search(l))]

    def where(group, title):
        if group in HOSTILE or title in HOSTILE:
            return hostile
        if group in WHOLE or title in WHOLE:
            return lines
        return damage if group == "Damage" else own
    return [title for group, items in BONUSES.items() for title, rule in items.items()
            if any(re.search(rule, l, re.I) for l in where(group, title))]


GROUP = {title: group for group, items in BONUSES.items() for title in items}
SIDE = re.compile(r" (you inflict )?with Critical Hits$|^Critical Hits (?=Break)")


def group_of(line):
    """Group of a line in the totals: the effect itself decides, and the condition only when the effect says nothing."""
    main = [SIDE.sub("", CONDITION.sub("", l)) for l in lines_of([line])]
    titles = bonuses_of(main)
    if any(ALLIES.search(l) for l in main) and (allies := [t for t in titles if GROUP[t] == "Allies"]):
        titles = allies
    titles = titles or bonuses_of([line])
    return GROUP[titles[0]] if titles else None


AILMENTS = ["Bleeding", "Poison", "Ignite", "Freeze & Chill", "Shock & Electrocute"]


SPECIAL = {"Thorns", "Slams", "Parry"}   # without these techniques a line about them gives nothing


def needs_of(stats):
    """If a node works only with thorns, parrying or, say, against blinded enemies: which of these bonuses it needs."""
    needs = set()
    for line in lines_of(stats):
        foes = lambda l: {t for t in bonuses_of([l]) if GROUP[t] == "Effects on enemies"}
        main = CONDITION.sub("", line)
        found = foes(line)
        if re.fullmatch(r"\+\S+ to (Strength|Dexterity|Intelligence)", line):
            continue
        titles = set(bonuses_of([line]))
        if titles & SPECIAL:
            needs |= {t for t in titles if t in SPECIAL or GROUP[t] == "Weapons"}
            continue
        if main == line or not found or foes(main) or "•" in line:   # “•”: a list of different effects
            return []
        needs |= found | set(AILMENTS[2 if "Elemental Ailment" in line else 0:] if "Ailments" in found else [])
    return sorted(needs)


# The “Survival — Damage” slider: which side a bonus belongs to. The rest (Minions, Bows, Mana…) can be either, there the node itself decides
SIDE_OF = {t: "survival" for t in BONUSES["Defence"]} | {t: "damage" for t in [
    *BONUSES["Damage"], "Attack Speed", "Cast Speed", *(t for t in BONUSES["Effects on enemies"] if t not in ("Blind", "Slow & Pin")),
    "Slams", "Traps & Hazards", "Grenades", "Triggered Skills"]}
# “Minions have 10% increased maximum Life” is read as “10% increased maximum Life”
OWNER = re.compile(r"^(Your )?(Minions?|Companions?|Totems?|Allies in your Presence|Offerings?) (have|deal|gain)( a)? |(?<=increased )(Totem|Ballista|Minion|Companion) ", re.I)


def side_of(stats):
    """Whether a node is about survival or damage; None if neither or both."""
    lines = [OWNER.sub("", l) for l in lines_of(stats)]
    sides = {SIDE_OF[t] for t in bonuses_of(lines) if t in SIDE_OF}
    if any(re.search(r"(increased|deal) .*Damage(?! taken)", l) for l in lines):
        sides.add("damage")
    if any(re.search(r"increased Life$", l) for l in lines):   # «increased Totem Life»
        sides.add("survival")
    return sides.pop() if len(sides) == 1 else None


NUMBER = re.compile(r"\d+(?:\.\d+)?")
NOTABLE = 3          # value of a notable's line when there is nothing to compare it with
STACKING = re.compile(r" (per|for each|for every) ")   # “5% per minion”: the number here is only one step
CONDITIONAL = .5     # a conditional bonus with no similar small nodes: it does not always work


def worths(nodes, typical=None):
    """Value of nodes for each bonus: {(node, bonus): number}. 1 is what a typical small node with the same effect gives.
    typical: the nodes among which to look for typical ones; by default, the same nodes."""
    def shape(line):
        return NUMBER.sub("#", line)

    def parse(nodes):
        for i, n in enumerate(nodes):
            for line in lines_of(n.get("s", [])) if n["k"] in ("small", "notable", "keystone", "jewel") else []:
                number = NUMBER.search(line)
                yield i, line, float(number[0]) if number else None

    parsed = list(parse(nodes))
    typical = nodes if typical is None else typical
    found = {}       # effect without numbers -> numbers of small nodes
    for i, line, value in parse(typical):
        if value and typical[i]["k"] == "small":
            found.setdefault(shape(line), []).append(value)
    usual = {s: statistics.median(v) for s, v in found.items()}

    result = {}
    for i, line, value in parsed:
        main = CONDITION.sub("", line)
        if value and shape(line) in usual:
            worth = value / usual[shape(line)]
        elif value and main != line and not STACKING.search(line) and NUMBER.search(main) and shape(main) in usual:
            worth = value / usual[shape(main)] * CONDITIONAL
        else:
            worth = NOTABLE if nodes[i]["k"] == "notable" else 1
        # A rare huge number must not outweigh everything else
        worth = min(max(worth, .5), 2 * (NOTABLE if nodes[i]["k"] == "notable" else 1))
        for title in bonuses_of([line]):
            result[i, title] = result.get((i, title), 0) + worth
    return result
