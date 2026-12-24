import assert from 'node:assert/strict';
import test from 'node:test';
import catalog from '../lib/skill-gems.json' with { type: 'json' };

const { weapons, gems } = catalog;
const byName = new Map(gems.map(g => [g.name, g]));

test('the pinned PoB snapshot contains unique engraved gems with valid equipment and types', () => {
  assert.equal(gems.length, 290);
  assert.equal(byName.size, gems.length);
  assert.equal(weapons.length, new Set(weapons).size);
  for (const g of gems) {
    assert.ok(g.name && Number.isInteger(g.tier) && g.tier > 0);
    assert.ok(g.types.length && g.tags.length && !g.tags.includes('Support'), g.name);
    assert.ok(g.weapons.every(w => weapons.includes(w)), g.name);
    for (const list of [g.weapons, g.tags, g.types, g.extraTypes, g.minionTypes]) {
      assert.equal(list.length, new Set(list).size, g.name);
    }
  }
  for (const granted of ['Skeletal Warrior', 'Demon Magus', 'Summon Infernal Hound', 'Spectre: {0}']) {
    assert.equal(byName.has(granted), false);
  }
});

test('engraved skills distinguish singular weapons, alternative loadouts and unrestricted spells', () => {
  const allows = name => byName.get(name).weapons;
  assert.deepEqual(allows('Ice Shot'), ['Bow']);
  assert.deepEqual(allows('Explosive Shot'), ['Crossbow']);
  assert.deepEqual(allows('Ice Strike'), ['Quarterstaff']);
  assert.deepEqual(allows('Earthquake'), ['One Hand Mace', 'Two Hand Mace']);
  assert.deepEqual(allows('Supercharged Slam'), ['Two Hand Mace']);
  assert.deepEqual(allows('Shield Charge'), ['Armoured Shield']);
  assert.deepEqual(allows('Cyclone'), ['Dual Swords', 'Two Hand Sword']);
  assert.deepEqual(allows('Duplicity'), ['Dagger & Parrying Shield', 'Dual Daggers']);
  assert.deepEqual(allows('Fireball'), []);
  assert.ok(allows('Herald of Ice').includes('Bow'));
  assert.ok(!allows('Herald of Ice').includes('Wand'));
  assert.ok(!allows('Ancestral Cry').includes('Bow'));
  assert.ok(allows('Ancestral Cry').includes('Unarmed'));
});

test('damage types are preserved separately for main skills, triggered effects and minions', () => {
  assert.deepEqual(byName.get('Ice Shot').tags, ['Attack', 'Projectile', 'Cold', 'Repeatable']);
  assert.ok(byName.get('Contagion').types.includes('DamageOverTime'));
  assert.ok(!byName.get('Contagion').types.includes('Hit'));
  assert.ok(byName.get('Fire Trap').extraTypes.includes('Hit'));
  assert.ok(byName.get('Shockwave Totem').extraTypes.includes('UsedByTotem'));
  const arsonist = byName.get('Skeletal Arsonist');
  assert.ok(arsonist.types.includes('CreatesMinion'));
  assert.ok(arsonist.minionTypes.includes('Projectile'));
  assert.ok(!arsonist.types.includes('Projectile'));
});
