import type { Build } from './build';
import type { TreeData } from './tree-types';

const KEYSTONE = .05;             // last: they come at a price that a character is not ready for early on
const JEWEL = 1;                  // an empty socket is only useful once there is a jewel
const PLAIN = .5;                 // a node whose effect is not in any bonus
const TRAVEL = .3;                // Attribute node: mostly a road

/** The order in which to take build nodes: the ones that give this build the most come first. weights: node weights for the ascendancy. A beginning of the list of any length is connected to the start. */
export function orderOf(tree: TreeData, { start, taken }: Build, weights?: Float64Array): number[] {
  if (start === null) return [];
  const near = new Map<number, number[]>([start, ...taken].map(i => [i, []]));
  for (const [a, b] of tree.edges) if (near.has(a) && near.has(b)) { near.get(a)!.push(b); near.get(b)!.push(a); }
  for (const list of near.values()) list.sort((a, b) => a - b);   // the order does not depend on how the build was put together

  // Theme of the build: the more nodes give a bonus, the earlier it is needed
  const value = new Map<number, number>();
  const shared = tree.bonuses.map(b => b.nodes.flatMap((i, k) => taken.has(i) ? [[i, b.worth[k]]] : []));
  const most = Math.max(1, ...shared.map(list => list.length));
  for (const list of shared) for (const [i, amount] of list) value.set(i, (value.get(i) ?? 0) + amount * (1 + 2 * list.length / most));
  const hubs = new Set(tree.hubs);
  const worth = (i: number) => {
    const { k } = tree.nodes[i];
    return hubs.has(i) ? TRAVEL : k === 'keystone' ? KEYSTONE : k === 'jewel' ? JEWEL : (value.get(i) ?? PLAIN) + (weights?.[i] ?? 0);
  };

  const order: number[] = [], have = new Set([start]);
  while (order.length < taken.size) {
    // Shortest roads from what is already taken; among equal ones, the more useful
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
    if (best < 0) break;            // the rest is not connected to the start, which should never happen
    const path: number[] = [];
    for (let i = best; !have.has(i); i = back.get(i)!) path.unshift(i);
    for (const i of path) { have.add(i); order.push(i); }
  }
  return order;
}
