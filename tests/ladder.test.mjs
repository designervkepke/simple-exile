import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregate } from '../scripts/ladder.mjs';
import { getGraph, getSample } from '../.test-build/graph.js';
import { createRules, EMPTY, POINT_LIMIT } from '../.test-build/build.js';
import { search } from '../.test-build/planner.js';
import { classTree } from '../.test-build/class-tree.js';
import { orderOf } from '../.test-build/order.js';
import tree from '../public/tree/tree.json' with { type: 'json' };
import ladder from '../public/tree/ladder.json' with { type: 'json' };
import classes from '../lib/ascendancies.json' with { type: 'json' };

const rules = createRules(tree);
const startFor = name => rules.starts.find(s => s.names.includes(name)).index;
const start = startFor('Witch');
const graph = getGraph(tree);
const [a, b] = graph.near[start];
const id = i => Number(tree.ids[i]);
const fixture = { sampling: 'ranked', capturedAt: '2026-12-23', league: 'Example', source: 'https://example.com' };
const row = (rank, mode = 'sc', ascendancy = 'Infernalist') => ({
  mode, ascendancy, id: 'hero' + rank, rank, nodes: [id(a), id(a), id(start), -1],
});

function plan(hero, sample, points, extra = {}) {
  const view = classTree(tree, hero);
  const it = search(view, {
    start: startFor(hero), sample, points, attributes: [0, 0, 0], bonuses: [], keystones: [], ...extra,
  });
  let step = it.next();
  // Для статистики проверяем весь маршрут. Для Custom достаточно первого прохода.
  while (!step.done) step = it.next(!sample);
  return step.value;
}

test('getGraph shares topology across class views, maps GGG IDs and preserves both directions', () => {
  assert.equal(getGraph(classTree(tree, 'Witch')), graph);
  assert.equal(graph.index.size, tree.nodes.length);
  for (const [i, j] of tree.edges) {
    assert.ok(graph.near[i].includes(j) && graph.near[j].includes(i));
    assert.equal(graph.index.get(tree.ids[i]), i);
  }
});

test('top 100 by rank per mode and ascendancy, distinct characters and counts, no SSF', () => {
  const characters = Array.from({ length: 101 }, (_, i) => row(101 - i));
  characters[0].nodes = [id(b)]; // 101-й пришёл первым, не должен попасть в результат
  characters.push(row(2), row(1, 'ssf'), row(1, 'hcssf'), row(1, 'sc', 'Lich'), { ...row(1, 'hc'), nodes: [id(b)] });
  const result = aggregate({ ...fixture, characters }, tree);
  assert.deepEqual(result.groups.sc.Infernalist, { size: 100, nodes: [[id(a), 100]], start: id(start), pairs: [] });
  assert.equal(result.groups.sc.Lich.size, 1);
  assert.equal(result.groups.hc.Infernalist.size, 1);
  assert.deepEqual(Object.keys(result.groups), ['sc', 'hc']);
  assert.ok(!JSON.stringify(result).includes('hero'));
  const sc = getSample(tree, result, 'sc', 'Infernalist');
  const hc = getSample(tree, result, 'hc', 'Infernalist');
  assert.equal(sc.counts[b], 0);
  assert.equal(hc.counts[b], 1);
  assert.equal(getSample(tree, result, 'hc', 'Lich'), null);
  assert.deepEqual([...plan('Witch', sc, 1).taken], [a]);
  assert.deepEqual([...plan('Witch', hc, 1).taken], [b]);
});

test('unranked records cannot masquerade as top 100, invalid rows fail before publishing', () => {
  const input = (characters, sampling = 'ranked') => aggregate({ ...fixture, characters, sampling }, tree);
  assert.throws(() => input([{ ...row(1), rank: undefined }]), /rank/);
  assert.throws(() => input([row(1), { ...row(1), id: 'other' }]), /Duplicate rank/);
  assert.throws(() => input([{ ...row(1), nodes: [-1, id(start)] }]), /matching passives/);
  assert.throws(() => input(Array.from({ length: 101 }, (_, i) => row(i + 1)), 'ladder-sample'), /Ranks required/);
  assert.throws(() => input([row(1, 'ssf')]), /No trade/);
});

test('every shipped group maps to this tree and produces a connected, editable allocation', () => {
  for (const [hero, names] of Object.entries(classes)) for (const asc of names) {
    for (const mode of ['sc', 'hc']) {
      const sample = getSample(tree, ladder, mode, asc);
      assert.ok(sample && sample.size > 0 && sample.size <= 100, mode + ' ' + asc);
      const built = plan(hero, sample, 37);
      assert.equal(built.start, startFor(hero));
      assert.ok(built.taken.size > 0 && built.taken.size <= 37);
      assert.ok([...built.taken].every(i => tree.nodes[i].k !== 'keystone'));
      assert.ok([...built.taken].some(i => sample.counts[i]));
      assert.deepEqual(rules.unpack(rules.pack(built)), built);
      assert.deepEqual(orderOf(tree, rules.unpack(rules.pack(built))), [...built.taken]);
      const have = new Set([built.start]);
      for (const i of orderOf(tree, built)) {
        assert.ok(graph.near[i].some(j => have.has(j)));
        have.add(i);
      }
      assert.equal(have.size, built.taken.size + 1);
    }
  }
});

test('keep, budget and hand-selected goals also work without a ladder', () => {
  const kept = rules.press({ ...EMPTY, start }, a);
  const finished = plan('Witch', getSample(tree, ladder, 'sc', 'Infernalist'), 200, { keep: kept });
  assert.ok(finished.taken.has(a) && finished.taken.size <= POINT_LIMIT);
  assert.equal(plan('Witch', null, 10).taken.size, 0);
  assert.ok(plan('Witch', null, 20, { bonuses: ['Energy Shield'] }).taken.size > 0);
});
