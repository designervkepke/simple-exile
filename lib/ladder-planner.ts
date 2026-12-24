import { EMPTY, POINT_LIMIT, sumAttributes, type Attribute, type Build } from './build';
import { getGraph, type GraphSample } from './graph';
import { orderOf } from './order';
import type { Wish } from './planner';
import type { BonusData, TreeData } from './tree-types';

// Четыре наблюдения с частотой по всей выборке. Пара 1/1 слабее, чем 25/25.
const PRIOR = 4;

/** Частота B среди взявших A, сглаженная к общей частоте B. Это не порядок покупки. */
export function conditional(s: GraphSample, a: number, b: number) {
  return (s.joint(a, b) + PRIOR * s.counts[b] / s.size) / (s.counts[a] + PRIOR);
}

export function linkCost(s: GraphSample, a: number, b: number) {
  const confidence = s.size / (s.size + PRIOR);
  // За переход через не встречавшийся узел платим больше, но путь остаётся открытым.
  if (!s.counts[b]) return 1 + 3 * confidence;
  const unseen = s.counts[a] && !s.joint(a, b) ? confidence : 0;
  return 1 + (1 - conditional(s, a, b)) * confidence + unseen;
}

interface Route {
  node: number;
  back?: Route;
  cost: number;
  gain: number;
  jewels: number;
}

/**
 * Из любой уже взятой вершины ищем продолжение. Обход по числу реальных очков
 * не теряет короткую дорогую дорогу, даже если позже найдётся более дешёвый обход.
 * При ограничении гнёзд сохраняем альтернативы, которые тратят их меньше.
 */
function findRoute(
  roots: ReadonlySet<number>, limit: number, sockets: number, edges: { to: number; cost: number }[][],
  jewel: boolean[], reward: Float64Array, priority: Int8Array,
) {
  const best: (Route | undefined)[] = new Array(edges.length);
  const alternatives = Number.isFinite(sockets) ? new Map<number, Route[]>() : null;
  let frontier: Route[] = Array.from(roots, node => ({ node, cost: 0, gain: 0, jewels: 0 }));
  let goal: Route | undefined, tier = -1, rate = -1;
  for (let depth = 1; depth <= limit && frontier.length; depth++) {
    const next: Route[] = [];
    for (const back of frontier) {
      for (const { to, cost } of edges[back.node]) {
        if (roots.has(to)) continue;
        const jewels = back.jewels + Number(jewel[to]);
        if (jewels > sockets) continue;
        const total = back.cost + cost, gain = back.gain + reward[to];
        const dominated = (r: Route) => r.jewels <= jewels && (r.cost < total || (r.cost === total && r.gain >= gain));
        const old = best[to];
        if (old && (alternatives ? alternatives.get(to)!.some(dominated)
          : old.cost < total || (old.cost === total && old.gain >= gain))) continue;
        const path = { node: to, back, cost: total, gain, jewels };
        best[to] = path;
        if (alternatives) {
          const other = alternatives.get(to) ?? [];
          other.push(path);
          alternatives.set(to, other);
        }
        next.push(path);
        if (priority[to] < 0 || priority[to] < tier) continue;
        // Выбранные вручную цели достигаем дёшево. Для остальных сравниваем
        // пользу всей ветки на единицу стоимости с учётом связей и проходных узлов.
        const value = priority[to] >= 2 ? 1 / total : gain / total;
        if (priority[to] > tier || value > rate) {
          goal = path;
          tier = priority[to];
          rate = value;
        }
      }
    }
    frontier = next;
  }
  const route: number[] = [];
  for (let p = goal; p?.back; p = p.back) route.push(p.node);
  return route.reverse();
}

/** При выборе умения или выборки баллы из bonuses.py не используются. */
export function* ladderSearch(
  tree: TreeData, wish: Wish, sample: GraphSample | undefined,
  features: BonusData[], share: Float64Array, incompatible: Set<number>,
): Generator<number, Build, boolean | undefined> {
  const { nodes } = tree, { start, skill } = wish;
  if (sample && sample.start !== start) throw new Error('Ladder sample belongs to a different class start');
  const counts = sample?.counts ?? new Uint8Array(nodes.length);
  const kept = wish.keep?.start === start ? wish.keep : EMPTY;
  const taken = new Set(orderOf(tree, kept));
  const roots = new Set([start, ...taken]);
  const budget = Math.min(POINT_LIMIT, taken.size + Math.max(0, Math.floor(wish.points)));
  const wanted = new Set(wish.keystones);
  const hub = new Set(tree.hubs);
  const jewel = nodes.map(n => n.k === 'jewel');
  const anchors = nodes.map(n => n.k === 'notable' || n.k === 'keystone');
  const allowed = nodes.map((n, i) => n.k !== 'mastery' && n.k !== 'start' && (n.k !== 'keystone' || wanted.has(i)));
  // В выборке всего восхождения может не быть этого камня. Эффект умения
  // остаётся доступен, а наблюдаемые переходы дают преимущество среди путей.
  const edges = getGraph(tree).near.map((list, i) => list.filter(j => allowed[j]).map(to => ({
    to, cost: sample ? 1 + (linkCost(sample, i, to) - 1) * (skill ? .5 : 1) : 1,
  })));
  const matches: number[][] = nodes.map(() => []);
  features.forEach((f, k) => f.nodes.forEach(i => {
    if (skill && (f.group === 'Weapons' || f.group === 'Damage' || f.title === 'Cast Speed' || f.title === 'Attack Speed') && !skill.strength[i]) return;
    if (!incompatible.has(i) || skill?.strength[i]) matches[i].push(k);
  }));
  const defense = new Set(tree.sides.survival.filter(i => !incompatible.has(i)));
  const relevant = nodes.flatMap((_, i) => allowed[i] && (counts[i] || wanted.has(i) || jewel[i] || hub.has(i) || nodes[i].a ||
    skill && (skill.strength[i] || defense.has(i) || matches[i].length)) ? [i] : []);
  const reward = new Float64Array(nodes.length);
  const priority = new Int8Array(nodes.length).fill(-1);
  const covered = new Set<number>();
  const context = new Float64Array(nodes.length);
  const fixed = sumAttributes(tree, kept);
  let spare = 0, sockets = wish.sockets ?? Infinity, anchorCount = 0;
  const balance = wish.balance ?? .5;
  let boosted = 0, protectedNodes = 0;

  // Пары заметных умений есть даже между разными ветками. Учитываем их
  // при продолжении ручной сборки и после каждого нового выбора.
  function include(i: number) {
    for (const k of matches[i]) covered.add(k);
    if (jewel[i]) sockets = Math.max(0, sockets - 1);
    if (skill?.strength[i]) boosted++;
    else if (defense.has(i)) protectedNodes++;
    if (sample && anchors[i] && counts[i]) {
      anchorCount++;
      for (const j of relevant) if (anchors[j]) context[j] += conditional(sample, i, j);
    }
  }
  for (const i of taken) include(i);

  while (taken.size < budget) {
    const missing = wish.attributes.map((v, k) => Math.max(0, v - fixed[k]));
    const need = missing.reduce((sum, v) => sum + Math.ceil(v / 5), 0) > spare;
    for (const i of relevant) {
      if (taken.has(i)) continue;
      const stats = need && (hub.has(i) || nodes[i].a?.some((v, k) => v > 0 && missing[k] > 0));
      const requested = stats || (jewel[i] && sockets > 0 && Number.isFinite(sockets));
      const frequency = sample ? counts[i] / sample.size : 0;
      const affinity = anchorCount && anchors[i] ? context[i] / anchorCount : frequency;
      const evidence = (frequency + affinity) / 2;
      const preference = matches[i].length ? 1 + matches[i].length : 1;
      if (skill) {
        // Отдельно насыщаем подходящие камню и защитные ветки. Популярность
        // чужой атакующей механики не делает её целью, но через неё можно пройти.
        const power = skill.strength[i];
        const offense = power && balance > 0;
        const guard = defense.has(i) && balance < 1;
        // На середине шкалы обычный прямой бонус (2) и защита равны.
        const value = offense ? power * Math.min(1, 2 * balance) / Math.sqrt(1 + boosted / 8)
          : guard ? 2 * Math.min(1, 2 - 2 * balance) / Math.sqrt(1 + protectedNodes / 8)
          : matches[i].length ? share[i] : 0;
        reward[i] = value * preference * (1 + evidence);
        priority[i] = wanted.has(i) ? 3 : requested ? 2 : !reward[i] ? -1
          : (!boosted && offense) || matches[i].some(k => !covered.has(k)) ? 1 : 0;
      } else {
        const eligible = counts[i] && share[i] && (!features.length || !incompatible.has(i)) &&
          (!hub.has(i) || matches[i].length);
        priority[i] = wanted.has(i) ? 3 : requested ? 2 : !eligible ? -1
          : matches[i].some(k => !covered.has(k)) ? 1 : 0;
        reward[i] = eligible ? evidence * preference * share[i] : 0;
      }
    }
    const route = findRoute(roots, budget - taken.size, sockets, edges, jewel, reward, priority);
    if (!route.length) break;
    for (const i of route) {
      roots.add(i);
      taken.add(i);
      include(i);
      if (hub.has(i)) spare++;
      nodes[i].a?.forEach((v, k) => { fixed[k] += v; });
    }
    if (taken.size < budget && (yield (taken.size - kept.taken.size) / (budget - kept.taken.size))) break;
  }

  const attributes = new Map(kept.attributes);
  const initial = nodes[start].a ?? [0, 0, 0];
  const main = initial.indexOf(Math.max(...initial));
  for (const i of taken) if (hub.has(i) && !kept.taken.has(i)) {
    const gap = wish.attributes.map((v, k) => v - fixed[k]);
    const largest = Math.max(...gap);
    const choice = (largest > 0 ? gap.indexOf(largest) : main) as Attribute;
    attributes.set(i, choice);
    fixed[choice] += 5;
  }
  return { start, taken, attributes, ordered: true };
}
