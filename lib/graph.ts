import type { TreeData } from './tree-types';

export type Mode = 'sc' | 'hc';

export interface Ladder {
  league: string;
  capturedAt: string;
  source: string;
  sampling: 'ranked' | 'ladder-sample';
  groups: Record<Mode, Record<string, { size: number; nodes: [gggID: number, count: number][] }>>;
}

export interface GraphSample {
  mode: Mode;
  ascendancy: string;
  size: number;
  /** Сколько разных персонажей взяли узел, по внутреннему индексу */
  counts: Uint8Array;
}

interface Graph {
  near: readonly (readonly number[])[];
  index: ReadonlyMap<string, number>;
}

// У всех вариантов classTree одни и те же рёбра, порядок узлов и ID.
const cache = new WeakMap<TreeData['edges'], Graph>();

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
  const group = ladder.groups[mode]?.[ascendancy];
  if (!group || !Array.isArray(group.nodes) || !Number.isInteger(group.size) || group.size < 1 || group.size > 100) return null;
  const { index } = getGraph(tree);
  const counts = new Uint8Array(tree.nodes.length);
  for (const pair of group.nodes) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const [id, count] = pair;
    const i = index.get(String(id));
    // Не используем частично устаревшие данные после замены дерева.
    if (i === undefined || counts[i] || !Number.isInteger(count) || count < 1 || count > group.size) return null;
    counts[i] = count;
  }
  return group.nodes.length ? { mode, ascendancy, size: group.size, counts } : null;
}
