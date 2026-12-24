import classes from './ascendancies.json';
import type { Build } from './build';
import { getGraph, getSample, type GraphSample, type Ladder, type Mode } from './graph';
import type { SkillFocus } from './skill-focus';
import type { TreeData } from './tree-types';

export interface SkillPreview {
  tree: TreeData;
  focus: SkillFocus;
  hero?: string;
  start: number | null;
  matches: ReadonlyMap<number, readonly string[]>;
}

export interface Usage {
  name: string;
  mode: Mode;
  size: number;
  counts: Uint8Array | Uint16Array;
}

/** One league only. For a base class, pool its ascendancies by character count.
 * Classes that share a starting point must still have separate samples. */
export function classUsage(tree: TreeData, ladder: Ladder, mode: Mode, hero: string): Usage | undefined {
  const names: string[] | undefined = (classes as Record<string, string[]>)[hero];
  if (!names) return;
  const samples = names.map(name => getSample(tree, ladder, mode, name))
    .filter((s): s is GraphSample => s !== null);
  if (!samples.length) return;
  const counts = new Uint16Array(tree.nodes.length);
  let size = 0;
  for (const sample of samples) {
    size += sample.size;
    for (let i = 0; i < counts.length; i++) counts[i] += sample.counts[i];
  }
  return { name: hero, mode, counts, size };
}

/** Shortest real point cost. Other starts are never a shortcut. */
function costs(tree: TreeData, roots: number[], allowed: Set<number>) {
  const { near } = getGraph(tree);
  const distance = new Float64Array(near.length).fill(Infinity);
  for (const i of roots) distance[i] = 0;
  const queue = [...roots];
  for (const i of queue) for (const j of near[i]) {
    if (distance[j] !== Infinity) continue;
    const kind = tree.nodes[j].k;
    if (kind === 'start' || kind === 'mastery' || kind === 'keystone' && !allowed.has(j)) continue;
    distance[j] = distance[i] + 1;
    queue.push(j);
  }
  return distance;
}

interface Options {
  start: number | null;
  hero?: string;
  budget: number;
  build: Build;
  keep: boolean;
  keystones: readonly number[];
  usage?: Usage;
  all: boolean;
}

/** Apply a display filter only. The solver still sees every compatible modifier. */
export function skillPreview(tree: TreeData, focus: SkillFocus, options: Options): SkillPreview {
  const { start, hero, budget, build, keep, keystones, usage, all } = options;
  const preview = { tree, focus, hero, start, matches: focus.matches };
  if (start === null || !hero || all) return preview;
  const same = build.start === start;
  const continuing = same && keep;
  const roots = continuing ? [start, ...build.taken] : [start];
  const allowed = new Set(keystones);
  const cost = costs(tree, roots, allowed);
  const nearest = costs(tree, tree.nodes.flatMap((n, i) => n.k === 'start' ? [i] : []), allowed);
  const matches = new Map<number, readonly string[]>();
  for (const [i, reasons] of focus.matches) {
    if (cost[i] > budget) continue;
    const allocated = same && build.taken.has(i);
    const local = cost[i] <= nearest[i];
    const count = usage?.counts[i] ?? 0;
    // Keep ties between equally close class starts. The sample can extend the
    // nearby region, even for an unusual route through a neighbouring class.
    if (!local && !count && !allocated) continue;
    const source = continuing ? 'from kept tree' : 'from start';
    const price = cost[i] ? cost[i] + (cost[i] === 1 ? ' point ' : ' points ') + source : 'kept';
    const detail = [hero, price];
    if (count && usage) detail.push(usage.name === hero ? count + '/' + usage.size + ' ' + usage.mode.toUpperCase() + ' trees' : 'seen in ' + usage.name);
    else if (local) detail.push(continuing ? 'near your tree' : 'near class start');
    else detail.push('allocated');
    matches.set(i, [...reasons, detail.join(' · ')]);
  }
  return { ...preview, matches };
}
