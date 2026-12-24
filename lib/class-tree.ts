import type { TreeData } from './tree-types';

const cache = new WeakMap<TreeData, Map<string, TreeData>>();

/** The tree as a class sees it: same positions and links, but some nodes near the start are its own. Always the same object for the same class */
export function classTree(base: TreeData, name: string | undefined): TreeData {
  const own = name === undefined ? undefined : base.classes[name];
  if (!own) return base;
  const made = cache.get(base) ?? new Map<string, TreeData>();
  cache.set(base, made);
  let tree = made.get(name!);
  if (!tree) {
    const replaced = new Map(own.nodes), old = (i: number) => !replaced.has(i);
    tree = {
      ...base,
      nodes: base.nodes.map((n, i) => { const mine = replaced.get(i); return mine ? { x: n.x, y: n.y, k: n.k, ...mine } : n; }),
      bonuses: base.bonuses.map(b => {
        const mine = own.bonuses[b.title] ?? [];
        return { ...b, nodes: [...b.nodes.filter(old), ...mine.map(([i]) => i)], worth: [...b.worth.filter((_, k) => old(b.nodes[k])), ...mine.map(([, worth]) => worth)] };
      }),
      needs: [...base.needs.filter(([i]) => old(i)), ...own.needs],
      sides: { survival: [...base.sides.survival.filter(old), ...own.sides.survival], damage: [...base.sides.damage.filter(old), ...own.sides.damage] },
    };
    made.set(name!, tree);
  }
  return tree;
}
