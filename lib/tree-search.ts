import type { TreeData } from './tree-types';

const MARKUP = /\[(?:[^\]|]*\|)?([^\]]*)\]/g;   // [Id|Text] and [Text]
const cache = new WeakMap<TreeData, string[]>();

/** Name and effects of each node in one line, without markup */
function textsOf(tree: TreeData) {
  let texts = cache.get(tree);
  if (!texts) {
    texts = tree.nodes.map(n => n.k === 'mastery' || n.k === 'start' ? '' : [n.n, ...n.s ?? []].join(' ').replace(MARKUP, '$1').replace(/\s+/g, ' ').toLowerCase());
    cache.set(tree, texts);
  }
  return texts;
}

/** Nodes that contain every word of the query. null: nothing to search for yet. */
export function findNodes(tree: TreeData, query: string, simple: boolean): Set<number> | null {
  const words = query.toLowerCase().split(/[\s&]+/).filter(Boolean);
  if (words.join('').length < 2) return null;
  const has = (text: string) => words.every(w => text.includes(w));
  const found = new Set<number>();
  textsOf(tree).forEach((text, i) => { if (text && has(text)) found.add(i); });
  // People type the name of a cluster, but its nodes may not contain those words
  if (simple) for (const c of tree.clusters) if (has(c.title.toLowerCase()) && !c.nodes.some(i => found.has(i))) c.nodes.forEach(i => found.add(i));
  return found;
}

/** Nodes that give at least one of the picked bonuses. null: the filter is empty. */
export function filterNodes(tree: TreeData, picked: string[]): Set<number> | null {
  if (!picked.length) return null;
  return new Set(tree.bonuses.filter(b => picked.includes(b.title)).flatMap(b => b.nodes));
}
