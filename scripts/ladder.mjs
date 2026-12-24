import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import names from '../lib/ascendancies.json' with { type: 'json' };

const heroes = new Map(Object.entries(names).flatMap(([hero, list]) => list.map(name => [name, hero])));
const limit = 100;

// Count the two endpoints in the SAME allocation. The final tree doesn't
// reveal which end was taken first. The same applies to distant notable pairs.
function summarise(top, tree, eligible, near, anchor) {
  const hero = heroes.get(top[0].ascendancy);
  const start = tree.nodes.findIndex(n => n.k === 'start' && n.n?.split(' / ').includes(hero));
  if (start < 0) throw new Error('Missing class start for ' + hero);

  const frequency = new Map(), together = new Map();
  const n = tree.nodes.length;
  for (const row of top) {
    const unique = new Set(row.nodes.filter(id => eligible.has(id)));
    if (!unique.size) throw new Error('No matching passives in ' + row.mode + '/' + row.ascendancy);
    const indices = [...unique].sort((a, b) => a - b).map(id => eligible.get(id));
    for (const [pos, a] of indices.entries()) {
      frequency.set(a, (frequency.get(a) ?? 0) + 1);
      for (let k = pos + 1; k < indices.length; k++) {
        const b = indices[k];
        if (!(anchor[a] && anchor[b]) && !near[a].has(b)) continue;
        const key = a * n + b;
        together.set(key, (together.get(key) ?? 0) + 1);
      }
    }
  }
  const ggg = i => Number(tree.ids[i]);
  const nodes = [...frequency].map(([i, count]) => [ggg(i), count]).sort(([a], [b]) => a - b);
  const pairs = [...together].map(([key, count]) => [ggg(Math.floor(key / n)), ggg(key % n), count]);
  pairs.sort(([a, b], [c, d]) => a - c || b - d);
  return { size: top.length, start: ggg(start), nodes, pairs };
}

// Characters are grouped before ranking. A missing rank is never guessed from
// level, input order or the anonymous ID. The public export contains counts only.
export function aggregate(input, tree) {
  const { league, capturedAt, source, sampling, characters } = input;
  if (typeof league !== 'string' || !league.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(capturedAt) ||
      new Date(capturedAt).toISOString().slice(0, 10) !== capturedAt || new URL(source).protocol !== 'https:' ||
      !['ranked', 'ladder-sample'].includes(sampling) || !Array.isArray(characters)) {
    throw new Error('Expected one dated HTTPS ladder source with ranked or ladder-sample characters');
  }
  const eligible = new Map();
  const near = tree.nodes.map(() => new Set());
  const anchor = tree.nodes.map(n => n.k === 'notable' || n.k === 'keystone');
  tree.nodes.forEach((node, i) => {
    if (node.k !== 'start' && node.k !== 'mastery') eligible.set(Number(tree.ids[i]), i);
  });
  for (const [a, b] of tree.edges) { near[a].add(b); near[b].add(a); }
  const buckets = new Map();
  for (const row of characters) {
    const { mode, ascendancy, id, rank, nodes } = row;
    if (mode === 'ssf' || mode === 'hcssf') continue;
    if (!['sc', 'hc'].includes(mode) || !heroes.has(ascendancy) || typeof id !== 'string' || !id.trim() ||
        !Array.isArray(nodes) || !nodes.length || !nodes.every(Number.isSafeInteger) ||
        (sampling === 'ranked' && (!Number.isSafeInteger(rank) || rank < 1))) {
      throw new Error('Invalid character, mode, ascendancy, GGG nodes or rank');
    }
    const key = mode + '/' + ascendancy;
    const bucket = buckets.get(key) ?? new Map();
    const previous = bucket.get(id);
    if (!previous || rank < previous.rank) bucket.set(id, row);
    buckets.set(key, bucket);
  }
  if (!buckets.size) throw new Error('No trade league trees');
  const groups = { sc: {}, hc: {} };
  for (const key of [...buckets.keys()].sort()) {
    const rows = [...buckets.get(key).values()];
    if (sampling === 'ranked') {
      rows.sort((a, b) => a.rank - b.rank);
      if (rows.some((r, i) => r.rank === rows[i-1]?.rank)) throw new Error('Duplicate rank in ' + key);
    } else if (rows.length > limit) throw new Error('Ranks required above 100 in ' + key);
    const top = rows.slice(0, limit);
    const { mode, ascendancy } = top[0];
    groups[mode][ascendancy] = summarise(top, tree, eligible, near, anchor);
  }
  return { version: 2, league, capturedAt, source, sampling, groups };
}

// One line per ascendancy keeps updates to a single group local in a diff.
function serialise({ groups, ...meta }) {
  const sections = Object.entries(groups).map(([mode, entries]) => {
    const lines = Object.entries(entries).map(([name, group]) => `      ${JSON.stringify(name)}: ${JSON.stringify(group)}`);
    return `    "${mode}": {\n${lines.join(',\n')}\n    }`;
  });
  return `${JSON.stringify(meta, null, 2).slice(0, -2)},\n  "groups": {\n${sections.join(',\n')}\n  }\n}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = process.argv[2];
  if (!input) throw new Error('Usage: npm run ladder -- snapshot.json');
  const tree = JSON.parse(readFileSync(new URL('../public/tree/tree.json', import.meta.url), 'utf8'));
  const snapshot = aggregate(JSON.parse(readFileSync(input, 'utf8')), tree);
  const output = new URL('../public/tree/ladder.json', import.meta.url);
  writeFileSync(output, serialise(snapshot));
  for (const mode of ['sc', 'hc']) {
    const groups = Object.values(snapshot.groups[mode]);
    const total = groups.reduce((s, g) => s + g.size, 0);
    console.log(mode, snapshot.capturedAt, groups.length, 'ascendancies,', total, 'characters');
  }
}
