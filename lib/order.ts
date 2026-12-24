import type { Build } from './build';
import { getGraph } from './graph';
import type { SolidKind, TreeData } from './tree-types';

/** Польза узла по виду. Keystone в конце: у них есть цена, к которой персонаж в начале не готов */
const WORTH: Record<SolidKind, number> = { small: 1, notable: 3, jewel: 1, keystone: .05 };
const TRAVEL = .3;                // узел Attribute: в основном дорога

/** В каком порядке брать узлы сборки. Начало списка любой длины связано со стартом. */
export function orderOf(tree: TreeData, { start, taken, ordered }: Build): number[] {
  if (start === null) return [];
  if (ordered) return [...taken];
  const graph = getGraph(tree);
  const near = new Map([start, ...taken].map(i => [
    i, graph.near[i].filter(j => j === start || taken.has(j)).sort((a, b) => a - b),
  ]));

  // Тема сборки: чем больше узлов дают бонус, тем раньше он нужен
  const theme = new Map<number, number>();
  const shared = tree.bonuses.map(b => b.nodes.filter(i => taken.has(i)));
  const most = Math.max(1, ...shared.map(list => list.length));
  for (const list of shared) for (const i of list) theme.set(i, Math.max(theme.get(i) ?? 0, list.length / most));
  const hubs = new Set(tree.hubs);
  const worth = (i: number) => hubs.has(i) ? TRAVEL : WORTH[tree.nodes[i].k as SolidKind] * (1 + 2 * (theme.get(i) ?? 0));

  const order: number[] = [], have = new Set([start]);
  while (order.length < taken.size) {
    // Кратчайшие дороги от того, что уже взято; из равных та, что полезнее
    const steps = new Map([...have].map(i => [i, 0])), gain = new Map([...have].map(i => [i, 0])), back = new Map<number, number>();
    const queue = [...have];
    let best = -1, rate = -1;
    for (const i of queue) {
      if (!have.has(i) && gain.get(i)! / steps.get(i)! > rate + 1e-9) { best = i; rate = gain.get(i)! / steps.get(i)!; }
      for (const j of near.get(i)!) if (!have.has(j)) {
        const step = steps.get(i)! + 1, sum = gain.get(i)! + worth(j), known = steps.get(j);
        if (known !== undefined && (known < step || gain.get(j)! >= sum)) continue;
        if (known === undefined) queue.push(j);
        steps.set(j, step); gain.set(j, sum); back.set(j, i);
      }
    }
    if (best < 0) break;            // остальное не связано со стартом, такого быть не должно
    const path: number[] = [];
    for (let i = best; !have.has(i); i = back.get(i)!) path.unshift(i);
    for (const i of path) { have.add(i); order.push(i); }
  }
  return order;
}
