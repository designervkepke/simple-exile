import assert from 'node:assert/strict';
import test from 'node:test';
import { createRules } from '../.test-build/build.js';
import { classTree } from '../.test-build/class-tree.js';
import { getGraph, getSample } from '../.test-build/graph.js';
import { orderOf } from '../.test-build/order.js';
import { search } from '../.test-build/planner.js';
import { skillFocus } from '../.test-build/skill-focus.js';
import tree from '../public/tree/tree.json' with { type: 'json' };
import snapshot from '../public/tree/ladder.json' with { type: 'json' };

// Use GGG IDs, since e.g. both two-handed nodes share a display name.
function check(hero, gem, weapon, yes, no) {
  const view = classTree(tree, hero);
  const { matches } = skillFocus(view, gem, weapon);
  for (const id of [...yes, ...no]) {
    const index = view.ids.indexOf(String(id));
    assert.ok(index >= 0, 'Unknown passive ' + id);
    const label = [hero, gem, weapon, id, ...view.nodes[index].s].join(' / ');
    assert.equal(matches.has(index), yes.includes(id), label);
    if (yes.includes(id)) assert.ok(matches.get(index).some(reason => reason.trim()), label);
  }
}

test('Ice Shot matches bows and cold attacks, excluding spell, crossbow, grenade and melee-only modifiers', () => {
  check('Ranger', 'Ice Shot', 'Bow',
    [8573, 18969, 12078, 50121, 31825, 42794, 17101],
    [44430, 19767, 45319, 22682, 29514, 56761, 29997, 63545, 24367]);
});

test('Fireball matches spells, projectiles, fire and spell area damage, excluding attack-only effects', () => {
  check('Sorceress', 'Fireball', 'Wand',
    [45319, 51416, 12078, 24367, 2446, 17107],
    [17101, 42794, 37250, 32903, 8573, 29514, 63545, 50121]);
});

test('Skeletal Arsonist uses minion modifiers and the current class variant of the start area', () => {
  // The Witch gets both spell and minion damage on 4739. Only spell damage remains on Sorceress.
  check('Witch', 'Skeletal Arsonist', 'Sceptre',
    [63545, 4739, 56284], [57933, 45319, 24367, 2446, 9050, 17101, 12078]);
  check('Sorceress', 'Skeletal Arsonist', 'Sceptre', [63545], [4739]);
});

test('Ice Strike matches melee, quarterstaff and cold attacks, excluding ranged or spell area damage', () => {
  check('Monk', 'Ice Strike', 'Quarterstaff',
    [44516, 326, 56761, 31825, 37250], [12078, 8573, 17107, 19767, 45319]);
});

test('changing only the weapon changes applicable nodes for the same gem', () => {
  check('Warrior', 'Earthquake', 'One Hand Mace', [56761], [29997, 14997]);
  check('Warrior', 'Earthquake', 'Two Hand Mace', [56761, 29997, 14997], [8573]);
});

test('cross-check restrictions and payloads instead of assuming all projectiles and ailments work alike', () => {
  check('Ranger', 'Poisonburst Arrow', 'Bow', [4083], [38971, 34187]);
  check('Huntress', 'Rake', 'Spear', [38971], [4083, 8573]);
  check('Shadow', 'Poison Trap', '', [4083], [8573, 27955]);
  check('Ranger', 'Ice Shot', 'Bow', [41210], [4083, 34187, 27955, 45751]);
  // 41210 also has generic projectile damage. Only its second line is conditional.
  const chain = name => skillFocus(tree, name, 'Bow').matches.get(tree.ids.indexOf('41210')).join(' ');
  assert.match(chain('Ice Shot'), /Chain/);
  assert.match(chain('Rain of Arrows'), /Projectile Damage/);
  assert.doesNotMatch(chain('Rain of Arrows'), /Chain/);
  check('Warrior', 'Shield Charge', 'Armoured Shield', [45751], [29997]);
  check('Witch', 'Unearth', '', [29098, 63545], [57933]);
  check('Witch', 'Contagion', 'Wand', [29098], [55596, 63545, 4083]);
  assert.throws(() => skillFocus(tree, 'Ice Shot', 'Crossbow'));
  assert.throws(() => skillFocus(tree, 'Ice Shot', ''));
  assert.throws(() => skillFocus(tree, 'Fireball', 'unknown'));
});

test('same class, skill, league and point budget can take different one- and two-handed branches', () => {
  const view = classTree(tree, 'Warrior');
  const sample = getSample(view, snapshot, 'hc', 'Titan');
  const plan = weapon => {
    const skill = skillFocus(view, 'Earthquake', weapon);
    const it = search(view, { start: sample.start, sample, skill, points: 90, balance: .5,
      bonuses: [], attributes: [0, 0, 0], keystones: [] });
    let step = it.next();
    while (!step.done) step = it.next();
    return [...step.value.taken].flatMap(i => skill.matches.get(i) ?? []).join(' ');
  };
  const one = plan('One Hand Mace'), two = plan('Two Hand Mace');
  assert.match(one, /One Handed/);
  assert.doesNotMatch(one, /Two Handed/);
  assert.match(two, /Two Handed/);
  assert.doesNotMatch(two, /One Handed/);
});

test('the skill affects the actual route with or without a ladder, and skill order survives saving', () => {
  const view = classTree(tree, 'Witch');
  const rules = createRules(view);
  const { near } = getGraph(view);
  const start = rules.starts.find(s => s.names.includes('Witch')).index;
  const spell = skillFocus(view, 'Fireball', 'Wand');
  const minion = skillFocus(view, 'Skeletal Arsonist', 'Sceptre');
  const sample = getSample(view, snapshot, 'sc', 'Infernalist');
  assert.ok(sample);
  for (const cohort of [sample, undefined]) {
    function plan(skill, other) {
      const it = search(view, { start, sample: cohort, skill, points: 60, balance: .5,
        bonuses: [], attributes: [0, 0, 0], keystones: [] });
      let step = it.next();
      while (!step.done) step = it.next();
      const build = step.value;
      assert.equal(build.start, start);
      assert.ok(build.taken.size > 0 && build.taken.size <= 60);
      const restored = rules.unpack(rules.pack(build));
      const order = orderOf(view, restored);
      assert.deepEqual(order, orderOf(view, build));
      assert.deepEqual(new Set(order), build.taken);
      const seen = new Set([start]);
      for (const i of order) {
        assert.ok(near[i].some(j => seen.has(j)), 'Unreachable passive ' + view.ids[i]);
        seen.add(i);
      }
      // The mixed start nodes fit both gems, so those alone are insufficient evidence.
      assert.ok(order.some(i => skill.matches.has(i) && !other.matches.has(i)));
      return build.taken;
    }
    assert.notDeepEqual(plan(spell, minion), plan(minion, spell));
  }
});
