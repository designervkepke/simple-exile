import type { TreeData } from './tree-types';

/** An entry of public/tree/ascendancies.json, built by scripts/ascendancies.py */
export interface Ascendancy {
  /** GGG's id, the .build file expects it */ id: string;
  name: string;
  class: string;
  /** image name in public/ascendancies */ image: string;
  /** what to build if the player picked no bonuses */ features: string[];
  /** bonus -> how close it is to the ascendancy, from 0 to 1 */ themes: Record<string, number>;
  /** GGG node id -> its weight for the ascendancy; missing means 0 */ weights: Record<string, number>;
}

export const portrait = (a: Ascendancy, small = false) => `/ascendancies/${a.image}${small ? '-small' : ''}.webp`;

const cache = new WeakMap<Ascendancy, { ids: string[]; weights: Float64Array }>();

/** Weights in the order of tree.nodes. Always the same array for the same ascendancy */
export function weightsOf(tree: TreeData, ascendancy: Ascendancy): Float64Array {
  let made = cache.get(ascendancy);
  if (made?.ids !== tree.ids) cache.set(ascendancy, made = { ids: tree.ids, weights: Float64Array.from(tree.ids, id => ascendancy.weights[id] ?? 0) });
  return made.weights;
}
