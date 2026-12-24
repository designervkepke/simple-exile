import type { TreeData } from './tree-types';
import { getGraph } from './graph';

/** Столько очков в официальном планировщике GGG: 99 за уровни и 24 за задания */
export const POINT_LIMIT = 123;

export const ATTRIBUTES = ['Strength', 'Dexterity', 'Intelligence'] as const;
/** Номер в ATTRIBUTES */
export type Attribute = 0 | 1 | 2;

/** Сборка игрока: индексы узлов в tree.nodes. Меняется только целиком. */
export interface Build {
  start: number | null;
  taken: ReadonlySet<number>;
  /** Статистический план уже хранит связный порядок покупки в taken. */
  ordered?: true;
  /** что выбрано на взятых узлах Attribute */ attributes: ReadonlyMap<number, Attribute>;
}
export const EMPTY: Build = { start: null, taken: new Set(), attributes: new Map() };

/** Сколько Strength, Dexterity и Intelligence даёт дерево, без начальных значений класса */
export function sumAttributes(tree: TreeData, { taken, attributes }: Build) {
  const sum = [0, 0, 0];
  for (const i of taken) tree.nodes[i].a?.forEach((v, k) => { sum[k] += v; });
  for (const k of attributes.values()) sum[k] += 5;
  return sum;
}

/** Что будет, если взять узел или отдать взятый */
export interface Plan { kind: 'add' | 'drop' | 'blocked'; start: number; nodes: number[] }

export type Rules = ReturnType<typeof createRules>;

export function createRules(tree: TreeData) {
  const { nodes, ids } = tree;
  const { near, index: at } = getGraph(tree);
  const hubs = new Set(tree.hubs);
  const isStart = (i: number) => nodes[i].k === 'start';
  /** Места старта и классы, которые с них начинают: на одном бывает два */
  const starts = nodes.flatMap((n, i) => n.k === 'start' ? [{ index: i, names: (n.n ?? '').split(' / ') }] : []);

  /** Кратчайшая дорога от сборки до узла: меньше очков, при равенстве короче на вид. Через чужие старты идти нельзя. */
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

  /** Узлы сборки, до которых можно дойти от старта, минуя skip */
  function connected({ start, taken }: Build, skip = -1) {
    const seen = new Set<number>(), queue = start === null ? [] : [start];
    for (const i of queue) for (const j of near[i]) if (j !== skip && taken.has(j) && !seen.has(j)) { seen.add(j); queue.push(j); }
    return seen;
  }

  /** Главная характеристика класса */
  function mainOf(start: number | null): Attribute {
    const a = start === null ? undefined : nodes[start].a;
    return (a ? a.indexOf(Math.max(...a)) : 0) as Attribute;
  }

  function plan(build: Build, target: number): Plan | null {
    if (!build.taken.has(target)) return road(build, target);
    const left = connected(build, target);
    return { kind: 'drop', start: build.start!, nodes: [...build.taken].filter(i => !left.has(i)) };
  }

  /** Попутные узлы Attribute получают главную характеристику класса: спрашивать про каждый было бы долго */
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
    /** Сборка после нажатия на узел; та же самая, если нельзя */
    press: (build: Build, target: number) => apply(build, target),
    /** Взять узел Attribute с этой характеристикой или поменять её на взятом */
    choose(build: Build, target: number, choice: Attribute): Build {
      if (!build.taken.has(target)) return apply(build, target, choice);
      return build.attributes.get(target) === choice ? build : { ...build, attributes: new Map(build.attributes).set(target, choice) };
    },
    /** Для хранения берём номера GGG: порядок узлов в нашем файле может измениться */
    pack: ({ start, taken, attributes, ordered }: Build) => JSON.stringify({
      start: start === null ? null : ids[start], nodes: [...taken].map(i => ids[i]),
      ordered,
      attributes: Object.fromEntries([...attributes].map(([i, k]) => [ids[i], k])),
    }),
    unpack(text: string | null): Build {
      try {
        const saved = JSON.parse(text ?? 'null');
        const start = at.get(saved?.start);
        if (start === undefined || !isStart(start) || !Array.isArray(saved.nodes)) return EMPTY;
        const taken = new Set<number>(saved.nodes.flatMap((id: string) => at.get(id) ?? []).filter((i: number) => nodes[i].k !== 'mastery' && !isStart(i)));
        const whole = connected({ start, taken, attributes: new Map() });   // после обновления дерева часть могла оторваться
        const fits = new Set([...whole].slice(0, POINT_LIMIT));   // порядок обхода от старта, поэтому начало списка всегда связно
        const choiceOf = (i: number) => { const k = saved.attributes?.[ids[i]]; return k === 0 || k === 1 || k === 2 ? k : mainOf(start); };
        const attributes = new Map([...fits].filter(i => hubs.has(i)).map(i => [i, choiceOf(i)]));
        if (saved.ordered === true && fits.size === taken.size) {
          const seen = new Set([start]);
          for (const i of taken) {
            if (!near[i].some(j => seen.has(j))) break;
            seen.add(i);
          }
          if (seen.size === taken.size + 1) return { start, taken, attributes, ordered: true };
        }
        return { start, taken: fits, attributes };
      } catch { return EMPTY; }
    },
  };
}
