import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregate } from '../scripts/ladder.mjs';
import { getSample } from '../.test-build/graph.js';
import tree from '../public/tree/tree.json' with { type: 'json' };
import snapshot from '../public/tree/ladder.json' with { type: 'json' };

// Indices intentionally differ from the ascending order of GGG IDs.
const small = {
  ids: ['60', '30', '10', '40', '20', '50', '70'],
  nodes: [
    { k: 'start', n: 'Witch / Sorceress' }, { k: 'small' }, { k: 'notable' },
    { k: 'small' }, { k: 'keystone' }, { k: 'start', n: 'Warrior' }, { k: 'mastery' },
  ],
  edges: [[0, 1], [1, 2], [1, 3], [3, 4]],
};
const row = (rank, nodes, mode = 'sc', ascendancy = 'Infernalist') =>
  ({ id: 'hero-' + rank, mode, ascendancy, rank, nodes });
function data(characters) {
  return aggregate({
    sampling: 'ranked', capturedAt: '2026-12-23', league: 'Example',
    source: 'https://example.com', characters,
  }, small);
}

test('joint is a measured intersection, not a product of marginal counts', () => {
  const rows = [
    row(1, [60, 30, 30, 10, 10, 70, 40, 20]), row(2, [30, 10]), row(3, [30, 40]),
    row(4, [10, 20]), row(1, [30, 40], 'hc'), row(1, [10], 'sc', 'Lich'),
  ];
  const aggregated = data(rows);
  const sc = getSample(small, aggregated, 'sc', 'Infernalist');
  assert.equal(sc.start, 0);
  assert.deepEqual([...sc.counts], [4, 3, 3, 2, 2, 0, 0]);
  assert.equal(sc.joint(0, 1), 3);
  assert.equal(sc.joint(1, 2), 2);
  assert.equal(sc.joint(2, 1), 2);
  assert.equal(sc.joint(2, 4), 2); // non-adjacent notable / keystone
  assert.equal(sc.joint(2, 3), 0); // non-adjacent small node is out of scope
  assert.equal(sc.joint(2, -1), 0);
  assert.equal(getSample(small, aggregated, 'hc', 'Infernalist').joint(1, 2), 0);
  assert.equal(getSample(small, aggregated, 'sc', 'Lich').joint(1, 2), 0);
  assert.deepEqual(data(rows.reverse()), aggregated);
  assert.ok(!JSON.stringify(aggregated).includes('hero-'));
});

test('ranking and deduplication happen before counting pairs', () => {
  const rows = Array.from({ length: 100 }, (_, i) => row(i + 1, [30]));
  const x = data([row(101, [30, 10]), { ...row(102, [30, 10]), id: 'hero-3' }, ...rows]);
  const sample = getSample(small, x, 'sc', 'Infernalist');
  assert.equal(sample.size, 100);
  assert.equal(sample.joint(1, 2), 0);
  assert.equal(sample.joint(1, 0), 100);
});

test('reject old format, wrong class start, non-edges and impossible or duplicate intersections', () => {
  const x = data([row(1, [30, 10, 40, 20]), row(2, [30, 10])]);
  const group = x.groups.sc.Infernalist;
  assert.equal(getSample(small, { ...x, version: 1 }, 'sc', 'Infernalist'), null);
  for (const change of [
    { start: 50 }, { pairs: undefined }, { pairs: [] },
    { pairs: [...group.pairs, [10, 40, 1]] }, { pairs: [...group.pairs, group.pairs[0]] },
    { pairs: group.pairs.map(([a, b]) => [a, b, 3]) },
    { nodes: [...group.nodes, [70, 1]] }, { nodes: [...group.nodes, [60, 1]] },
  ]) {
    const changed = { ...x, groups: { sc: { Infernalist: { ...group, ...change } } } };
    assert.equal(getSample(small, changed, 'sc', 'Infernalist'), null);
  }
});

test('all snapshot edge counts are symmetric and bounded by both endpoints', () => {
  for (const mode of ['sc', 'hc']) for (const asc of Object.keys(snapshot.groups[mode])) {
    const sample = getSample(tree, snapshot, mode, asc);
    const { counts, size, joint, start } = sample;
    assert.equal(counts[start], size);
    for (const [a, b] of tree.edges) {
      const count = joint(a, b);
      assert.equal(count, joint(b, a));
      assert.ok(count <= counts[a] && count <= counts[b]);
      assert.ok(count >= Math.max(0, counts[a] + counts[b] - size));
    }
  }
});
