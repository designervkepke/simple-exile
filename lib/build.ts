import type { TreeData } from './tree-types';

/** The number of points in GGG's official planner: 99 from levels and 24 from quests */
export const POINT_LIMIT = 123;

export const ATTRIBUTES = ['Strength', 'Dexterity', 'Intelligence'] as const;
/** Index in ATTRIBUTES */
export type Attribute = 0 | 1 | 2;

/** The player's build: indexes of nodes in tree.nodes. Only ever replaced as a whole. */
export interface Build {
  start: number | null;
  taken: ReadonlySet<number>;
  /** what is chosen on taken Attribute nodes */ attributes: ReadonlyMap<number, Attribute>;
}
export const EMPTY: Build = { start: null, taken: new Set(), attributes: new Map() };

/** The player's marks for the planner: want means the node must be taken, ban means never take it or pass through it */
export type Mark = 'want' | 'ban';
export type Marks = ReadonlyMap<number, Mark>;
export const marked = (marks: Marks, mark: Mark) => [...marks].flatMap(([i, m]) => m === mark ? [i] : []);

/** The build without banned nodes and everything that was held only by them */
export function without(tree: TreeData, build: Build, banned: ReadonlySet<number>): Build {
  if (build.start === null || ![...build.taken].some(i => banned.has(i))) return build;
  const near = new Map<number, number[]>([build.start, ...build.taken].map(i => [i, []]));
  for (const [a, b] of tree.edges) if (near.has(a) && near.has(b)) { near.get(a)!.push(b); near.get(b)!.push(a); }
  const taken = new Set<number>(), queue = [build.start];
  for (const i of queue) for (const j of near.get(i)!) if (j !== build.start && !banned.has(j) && !taken.has(j)) { taken.add(j); queue.push(j); }
  return { start: build.start, taken, attributes: new Map([...build.attributes].filter(([i]) => taken.has(i))) };
}

/** How much Strength, Dexterity and Intelligence the tree gives, without the class's base values */
export function sumAttributes(tree: TreeData, { taken, attributes }: Build) {
  const sum = [0, 0, 0];
  for (const i of taken) tree.nodes[i].a?.forEach((v, k) => { sum[k] += v; });
  for (const k of attributes.values()) sum[k] += 5;
  return sum;
}

/** What happens if a node is taken, or a taken one is given back */
export interface Plan { kind: 'add' | 'drop' | 'blocked'; start: number; nodes: number[] }

export type Rules = ReturnType<typeof createRules>;

export function createRules(tree: TreeData) {
  const { nodes, edges, ids } = tree;
  const near: number[][] = nodes.map(() => []);
  for (const [a, b] of edges) { near[a].push(b); near[b].push(a); }
  const hubs = new Set(tree.hubs);
  const isStart = (i: number) => nodes[i].k === 'start';
  /** Start positions and the classes that begin there: one position can have two */
  const starts = nodes.flatMap((n, i) => n.k === 'start' ? [{ index: i, names: (n.n ?? '').split(' / ') }] : []);

  /** Shortest road from the build to a node: fewest points, then the visually shorter one. Other classes' starts cannot be crossed. */
  function road(build: Build, target: number): Plan | null {
    const cost = new Map([[target, 0]]), next = new Map<number, number>();
    const isHome = (i: number) => build.start === null ? isStart(i) : i === build.start || build.taken.has(i);
    let home = -1;
    const queue = [target];
    for (const i of queue) for (const j of near[i]) {
      const arrived = isHome(j);
      if (isStart(j) && !arrived) continue;
      const way = cost.get(i)! + 1 + Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y) / 1e7;
      if (way >= (cost.get(j) ?? Infinity) - 1e-9 || (home >= 0 && way >= cost.get(home)!)) continue;
      cost.set(j, way);
      next.set(j, i);
      if (arrived) home = j; else queue.push(j);
    }
    if (home < 0) return null;
    const path: number[] = [];
    for (let i = next.get(home); i !== undefined; i = next.get(i)) path.push(i);
    return { kind: build.taken.size + path.length > POINT_LIMIT ? 'blocked' : 'add', start: build.start ?? home, nodes: path };
  }

  /** Build nodes that can be reached from the start without passing skip */
  function connected({ start, taken }: Build, skip = -1) {
    const seen = new Set<number>(), queue = start === null ? [] : [start];
    for (const i of queue) for (const j of near[i]) if (j !== skip && taken.has(j) && !seen.has(j)) { seen.add(j); queue.push(j); }
    return seen;
  }

  /** The main attribute of the class */
  function mainOf(start: number | null): Attribute {
    const a = start === null ? undefined : nodes[start].a;
    return (a ? a.indexOf(Math.max(...a)) : 0) as Attribute;
  }

  function plan(build: Build, target: number): Plan | null {
    if (!build.taken.has(target)) return road(build, target);
    const left = connected(build, target);
    return { kind: 'drop', start: build.start!, nodes: [...build.taken].filter(i => !left.has(i)) };
  }

  /** Attribute nodes along the way get the main attribute of the class: asking about each would take too long */
  function apply(build: Build, target: number, choice?: Attribute): Build {
    const p = plan(build, target);
    if (!p || p.kind === 'blocked') return build;
    const taken = new Set(build.taken), attributes = new Map(build.attributes);
    for (const i of p.nodes) {
      if (p.kind === 'drop') { taken.delete(i); attributes.delete(i); continue; }
      taken.add(i);
      if (hubs.has(i)) attributes.set(i, i === target && choice !== undefined ? choice : mainOf(p.start));
    }
    return { start: p.start, taken, attributes };
  }

  return {
    starts, plan,
    /** The build after a click on a node; the same one if it is not allowed */
    press: (build: Build, target: number) => apply(build, target),
    /** Take an Attribute node with this attribute, or change it on a taken one */
    choose(build: Build, target: number, choice: Attribute): Build {
      if (!build.taken.has(target)) return apply(build, target, choice);
      return build.attributes.get(target) === choice ? build : { ...build, attributes: new Map(build.attributes).set(target, choice) };
    },
    /** GGG ids are what we store: the order of nodes in our file may change */
    pack: ({ start, taken, attributes }: Build) => JSON.stringify({
      start: start === null ? null : ids[start], nodes: [...taken].map(i => ids[i]),
      attributes: Object.fromEntries([...attributes].map(([i, k]) => [ids[i], k])),
    }),
    unpack(text: string | null): Build {
      try {
        const saved = JSON.parse(text ?? 'null'), at = new Map(ids.map((id, i) => [id, i]));
        const start = at.get(saved?.start);
        if (start === undefined || !isStart(start) || !Array.isArray(saved.nodes)) return EMPTY;
        const taken = new Set<number>(saved.nodes.flatMap((id: string) => at.get(id) ?? []).filter((i: number) => nodes[i].k !== 'mastery' && !isStart(i)));
        const whole = connected({ start, taken, attributes: new Map() });   // part of it may have come loose after a tree update
        const fits = new Set([...whole].slice(0, POINT_LIMIT));   // traversal order from the start, so the beginning of the list is always connected
        const choiceOf = (i: number) => { const k = saved.attributes?.[ids[i]]; return k === 0 || k === 1 || k === 2 ? k : mainOf(start); };
        return { start, taken: fits, attributes: new Map([...fits].filter(i => hubs.has(i)).map(i => [i, choiceOf(i)])) };
      } catch { return EMPTY; }
    },
  };
}
