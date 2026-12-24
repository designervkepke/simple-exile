import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregate } from '../scripts/ladder.mjs';
import { getSample } from '../.test-build/graph.js';
import { createRules, sumAttributes } from '../.test-build/build.js';
import { classTree } from '../.test-build/class-tree.js';
import { search } from '../.test-build/planner.js';
import { conditional, linkCost } from '../.test-build/ladder-planner.js';
import tree from '../public/tree/tree.json' with { type: 'json' };
import snapshot from '../public/tree/ladder.json' with { type: 'json' };

function model(edges, kinds, goals = []) {
  const nodes = [{ k: 'start', n: 'Witch', a: [5, 5, 10] }, ...kinds.map(k => ({ k }))];
  return { ids: nodes.map((_, i) => String(i)), nodes, edges, hubs: [], needs: [],
    sides: { survival: [], damage: [] },
    bonuses: [{ title: 'Focus', group: 'Other', nodes: goals, worth: goals.map((_, i) => i ? .01 : 1000) }] };
}
function data(model, rows) {
  const characters = rows.map((nodes, i) => ({ mode: 'sc', id: 'hero' + i, ascendancy: 'Infernalist', nodes }));
  const ladder = aggregate({ league: 'Example', source: 'https://example.org', capturedAt: '2026-12-23',
    sampling: 'ladder-sample', characters }, model);
  return getSample(model, ladder, 'sc', 'Infernalist');
}
const keep = (...keys) => ({ taken: new Set(keys), start: 0, attributes: new Map() });
function run(model, sample, points, extra = {}) {
  const it = search(model, { sample, start: sample.start, points, bonuses: ['Focus'], attributes: [0, 0, 0], keystones: [], ...extra });
  let step = it.next();
  while (!step.done) step = it.next();
  return step.value;
}

test('reversing edge evidence alone flips the choice, even with a 1000 vs 0.01 static feature weight', () => {
  const t = model([[0,1],[0,4],[1,2],[1,3],[2,4],[3,4]], Array(4).fill('small'), [2,3]);
  const a = data(t, [[1,2],[4,3]]), b = data(t, [[1,3],[4,2]]);
  assert.deepEqual(a.counts, b.counts);
  assert.deepEqual([...run(t, a, 1, { keep: keep(1) }).taken], [1,2]);
  assert.deepEqual([...run(t, b, 1, { keep: keep(1) }).taken], [1,3]);
  const many = data(t, Array.from({ length: 100 }, (_, i) => i % 2 ? [1,2] : [4,3]));
  assert.ok(conditional(many, 1, 2) > conditional(a, 1, 2));
});

test('distant notable co-allocation distinguishes branches with identical local evidence', () => {
  const t = model([[0,1],[0,2],[1,2],[2,3],[2,4]], ['notable','small','notable','notable'], [3,4]);
  const a = data(t, [[1,2,3],[2,4]]), b = data(t, [[1,2,4],[2,3]]);
  assert.deepEqual(a.counts, b.counts);
  for (const [i,j] of t.edges) assert.equal(a.joint(i,j), b.joint(i,j));
  assert.deepEqual([...run(t, a, 1, { keep: keep(1,2) }).taken], [1,2,3]);
  assert.deepEqual([...run(t, b, 1, { keep: keep(1,2) }).taken], [1,2,4]);
});

test('prefer observed routes, allow unseen connectors under a tight budget, never reward unseen leaves', () => {
  const t = model([[0,1],[0,2],[2,3],[3,4],[1,4],[4,5]], Array(5).fill('small'), [4,5]);
  const s = data(t, Array(8).fill([2,3,4]));
  assert.deepEqual([...run(t, s, 5).taken], [2,3,4]);
  assert.deepEqual([...run(t, s, 2).taken], [1,4]);
  assert.ok(linkCost(data(t, Array(100).fill([2,3,4])), 0, 1) > linkCost(s, 0, 1));
  assert.ok(run(t, s, 1, { keep: keep(2,3,4,5) }).taken.has(5));
});

test('requested keystones, attribute needs, kept allocations and jewel limits override the sample', () => {
  const t = model([[0,1],[1,2],[1,3],[1,4],[1,5],[1,6]], ['small','small','keystone','jewel','jewel','keystone']);
  t.hubs = [2];
  const s = data(t, [[1,6,5],[1,5]]);
  const result = run(t, s, 4, { keep: keep(1), attributes: [5,0,0], sockets: 1, keystones: [3] });
  assert.deepEqual([...result.taken].slice(0, 2), [1,3]);
  assert.deepEqual(result.taken, new Set([1,3,2,5]));
  assert.deepEqual(sumAttributes(t, result), [5,0,0]);
  assert.equal(result.taken.has(6), false);
  assert.deepEqual([...run(t, s, 3, { sockets: 0 }).taken], [1]);
  const rules = createRules(t);
  const corrupted = JSON.stringify({ start: '0', nodes: ['5','1'], ordered: true });
  assert.equal(rules.unpack(corrupted).ordered, undefined);
});

test('Huntress Companions + Evasion follows its own ladder group without banning individual nodes', {
  // These two passives can become popular in a later snapshot.
  skip: !snapshot.source.includes('/9101af8bcaac60bc274d40bfe93375b76b92cb20/'),
}, () => {
  const t = classTree(tree, 'Huntress');
  const ids = ['companions3','companions6'].map(id => t.names.indexOf(id));
  const options = { bonuses: ['Companions','Evasion'], balance: .5 };
  const sample = getSample(t, snapshot, 'sc', 'Amazon');
  const result = run(t, sample, 123, options);
  assert.equal(result.taken.size, 123);
  assert.ok(ids.every(i => sample.counts[i] === 0 && !result.taken.has(i)));
  assert.ok([...result.taken].every(i => sample.counts[i] > 0));
  const links = t.edges.filter(([i, j]) => result.taken.has(i) && result.taken.has(j));
  assert.ok(links.every(([i, j]) => sample.joint(i, j) > 0));
  for (const name of options.bonuses) assert.ok(t.bonuses.find(b => b.title === name).nodes.some(i => result.taken.has(i)));
  const other = getSample(t, snapshot, 'sc', 'Spirit Walker');
  assert.ok(run(t, other, 123, options).taken.has(ids[1]));
  assert.deepEqual([...run(t, sample, 123, options).taken], [...result.taken]);
});
