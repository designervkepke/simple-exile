// PoB Redux build corpus, https://github.com/pobredux/corpus-public
// CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
// Extracted SC and HC passive IDs only. No account data or inferred ranks.
// node scripts/import-corpus.mjs output.json [path/to/corpus-public]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const repo = 'https://github.com/pobredux/corpus-public';
const revision = '9101af8bcaac60bc274d40bfe93375b76b92cb20';
const league = 'Conquerors of Wraeclast';
const slug = 'conquerors-of-wraeclast';
const capturedAt = '2026-12-23';
const path = `poe2/${slug}/${capturedAt}`;

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function download(cwd) {
  // Only materialise the one snapshot, never combine dates or follow a moving branch.
  git(cwd, 'init', '-q');
  git(cwd, 'remote', 'add', 'origin', repo + '.git');
  git(cwd, 'fetch', '-q', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', revision);
  git(cwd, 'sparse-checkout', 'set', '--cone', path);
  git(cwd, 'checkout', '-q', '--detach', revision);
}

function readNodes(xml, build) {
  // This corpus contains one explicit, active PoB 2 spec per character.
  const tree = xml.match(/<Tree\b([^>]*)>([\s\S]*?)<\/Tree>/);
  const specs = tree?.[2].match(/<Spec\b[^>]*>/g);
  const raw = specs?.[0].match(/\bnodes="([\d,]+)"/)?.[1];
  if (!tree || !/\bactiveSpec="1"/.test(tree[1]) || specs?.length !== 1 ||
      !/\btreeVersion="1_0"/.test(specs[0]) || !raw || !/^\d+(,\d+)*$/.test(raw) ||
      xml.match(/<Build\b[^>]*\bascendClassName="([^"]+)"/)?.[1] !== build.ascendancy) {
    throw new Error(`Unexpected PoB 2 tree or ascendancy: ${build.id}`);
  }
  // Spec.nodes already contains weapon-set allocations. Count each node only once.
  return [...new Set(raw.split(',').map(Number))].sort((a, b) => a - b);
}

function extract(root) {
  if (git(root, 'rev-parse', 'HEAD') !== revision || git(root, 'status', '--porcelain', '--', path)) {
    throw new Error(`Expected an unmodified snapshot at ${revision}`);
  }
  const dir = join(root, path);
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  if (index.game !== 'poe2' || index.league !== slug || index.snapshot !== capturedAt) {
    throw new Error('Wrong game, league or date');
  }
  const characters = [];
  const ids = new Set();
  const counts = new Map();
  for (const build of index.builds) {
    const { id, leagueType, ascendancy } = build;
    if (!['SC', 'HC'].includes(leagueType) || !ascendancy || ascendancy === 'None') continue;
    if (!/^[a-f0-9]{12}$/.test(id) || ids.has(id)) throw new Error(`Invalid or duplicate ID: ${id}`);
    ids.add(id);
    const mode = leagueType.toLowerCase();
    const key = `${mode}:${ascendancy}`;
    const count = (counts.get(key) ?? 0) + 1;
    // The sample has no XP or official rank. Never truncate an unordered group to a fake top 100.
    if (count > 100) throw new Error(`Missing ladder ranks for ${key}`);
    counts.set(key, count);
    const xml = readFileSync(join(dir, 'builds', id + '.xml'), 'utf8');
    characters.push({ mode, ascendancy, id, nodes: readNodes(xml, build) });
  }
  if (!characters.length) throw new Error('No matching SC or HC trees');
  return { league, capturedAt, source: `${repo}/tree/${revision}/${path}`, sampling: 'ladder-sample', characters };
}

const [output, checkout] = process.argv.slice(2);
if (!output) throw new Error('Expected output.json [path/to/corpus-public]');
const temp = checkout ? null : mkdtempSync(join(tmpdir(), 'simple-exile-corpus-'));
try {
  if (temp) download(temp);
  const data = extract(temp ?? resolve(checkout));
  writeFileSync(output, JSON.stringify(data) + '\n');
  console.log(`Extracted ${data.characters.length} PoE 2 passive trees from ${data.source}`);
} finally {
  if (temp) rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
