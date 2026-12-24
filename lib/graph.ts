import type { TreeData } from './tree-types';
import classes from './ascendancies.json';

export type Mode = 'sc' | 'hc';

export interface Ladder {
  version: 2;
  league: string;
  capturedAt: string;
  source: string;
  sampling: 'ranked' | 'ladder-sample';
  groups: Record<Mode, Record<string, {
    size: number;
    start: number;
    nodes: [gggID: number, count: number][];
    pairs: [gggA: number, gggB: number, count: number][];
  }>>;
}

export interface GraphSample {
  mode: Mode;
  ascendancy: string;
  size: number;
  start: number;
  /** Сколько разных персонажей взяли узел, по внутреннему индексу */
  counts: Uint8Array;
  /** Сколько взяли оба соседних узла или оба notable/keystone. Порядок покупки неизвестен. */
  joint(a: number, b: number): number;
}

interface Graph {
  near: readonly (readonly number[])[];
  index: ReadonlyMap<string, number>;
}

// У всех вариантов classTree одни и те же рёбра, порядок узлов и ID.
const cache = new WeakMap<TreeData['edges'], Graph>();
const heroes = new Map(Object.entries(classes).flatMap(([hero, names]) => names.map(name => [name, hero] as const)));

export function getGraph(tree: TreeData): Graph {
  const cached = cache.get(tree.edges);
  if (cached) return cached;
  const near: number[][] = tree.nodes.map(() => []);
  for (const [a, b] of tree.edges) {
    near[a].push(b);
    near[b].push(a);
  }
  const graph = { near, index: new Map(tree.ids.map((id, i) => [id, i])) };
  cache.set(tree.edges, graph);
  return graph;
}

/** Порядок в tree.json может меняться. В снимке храним только номера GGG. */
export function getSample(tree: TreeData, ladder: Ladder, mode: Mode, ascendancy: string): GraphSample | null {
  const group = ladder?.groups?.[mode]?.[ascendancy];
  if (!group || ladder.version !== 2 || !Array.isArray(group.nodes) || !group.nodes.length ||
      !Array.isArray(group.pairs) || !Number.isInteger(group.size) || group.size < 1 || group.size > 100) return null;
  const { index, near } = getGraph(tree);
  const n = tree.nodes.length, hero = heroes.get(ascendancy);
  const start = index.get(String(group.start));
  if (!hero || !Number.isSafeInteger(group.start) || start === undefined || tree.nodes[start].k !== 'start' ||
      !tree.nodes[start].n?.split(' / ').includes(hero)) return null;

  const counts = new Uint8Array(n);
  const anchors: number[] = [];
  const isAnchor = (i: number) => tree.nodes[i].k === 'notable' || tree.nodes[i].k === 'keystone';
  for (const pair of group.nodes) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const [id, count] = pair;
    const i = index.get(String(id));
    // Не используем частично устаревшие данные после замены дерева.
    if (!Number.isSafeInteger(id) || i === undefined || counts[i] || !Number.isInteger(count) || count < 1 ||
        count > group.size || tree.nodes[i].k === 'start' || tree.nodes[i].k === 'mastery') return null;
    counts[i] = count;
    if (isAnchor(i)) anchors.push(i);
  }

  const pairs = new Map<number, number>();
  const key = (i: number, j: number) => i < j ? i * n + j : j * n + i;
  for (const pair of group.pairs) {
    if (!Array.isArray(pair) || pair.length !== 3) return null;
    const [a, b, count] = pair;
    const i = index.get(String(a)), j = index.get(String(b));
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a >= b || i === undefined || j === undefined ||
        !Number.isInteger(count) || count < 1 || count > Math.min(counts[i], counts[j]) ||
        count < counts[i] + counts[j] - group.size || pairs.has(key(i, j)) ||
        !(isAnchor(i) && isAnchor(j)) && !near[i].includes(j)) return null;
    pairs.set(key(i, j), count);
  }
  // Соседний узел взят вместе со стартом ровно столько раз, сколько он взят сам.
  counts[start] = group.size;
  for (const j of near[start]) if (counts[j]) pairs.set(key(start, j), counts[j]);
  // При сумме частот свыше 100% нулевое пересечение невозможно.
  const missing = (i: number, j: number) => counts[i] + counts[j] > group.size && !pairs.has(key(i, j));
  for (let i = 0; i < n; i++) if (counts[i]) {
    for (const j of near[i]) if (j > i && missing(i, j)) return null;
  }
  for (const i of anchors) for (const j of anchors) if (j > i && missing(i, j)) return null;

  function joint(i: number, j: number) {
    if (!counts[i] || !counts[j]) return 0;
    return i === j ? counts[i] : pairs.get(key(i, j)) ?? 0;
  }
  return { mode, ascendancy, size: group.size, start, counts, joint };
}
