import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import names from '../lib/ascendancies.json' with { type: 'json' };

const known = new Set(Object.values(names).flat());
const limit = 100;

// Characters are grouped before ranking. A missing rank is never guessed from
// level, input order or the anonymous ID. The public export contains counts only.
export function aggregate(input, tree) {
  const { league, capturedAt, source, sampling, characters } = input;
  if (typeof league !== 'string' || !league.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(capturedAt) ||
      new Date(capturedAt).toISOString().slice(0, 10) !== capturedAt || new URL(source).protocol !== 'https:' ||
      !['ranked', 'ladder-sample'].includes(sampling) || !Array.isArray(characters)) {
    throw new Error('Expected one dated HTTPS ladder source with ranked or ladder-sample characters');
  }
  const eligible = new Set(tree.ids.filter((_, i) => !['start', 'mastery'].includes(tree.nodes[i].k)).map(Number));
  const buckets = new Map();
  for (const row of characters) {
    const { mode, ascendancy, id, rank, nodes } = row;
    if (mode === 'ssf' || mode === 'hcssf') continue;
    if (!['sc', 'hc'].includes(mode) || !known.has(ascendancy) || typeof id !== 'string' || !id.trim() ||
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
    const counts = new Map();
    for (const row of top) {
      const unique = new Set(row.nodes.filter(id => eligible.has(id)));
      if (!unique.size) throw new Error('No matching passives in ' + key);
      for (const id of unique) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const { mode, ascendancy } = top[0];
    groups[mode][ascendancy] = { size: top.length, nodes: [...counts].sort(([a], [b]) => a - b) };
  }
  return { league, capturedAt, source, sampling, groups };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = process.argv[2];
  if (!input) throw new Error('Usage: npm run ladder -- snapshot.json');
  const tree = JSON.parse(readFileSync(new URL('../public/tree/tree.json', import.meta.url), 'utf8'));
  const snapshot = aggregate(JSON.parse(readFileSync(input, 'utf8')), tree);
  const output = new URL('../public/tree/ladder.json', import.meta.url);
  writeFileSync(output, JSON.stringify(snapshot) + '\n');
  for (const mode of ['sc', 'hc']) {
    const groups = Object.values(snapshot.groups[mode]);
    const total = groups.reduce((s, g) => s + g.size, 0);
    console.log(mode, snapshot.capturedAt, groups.length, 'ascendancies,', total, 'characters');
  }
}
