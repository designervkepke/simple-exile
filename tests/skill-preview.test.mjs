import test from 'node:test';
import assert from 'node:assert/strict';
import { classTree } from '../.test-build/class-tree.js';
import { classUsage, skillPreview } from '../.test-build/skill-preview.js';
import { skillFocus } from '../.test-build/skill-focus.js';
import { getSample } from '../.test-build/graph.js';
import { createRules, EMPTY } from '../.test-build/build.js';
import base from '../public/tree/tree.json' with { type: 'json' };
import ladder from '../public/tree/ladder.json' with { type: 'json' };

const options = { start: 0, hero: 'A', build: EMPTY, budget: 6, keep: false, keystones: [], all: false };
const mock = {
  nodes: ['start', 'small', 'small', 'small', 'start', 'keystone', 'notable', 'mastery', 'small', 'small'].map(k => ({ k })),
  ids: Array.from({ length: 10 }, (_, i) => String(i)),
  edges: [[0, 1], [1, 2], [2, 3], [3, 4], [1, 5], [5, 6], [1, 7], [7, 8], [4, 9]],
};
const focus = { matches: new Map([1, 2, 3, 6, 8, 9].map(i => [i, ['Damage']])) };
const show = extra => skillPreview(mock, focus, { ...options, ...extra }).matches;
const usage = { name: 'A', size: 2, mode: 'hc', counts: [0, 0, 0, 1, 0, 0, 0, 0, 1, 1] };

test('nearest starts share ties, budgets include the destination, other starts and masteries cannot be crossed', () => {
  assert.deepEqual([...show({}).keys()], [1, 2]);
  assert.deepEqual([...show({ start: 4, hero: 'B' }).keys()], [2, 3, 9]);
  assert.deepEqual([...show({ budget: 1 }).keys()], [1]);
  assert.equal(show({ budget: 0 }).size, 0);
  assert.deepEqual([...show({ usage }).keys()], [1, 2, 3]);
  assert.deepEqual([...show({ usage, budget: 2 }).keys()], [1, 2]);
  assert.deepEqual([...show({ keystones: [5] }).keys()], [1, 2, 6]);
  assert.equal(show({ all: true, budget: 1 }), focus.matches);
  assert.equal(show({ hero: undefined }), focus.matches);
  assert.deepEqual(focus.matches.get(1), ['Damage']);
});

test('continue starts from kept passives, ignoring allocations at a different start', () => {
  const build = { ...EMPTY, start: 0, taken: new Set([1, 2]) };
  assert.deepEqual([...show({ build, keep: true, budget: 1 }).keys()], [1, 2, 3]);
  assert.deepEqual([...show({ build, keep: true, budget: 0 }).keys()], [1, 2]);
  assert.deepEqual([...show({ build, keep: false, budget: 1 }).keys()], [1]);
  assert.deepEqual([...show({ build: { ...build, start: 4 }, keep: true, budget: 1 }).keys()], [1]);
  assert.match(show({ build, keep: true, budget: 1 }).get(3).at(-1), /1 point from kept tree/);
});

test('base class usage is the sum of that class in the chosen league, even when two classes share a start', () => {
  for (const mode of ['sc', 'hc']) {
    const ranger = classUsage(base, ladder, mode, 'Ranger');
    const deadeye = getSample(base, ladder, mode, 'Deadeye');
    const pathfinder = getSample(base, ladder, mode, 'Pathfinder');
    assert.equal(ranger.size, deadeye.size + pathfinder.size);
    for (let i = 0; i < base.nodes.length; i++) assert.equal(ranger.counts[i], deadeye.counts[i] + pathfinder.counts[i]);
    assert.notDeepEqual(classUsage(base, ladder, mode, 'Huntress').counts, ranger.counts);
    assert.equal(classUsage(base, ladder, mode, 'Unknown'), undefined);
  }
});

test('shared starts still use class-specific modifiers, without changing the skill used by the solver', () => {
  const start = createRules(base).starts.find(s => s.names.includes('Witch')).index;
  const i = base.ids.indexOf('4739');
  for (const hero of ['Witch', 'Sorceress']) {
    const tree = classTree(base, hero);
    const skill = skillFocus(tree, 'Skeletal Arsonist', 'Sceptre');
    const saved = [...skill.matches.keys()];
    const preview = skillPreview(tree, skill, { ...options, start, hero, budget: 15 });
    assert.equal(preview.matches.has(i), hero === 'Witch');
    assert.ok(preview.matches.size < skill.matches.size);
    assert.deepEqual([...skill.matches.keys()], saved);
    assert.equal(preview.focus, skill);
  }
});
