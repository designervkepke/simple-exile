import catalog from './skill-gems.json';
import { modifierText } from './tree-search';
import type { TreeData } from './tree-types';

export interface Gem {
  name: string;
  tier: number;
  tags: string[];
  weapons: string[];
  types: string[];
  extraTypes: string[];
  mechanics: string[];
  minionTypes: string[];
}
export const gems: readonly Gem[] = catalog.gems;
export const weapons: readonly string[] = catalog.weapons;
export const byName = new Map(gems.map(g => [g.name, g]));
export const fitsWeapon = (gem: Gem, weapon: string) => !weapon || !gem.weapons.length || gem.weapons.includes(weapon);

export interface SkillFocus {
  gem: Gem;
  weapon: string;
  matches: ReadonlyMap<number, readonly string[]>;
  /** 1 — вспомогательная механика, 2 — прямой бонус, 3 — специализация. Не величина DPS. */
  strength: Uint8Array;
}

const effects = new WeakMap<TreeData, string[][]>();
function linesOf(tree: TreeData) {
  let lines = effects.get(tree);
  if (!lines) {
    lines = tree.nodes.map(n => n.k === 'small' || n.k === 'notable'
      ? (n.s ?? []).map(modifierText) : []);
    effects.set(tree, lines);
  }
  return lines;
}

// Ограничения проверяем в каждой строке отдельно. У одной пассивки могут быть
// независимые бонусы для персонажа и приспешников или для разных стихий.
function matcher(gem: Gem, weapon: string) {
  const tags = new Set([...gem.tags, ...gem.types, ...gem.extraTypes, ...gem.mechanics]);
  const has = (...keys: string[]) => keys.some(k => tags.has(k));
  const summon = !has('Offering') && (has('CreatesMinion', 'CreatesCompanion') || gem.tags[0] === 'Minion');
  const companion = has('Companion', 'CreatesCompanion', 'CreatesPackCompanion');
  const totem = has('Totem', 'SummonsTotem');
  const attack = has('Attack'), spell = has('Spell'), proj = has('Projectile');
  const hit = has('Hit'), dot = has('DamageOverTime', 'DegenOnlySpellDamage', 'AppliesDecay', 'CausesBurning');
  const damage = hit || dot || attack || has('Herald');
  const elemental = has('Fire', 'Cold', 'Lightning');
  const aoe = has('Area', 'AoE'), melee = has('Melee');
  const physical = has('Physical') || attack && !elemental && !has('Chaos');
  const weaponAttack = attack && gem.weapons.length > 0 && !has('NonWeaponAttack');
  const twoHand = /^(Two Hand |Quarterstaff|Talisman|Bow|Crossbow|Staff)/.test(weapon);
  const ranged = /^(Bow|Crossbow)$/.test(weapon);
  const dual = weapon.startsWith('Dual ');
  const shield = weapon.includes('Shield');
  const weaponRules: [RegExp, boolean][] = [
    [/\bBows?\b|\bArrows?\b|\bQuiver\b/i, weapon === 'Bow'],
    [/\bCrossbows?\b|\bBolts?\b|\bAmmunition\b/i, weapon === 'Crossbow'],
    [/\bSpears?\b/i, weapon === 'Spear'], [/\bQuartersta(ff|ves)\b/i, weapon === 'Quarterstaff'],
    [/\bSwords?\b/i, weapon.includes('Sword')], [/\bMaces?\b/i, weapon.includes('Mace')],
    [/\bDaggers?\b/i, weapon.includes('Dagger')], [/\b(Axes?|Flails?)\b/i, false],
    [/\bUnarmed\b/i, weapon === 'Unarmed'], [/\bDual Wield/i, dual],
    [/\bTwo[ -]Handed\b/i, twoHand], [/\bOne[ -]Handed\b/i, /^(One Hand |Dual |Dagger|Spear)/.test(weapon)],
    [/\bMelee Weapons?\b/i, !ranged && weapon !== 'Unarmed'],
    [/(?<!Energy )\bShields?\b/i, shield], [/\bShield Skills?\b/i, has('ShieldSkill')],
  ];
  const gates: [RegExp, boolean][] = [
    [/\bSpells?\b|Cast Speed/i, spell], [/\bAttacks?\b|Accuracy Rating/i, attack],
    [/\bMelee\b(?! Weapons?)/i, melee], [/\bStrikes?\b/i, has('Strike')],
    [/\bProjectiles?\b/i, proj], [/\bArea\b/i, aoe], [/\bSlams?\b|Aftershock/i, has('Slam')],
    [/Fissure/i, has('CreatesFissure')], [/Grenade/i, has('Grenade')], [/Hazard/i, has('Hazard')],
    [/\bTraps?\b/i, has('Trap', 'ThrowsTrap')], [/Fragment/i, has('Fragment')],
    [/\bDetonator/i, has('Detonator')], [/Channelling/i, has('Channelling', 'Channel')],
    [/Warcr(y|ies)/i, has('Warcry')], [/Shapeshift/i, has('Shapeshift')],
    [/Buried Blade/i, has('CreatesBuriedBlades')], [/Readied|Ready Stance/i, has('ReadiedSkill')],
    [/Meta Skills/i, has('Meta')], [/Invocation/i, has('Invocation')], [/Glory/i, has('CanGainGlory')],
    [/Plant Skills/i, has('Plant')], [/Shades/i, has('CreatesShades')],
    [/Herald/i, has('Herald')], [/Offering/i, has('Offering')], [/\bCurses?\b/i, has('Curse', 'AppliesCurse')],
    [/\bMarks?\b/i, has('Mark')], [/\bAura\b/i, has('Aura')], [/\bBanner/i, has('Banner')],
    [/Totem/i, totem], [/Ballista/i, has('TotemsAreBallistae')], [/Cooldown/i, has('Cooldown', 'AffectedByCooldownRate')],
    [/Skill Effect Duration/i, has('Duration')], [/Reservation Efficiency/i, has('HasReservation')],
    [/Fire Damage|Fire Resistance|Fire Skills?|Ignite|Flammability/i, has('Fire')],
    [/Cold Damage|Cold Resistance|Cold Skills?|Freeze|Chill/i, has('Cold')],
    [/Lightning Damage|Lightning Resistance|Lightning Skills?|\bShock/i, has('Lightning')],
    [/Chaos Damage|Chaos Resistance|Chaos Skills?|Wither/i, has('Chaos')],
    [/Physical Damage|Physical Skills?/i, physical], [/Elemental\b/i, elemental],
    [/\bHits?\b|Critical|Penetrat/i, hit], [/additional Projectile/i, !has('ProjectilesNumberModifiersNotApplied', 'FixedProjectiles')],
    [/\bChain/i, !has('CannotChain', 'NoProjectileChain', 'ProjectileNoCollision') && (proj || has('Chains'))],
    [/\b(Pierce|Fork)\b/i, proj && !has('ProjectileNoCollision', 'NoPierce')],
    [/Skill Speed|Attack Speed|Cast Speed/i, !has('Instant', 'NoAttackOrCastTime')],
  ];
  return (raw: string): number => {
    // Без снаряжения и контекста боя не предполагаем заряды, состояния врага,
    // баффы, произвольную конверсию или выполнение условий срабатывания.
    if (/\b(less|cannot|never|instead|against|if|recently|unless|per|taken|every|after|when|before|during)\b|for each|on (Crit|Kill|Full|Low)|\bwhile (?!wielding|holding|Shapeshifted|Dual Wielding)|\bin your Presence\b/i.test(raw)) return 0;
    if (/Jagged Ground|Ambushing Skills|consuming Heat|cost Life|increased (?:Grenade )?Detonation Time/i.test(raw)) return 0;
    if (/reduced/i.test(raw) && !/reduced (Grenade|Trap) Detonation Time/i.test(raw)) return 0;
    if (has('HasReservation') && /increased Spirit Reservation Efficiency of Skills/i.test(raw)) return 1;
    if (summon && /\b(Minions?|Companions?|Command Skills?)\b/i.test(raw)) {
      if (/non-(Minion|Companion)/i.test(raw) || /Reservation Efficiency/.test(raw) && !has('HasReservation')) return 0;
      if (/Companion/i.test(raw) && !companion || /Command Skill/i.test(raw) && !has('CommandableMinion')) return 0;
      if (/Temporary|Minion Duration/i.test(raw) && has('Persistent') || /Revive/i.test(raw) && !has('Persistent')) return 0;
      if (/Damage|Attack Speed/i.test(raw) && gem.minionTypes.length && !gem.minionTypes.includes('Hit') && !/Damage Reduction/i.test(raw)) return 0;
      if (/increased (?:Physical )?Damage|increased Minion Damage|Reservation Efficiency|Command Skill|Damage as (?:Extra )?\w+ Damage|to Limit/i.test(raw)) return 3;
      if (/Attack and Cast Speed|Critical Damage Bonus|Revive .*faster/i.test(raw)) return 2;
      if (/Attack Speed/.test(raw) && !gem.minionTypes.includes('Attack')) return 0;
      if (/Area of Effect/.test(raw) && !gem.minionTypes.includes('Area')) return 0;
      return /maximum Life|Movement Speed|Attack Speed|Area of Effect|Cooldown Recovery Rate|Resistances?|Damage Reduction|Evasion Rating/i.test(raw) ? 1 : 0;
    }
    // Unearth also has a player spell hit. Pure summons do not inherit player damage.
    if (summon && !gem.types.includes('Hit')) return 0;
    if (has('Poison') && /increased (?:Magnitude of Poison you inflict|Poison Duration)|Poisons you inflict deal Damage .* faster/i.test(raw)) return 3;
    if (has('Bleed') && /increased (?:Magnitude of Bleeding you inflict|Bleeding Duration)|Bleeding you inflict deals damage .* faster/i.test(raw)) return 3;
    const l = raw.replace(/Attack and Cast Speed/gi, attack || spell ? 'Skill Speed' : 'Attack and Cast Speed');
    if (/non-(Minion|Companion)/i.test(l)) return has('HasReservation') && /increased Reservation Efficiency/i.test(l) ? 1 : 0;
    if (/Minion|Companion|Presence|Thorns|Parry|Parried|Echoed|Empowered|Boosted|Rage|Triggered|Invocated|Opening Blows|Sand Disks|Surrounded|Bleed|Poison|Charges?|Ailment Threshold|on you\b|you take|Attack Block|Martial Weapon/i.test(l)) return 0;
    let specific = false;
    for (const [pattern, fits] of weaponRules) {
      if (!pattern.test(l)) continue;
      if (!fits || !weaponAttack && !(has('ShieldSkill') && /\bShield\b/i.test(l))) return 0;
      specific = true;
    }
    if (gates.some(([pattern, ok]) => !ok && pattern.test(l))) return 0;
    if (damage && /increased (?:Ignite (?:Magnitude|Duration)|Shock Duration|(?:Chill and )?Freeze Duration on Enemies)|Ignites you inflict deal Damage .* faster/i.test(l)) return 1;
    if (/\b(?:Grenade|Trap|Hazard|Warcry|Totem|Ballista|Offering|Mark|Curse|Banner|Herald|Aura|Fragment|Slam|Detonator|Channelling|Fissure)s?\b/i.test(l) &&
      /increased (?:\w+ ){0,3}(?:Damage|Speed|Magnitude|Effect|Duration|Limit)|Aftershock|additional Projectile|additional Curse|Cooldown Use|Detonation Time|chance to Rearm|to (?:Ballista Totem|Trap) Limit|to Level|activate a second time|faster Curse Activation/i.test(l)) return 3;
    if (/increased Glory generation|chance to not consume Glory/i.test(l)) return 2;
    if (/increased (?:Reservation Efficiency|Skill Effect Duration|Cooldown Recovery Rate)|increased (?:\w+ )?Area of Effect|to Level of all/i.test(l)) return specific ? 3 : 1;
    if (spell && /increased Cast Speed/i.test(l)) return 2;
    if (!damage) return 0;
    if (/increased (?:\w+ ){0,3}Damage\b|more Maximum Lightning Damage|Penetrates .*Resistance|as Extra \w+ Damage/i.test(l)) {
      if (/^Gain .*of (?:Physical|Lightning|Cold|Fire|Elemental) Damage as/i.test(l)) return 0;
      if (/^.*increased (?:Critical |Critical Spell )?Damage Bonus/i.test(l)) return specific ? 3 : 1;
      return specific || /\b(Fire|Cold|Lightning|Chaos|Melee|Projectile|Physical|Area|Elemental|Shapeshifted)\b/i.test(l) ? 3 : 2;
    }
    if (/increased (?:Melee )?(Attack|Cast|Skill) Speed/i.test(l)) return specific ? 3 : 2;
    if (/additional (?:Projectile|Target)|chance to (Pierce|Chain)|increased Projectile Speed/i.test(l) && (proj || has('Chains'))) return specific ? 3 : 2;
    if (/increased (?:Accuracy Rating|Critical Hit Chance|Freeze Buildup|Magnitude of (?:Chill|Shock|Ignite))|to Critical (?:Hit Chance|Damage Bonus)|increased Crossbow Reload speed|increased Bolt Speed|to Melee Strike Range/i.test(l)) return specific ? 2 : 1;
    return 0;
  };
}

export function skillFocus(tree: TreeData, gemName: string, weapon: string): SkillFocus {
  const gem = byName.get(gemName);
  if (!gem || weapon && !weapons.includes(weapon) || !fitsWeapon(gem, weapon) || !weapon && gem.weapons.length) {
    throw new Error('Choose a compatible main skill and weapon');
  }
  const score = matcher(gem, weapon);
  const strength = new Uint8Array(tree.nodes.length);
  const matches = new Map<number, string[]>();
  linesOf(tree).forEach((lines, i) => {
    const reasons: string[] = [];
    for (const line of lines) {
      const value = score(line);
      if (!value) continue;
      strength[i] = Math.max(strength[i], value);
      reasons.push(line);
    }
    if (reasons.length) matches.set(i, reasons);
  });
  return { gem, weapon, matches, strength };
}
