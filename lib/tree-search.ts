import type { TreeData } from './tree-types';

const MARKUP = /\[(?:[^\]|]*\|)?([^\]]*)\]/g;   // [Id|Текст] и [Текст]
const cache = new WeakMap<TreeData, string[]>();

export function modifierText(text: string) {
  return text.replace(MARKUP, '$1').replace(/\s+/g, ' ').trim();
}

/** Название и эффекты каждого узла одной строкой, без разметки */
function textsOf(tree: TreeData) {
  let texts = cache.get(tree);
  if (!texts) {
    texts = tree.nodes.map(n => n.k === 'mastery' || n.k === 'start' ? '' : modifierText([n.n, ...n.s ?? []].join(' ')).toLowerCase());
    cache.set(tree, texts);
  }
  return texts;
}

/** Узлы, где есть все слова запроса. null: искать пока нечего. */
export function findNodes(tree: TreeData, query: string, simple: boolean): Set<number> | null {
  const words = query.toLowerCase().split(/[\s&]+/).filter(Boolean);
  if (words.join('').length < 2) return null;
  const has = (text: string) => words.every(w => text.includes(w));
  const found = new Set<number>();
  textsOf(tree).forEach((text, i) => { if (text && has(text)) found.add(i); });
  // Человек набирает название кластера, а внутри таких слов может и не быть
  if (simple) for (const c of tree.clusters) if (has(c.title.toLowerCase()) && !c.nodes.some(i => found.has(i))) c.nodes.forEach(i => found.add(i));
  return found;
}

/** Узлы, которые дают хотя бы один из выбранных бонусов. null: фильтр пуст. */
export function filterNodes(tree: TreeData, picked: string[]): Set<number> | null {
  if (!picked.length) return null;
  return new Set(tree.bonuses.filter(b => picked.includes(b.title)).flatMap(b => b.nodes));
}
