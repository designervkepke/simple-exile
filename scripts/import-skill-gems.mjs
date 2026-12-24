// node scripts/import-skill-gems.mjs [directory containing Data/, e.g. PoB/src]
// Extract facts from generated game data without evaluating any Lua.
// Gem and skill data © Grinding Gear Games, via Path of Building Community.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const version = '0.27.0';
const revision = 'fe64d19f40608af7595d4a737441c7651aa33e2f';
const project = 'PathOfBuildingCommunity/PathOfBuilding-PoE2';
const source = 'https://github.com/' + project + '/tree/' + revision + '/src/Data';
// git ls-tree -r v0.27.0 -- src/Data/Gems.lua 'src/Data/Skills/act_*.lua'
// Check local data, too, so another installed version never receives this provenance.
const files = {
  'Gems.lua': '44e7b7c24157bb99429bb3040110712f3cc53b73',
  'Skills/act_dex.lua': 'a5f429b4b29707196bcf76889f151a4118640369',
  'Skills/act_int.lua': '2cc9c4cbf0678143ff0986bccc01f19efe4ed026',
  'Skills/act_str.lua': 'd100a9ea39b1be5988fec0a4d72e0ca896f28b83',
};
async function load(file) {
  const local = process.argv[2];
  let text;
  if (local) {
    text = await readFile(join(local, 'Data', file), 'utf8');
  } else {
    const url = 'https://raw.githubusercontent.com/' + project + '/' + revision + '/src/Data/' + file;
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' fetching ' + file);
    text = await res.text();
  }
  text = text.replace(/\r\n/g, '\n');
  const hash = createHash('sha1').update('blob ' + Buffer.byteLength(text) + '\0' + text).digest('hex');
  if (hash !== files[file]) throw new Error('Expected PoB ' + version + ' for ' + file);
  return text;
}

// Keep weapon combinations distinct. In particular a Staff and a Quarterstaff
// are different items even though PoB's internal weapon class can be "Staff".
const melee = ['Spear', 'Dagger', 'Dual Daggers', 'Dagger & Parrying Shield', 'One Hand Mace',
  'Two Hand Mace', 'One Hand Sword', 'Two Hand Sword', 'Dual Swords', 'Quarterstaff', 'Talisman'];
const martial = ['Bow', 'Crossbow', ...melee];
const shields = ['Armoured Shield', 'Shield', 'Dagger & Parrying Shield'];
const weapons = [...martial, 'Armoured Shield', 'Shield', 'Unarmed', 'Wand', 'Staff', 'Sceptre'];
const expand = new Map([
  ['Any Martial Weapon', martial],
  ['Any Melee Martial Weapon', melee],
  ['Any Shield', shields],
  ['Dagger', ['Dagger', 'Dual Daggers', 'Dagger & Parrying Shield']],
  ['One Hand Sword', ['One Hand Sword', 'Dual Swords']],
]);
function equipment(g) {
  // The Rhoa can only be mounted with one of these two weapons, per its skill description.
  if (g.name === 'Rhoa Mount') return ['Bow', 'Spear'];
  if (!g.weaponRequirements) return [];
  const allowed = g.weaponRequirements.split(/, | or /).flatMap(w => expand.get(w) ?? [w]);
  if (allowed.some(w => !weapons.includes(w))) throw new Error('Unknown weapon for ' + g.name);
  return [...new Set(allowed)];
}

const [items, ...activeFiles] = await Promise.all(Object.keys(files).map(load));
const effects = new Map();
for (const file of activeFiles) {
  for (const [, id, body] of file.matchAll(/^skills\["([^"]+)"\] = \{\n([\s\S]*?)^\}/gm)) {
    const types = key => {
      const flags = body.match(new RegExp('^\\t' + key + ' = \\{([^}]*)\\}', 'm'))?.[1] ?? '';
      return [...new Set([...flags.matchAll(/\[SkillType\.(\w+)\] = true/g)].map(m => m[1]))];
    };
    const stats = body.split('\n\tstatSets = {')[1] ?? '';
    // A restriction on the secondary shards of Ice Shot does not limit the arrows.
    const primary = stats.split(/\n\t\t\[\d+\] = \{/)[1] ?? '';
    const mechanics = [];
    if (primary.includes('"cannot_pierce"')) mechanics.push('NoPierce');
    if (primary.includes('"base_projectiles_cannot_chain"')) mechanics.push('NoProjectileChain');
    if (primary.includes('"number_of_projectiles_cannot_be_modified"')) mechanics.push('FixedProjectiles');
    if (/"(display_skill_poisons_without_hit|global_poison_on_hit)"|"base_chance_to_poison_on_hit_%", [1-9]/.test(stats)) mechanics.push('Poison');
    if (/"base_chance_to_inflict_bleeding_%", [1-9]/.test(stats)) mechanics.push('Bleed');
    effects.set(id, { types: types('skillTypes'), minionTypes: types('minionSkillTypes'), mechanics });
  }
}

const gems = [];
const names = new Set();
for (const [, body] of items.matchAll(/^\t\["Metadata\/Items\/Gems\/SkillGem[^"]+"\] = \{\n([\s\S]*?)^\t\},/gm)) {
  const g = Object.fromEntries([...body.matchAll(/^\t\t(\w+) = (?:"([^"]+)"|(\d+)),/gm)]
    .map(([, key, value, number]) => [key, value ?? number]));
  // Tier zero covers grants from equipment, ascendancies and other non-engraved variants.
  const tier = Number(g.Tier);
  if (!tier || g.gemType === 'Support' || !body.includes('grants_active_skill = true')) continue;
  const { name, gemType, grantedEffectId } = g;
  const effect = effects.get(grantedEffectId);
  if (!name || !gemType || names.has(name) || !effect?.types.length) throw new Error('Invalid gem ' + name);
  names.add(name);
  // Preserve the distinction between a cast, its triggered payload (e.g. Fire Trap)
  // and a minion's own actions. A projectile minion does not make its owner an archer.
  const tags = [gemType, ...(g.tagString?.split(', ') ?? [])];
  const extra = Object.keys(g).filter(k => k.startsWith('additionalGrantedEffectId'))
    .map(k => effects.get(g[k])).filter(Boolean);
  const ailments = extra.flatMap(e => e.mechanics.filter(key => key === 'Poison' || key === 'Bleed'));
  gems.push({ name, tier, tags, weapons: equipment(g), ...effect,
    mechanics: [...new Set([...effect.mechanics, ...ailments])],
    extraTypes: [...new Set(extra.flatMap(e => e.types))] });
}
if (gems.length !== 290) throw new Error('Unexpected count for PoB ' + version + ': ' + gems.length);
gems.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

const metadata = { source, version, attribution: 'Gem and skill data © Grinding Gear Games via Path of Building Community', weapons };
const result = JSON.stringify(metadata, null, 2).slice(0, -2) + ',\n  "gems": [\n' +
  gems.map(g => '    ' + JSON.stringify(g)).join(',\n') + '\n  ]\n}\n';
await writeFile(new URL('../lib/skill-gems.json', import.meta.url), result);
console.log('Imported ' + gems.length + ' engraved skill and spirit gems from PoB ' + version);
