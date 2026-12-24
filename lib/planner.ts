import { ATTRIBUTES, EMPTY, POINT_LIMIT, sumAttributes, type Attribute, type Build } from './build';
import { getGraph, type GraphSample } from './graph';
import type { Side, TreeData } from './tree-types';

/** Чего хочет игрок */
export interface Wish {
  start: number;
  /** Статистика одной лиги и одного восхождения, если игрок включил её */
  sample?: GraphSample;
  /** сборка, которую надо сохранить и продолжить; без неё начинаем с нуля */ keep?: Build;
  /** сколько очков можно потратить */ points: number;
  /** названия бонусов из фильтра */ bonuses: string[];
  /** что важнее: 0 только выживаемость, 1 только урон, посередине поровну */ balance?: number;
  /** индексы Keystone, которые обязательно взять */ keystones: readonly number[];
  /** сколько гнёзд должно быть в дереве вместе с сохранёнными: не больше и по возможности не меньше; без числа сколько выгодно */ sockets?: number;
  /** сколько Strength, Dexterity и Intelligence должно дать дерево */ attributes: readonly number[];
}

const WANTED = 1000;              // Keystone, который игрок выбрал сам: важнее всего остального
const FIRST = 3;                  // столько стоит вообще не дать бонус, который просили
const MUST = 3;                   // цена недостающего узла характеристик: дороже любого бонуса
const SOCKET = 3;                 // цена гнезда, которого не хватает до заказанного числа
const ROUNDS = 900;
const TINY = 1e-6;                // суммы дробные, и после вычитания ноль бывает неточным
const REACH = 24;                 // дальше стольких очков за одним узлом не ходим
const CALM = 200;                 // после стольких попыток без улучшения возвращаемся к лучшему дереву
const SLICE = 12, PATIENCE = 6000; // мс: сколько считать без паузы и сколько всего
/** Узлы для другого оружия или стиля игры бесполезны, если игрок их не выбрал */
const NARROW = new Set(['Shapeshifting', 'Traps & Hazards', 'Grenades', 'Warcries', 'Triggered Skills', 'Endurance Charges', 'Frenzy Charges', 'Power Charges']);
const NARROW_GROUPS = new Set(['Weapons', 'Allies']);

/** Насколько важна каждая сторона. Поровну: обе в полную силу, дальше слабеет только та, от которой отодвинули ползунок */
export const importance = (balance: number): Record<Side, number> => ({ survival: Math.min(1, 2 - 2 * balance), damage: Math.min(1, 2 * balance) });

/** Одинаковый запрос всегда даёт одинаковое дерево */
function dice(seed: number) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/**
 * Подбор дерева: собираем жадно, а потом много раз отрываем случайную часть и достраиваем заново, оставляя удачное.
 * Точное решение такой задачи за разумное время не найти, поэтому результат хороший, но не обязательно лучший.
 */
export function* search(tree: TreeData, wish: Wish): Generator<number, Build, boolean | undefined> {
  const { nodes } = tree, N = nodes.length, { start, sample } = wish;
  const { near } = getGraph(tree);
  const random = dice(1);

  const asked = tree.bonuses.filter(b => wish.bonuses.includes(b.title));
  const isNarrow = (b: { title: string; group: string }) => NARROW_GROUPS.has(b.group) || NARROW.has(b.title);
  const useful = new Set(asked.flatMap(b => isNarrow(b) ? b.nodes : []));
  const useless = new Set(tree.bonuses.flatMap(b => isNarrow(b) ? b.nodes.filter(i => !useful.has(i)) : []));
  // «Damage against Blinded Enemies» бесполезен, если игрок не просил ослепление
  for (const [i, titles] of tree.needs) if (!titles.some(t => wish.bonuses.includes(t))) useless.add(i);
  const force = importance(wish.balance ?? .5);
  /** во сколько раз ползунок ослабил узел: он про выживаемость, про урон или ни про что */
  const share = new Float64Array(N).fill(1);
  for (const i of tree.sides.survival) share[i] = force.survival;
  for (const i of tree.sides.damage) share[i] = force.damage;
  /** какой из выбранных бонусов даёт узел и сколько: единица это типичный обычный узел */
  const gives: [bonus: number, amount: number][][] = nodes.map(() => []);
  // Бонусы, которые ползунок выключил совсем, в подборе не участвуют
  const picked = asked.flatMap(b => {
    if (b.side && !force[b.side]) return [];
    const found = b.nodes.flatMap((i, n) => {
      if (useless.has(i) || nodes[i].k === 'keystone') return [];
      const amount = b.worth[n] * (b.side ? 1 : share[i]);
      return amount ? [[i, amount]] : [];
    });
    return found.length ? [{ force: b.side ? force[b.side] : 1, found }] : [];
  });
  picked.forEach((b, k) => b.found.forEach(([i, amount]) => gives[i].push([k, amount])));

  const kept = wish.keep?.start === start ? wish.keep : EMPTY;
  const budget = Math.min(wish.points, POINT_LIMIT - kept.taken.size);
  const isHub = new Uint8Array(N);
  for (const i of tree.hubs) if (!kept.taken.has(i)) isHub[i] = 1;
  const wanted = new Set(wish.keystones.filter(i => !kept.taken.has(i)));
  // Keystone меняет правила игры и обычно с минусом, поэтому берём только те, что игрок выбрал сам
  const closed = nodes.map((n, i) => n.k === 'start' || n.k === 'mastery' || (n.k === 'keystone' && !wanted.has(i)) || kept.taken.has(i));

  // Без запроса на бонусы ищем частые узлы. При явных пожеланиях статистика
  // лишь уточняет выбор полезных узлов. Проходной Attribute сам по себе не цель.
  const popularity = new Float64Array(N);
  if (sample) for (let i = 0; i < N; i++) {
    if (closed[i] || isHub[i] || (picked.length && !gives[i].length)) continue;
    const frequency = sample.counts[i] / sample.size;
    popularity[i] = frequency * frequency * share[i] * (picked.length ? .12 : 1);
  }

  /* ---------- текущее дерево ---------- */
  const has = new Uint8Array(N);
  const totals = picked.map(() => 0);
  const already = sumAttributes(tree, kept), fixed = [...already];
  const isSocket = nodes.map(n => n.k === 'jewel'), limit = wish.sockets ?? Infinity;
  let sockets = [...kept.taken].filter(i => isSocket[i]).length;
  const isFull = (i: number) => isSocket[i] && sockets >= limit;
  let size = 0, spare = 0, missing = wanted.size, affinity = 0;
  function put(i: number, sign: 1 | -1) {
    has[i] = sign === 1 ? 1 : 0;
    size += sign;
    affinity += sign * popularity[i];
    spare += sign * isHub[i];
    if (wanted.has(i)) missing -= sign;
    if (isSocket[i]) sockets += sign;
    for (const [k, amount] of gives[i]) totals[k] += sign * amount;
    nodes[i].a?.forEach((v, k) => { fixed[k] += sign * v; });
  }
  for (const i of kept.taken) {   // узлы игрока учитываем, но очков из запроса они не стоят
    has[i] = 1;
    for (const [k, amount] of gives[i]) totals[k] += amount;
  }
  const lack = () => Math.max(0, ATTRIBUTES.reduce((sum, _, k) => sum + Math.ceil(Math.max(0, wish.attributes[k] - fixed[k]) / 5), 0) - spare);
  // Корень уравнивает бонусы: первые узлы каждого ценнее, чем десятые одного и того же
  const score = () => totals.reduce((sum, t, k) => sum + picked[k].force * (t > TINY ? Math.sqrt(t) : -FIRST), 0) + affinity - WANTED * missing - MUST * lack() - (limit < Infinity ? SOCKET * Math.max(0, limit - sockets) : 0) - size * 1e-4;

  /* ---------- шаги ---------- */
  const usable = nodes.flatMap((_, i) => closed[i] ? [] : [i]);
  const seenAt = new Int32Array(N), cost = new Int32Array(N), from = new Int32Array(N);
  const gain = new Float64Array(N), help = new Float64Array(N), ownGain = new Float64Array(N), ownHelp = new Float64Array(N);
  let tick = 0;
  /** Достраиваем: каждый раз берём дорогу, которая больше всего даёт на одно очко */
  function grow(noise: number, must: number) {
    while (size < budget) {
      const need = lack(), first = must === MUST ? FIRST * 5 : FIRST;
      const sums = totals.map(t => Math.max(0, t)), roots = sums.map(Math.sqrt);
      const reach = Math.min(budget - size, missing || totals.some(t => t <= TINY) ? POINT_LIMIT : REACH);
      const worth = (i: number) => { let sum = wanted.has(i) ? WANTED : isSocket[i] && limit < Infinity ? SOCKET : 0; for (const [k, amount] of gives[i]) sum += picked[k].force * (Math.sqrt(sums[k] + amount) - roots[k] + (sums[k] > TINY ? 0 : first)); return sum; };
      const helps = (i: number) => {
        if (!need) return 0;
        if (isHub[i]) return must;
        const a = nodes[i].a;
        return a ? must * a.reduce((sum, v, k) => sum + Math.min(v, Math.max(0, wish.attributes[k] - fixed[k])), 0) / 5 : 0;
      };
      tick++;
      const queue: number[] = [];
      const visit = (i: number, back: number, c: number) => {
        if (seenAt[i] === tick && cost[i] !== c) return;
        if (seenAt[i] !== tick) { ownGain[i] = popularity[i] + (gives[i].length || wanted.has(i) ? worth(i) : 0); ownHelp[i] = need ? helps(i) : 0; }
        const g = (back < 0 ? 0 : gain[back]) + ownGain[i], h = (back < 0 ? 0 : help[back]) + ownHelp[i];
        if (seenAt[i] !== tick) { seenAt[i] = tick; cost[i] = c; queue.push(i); }
        else if (gain[i] + help[i] >= g + h) return;
        gain[i] = g; help[i] = h; from[i] = back;
      };
      const around = (i: number, back: number, c: number) => { for (const j of near[i]) if (!has[j] && !closed[j] && !isFull(j)) visit(j, back, c); };
      around(start, -1, 1);
      for (let i = 0; i < N; i++) if (has[i]) around(i, -1, 1);
      let best = -1, top = 1e-9;
      for (let q = 0; q < queue.length; q++) {
        const i = queue[q];
        const rate = (gain[i] + Math.min(help[i], must * need)) / cost[i] * (1 + noise * random());
        if (rate > top) { top = rate; best = i; }
        if (cost[i] < reach) around(i, i, cost[i] + 1);
      }
      if (best < 0) return;
      const path: number[] = [];
      for (let i = best; i >= 0; i = from[i]) path.unshift(i);
      for (const i of path) { if (isFull(i)) break; put(i, 1); }   // на одной дороге бывает два гнезда
    }
  }

  /** Убираем всё, что больше не держится за старт */
  function dropLoose() {
    tick++;
    const queue = [start];
    for (const i of queue) for (const j of near[i]) if (has[j] && seenAt[j] !== tick) { seenAt[j] = tick; queue.push(j); }
    if (queue.length - 1 === size + kept.taken.size) return;
    for (let i = 0; i < N; i++) if (has[i] && seenAt[i] !== tick) put(i, -1);
  }
  /** Лишние тупики: ничего не дают и никуда не ведут */
  function trim() {
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < N; i++) if (has[i] && !closed[i] && !gives[i].length && !wanted.has(i) && !popularity[i]) {
        let ways = 0;
        for (const j of near[i]) if (has[j] || j === start) ways++;
        if (ways > 1) continue;
        const before = lack();
        put(i, -1);
        if (lack() > before) put(i, 1); else again = true;
      }
    }
  }
  const mine = () => { return usable.filter(i => has[i]); };
  function restore(list: number[]) {
    const goal = new Set(list);
    for (const i of mine()) if (!goal.has(i)) put(i, -1);
    for (const i of list) if (!has[i]) put(i, 1);
  }

  grow(0, MUST);
  trim();
  let now = mine(), nowScore = score(), best = now, bestScore = nowScore, calm = 0;
  for (let round = 0; round < ROUNDS && now.length && (sample || picked.length || wanted.size > 1); round++) {
    if (yield round / ROUNDS) break;   // ответили true: время вышло
    const heat = .25 * (1 - round / ROUNDS) ** 2 + .002;
    for (let cuts = 1 + Math.floor(random() * 3); cuts > 0; cuts--) {
      const list = mine();
      if (!list.length) break;
      put(list[Math.floor(random() * list.length)], -1);
      dropLoose();
    }
    grow(random() * 2, random() < .5 ? MUST : .5);
    trim();
    grow(0, MUST);                 // очки, которые освободились
    const next = score();
    if (next >= nowScore || random() < Math.exp((next - nowScore) / heat)) { now = mine(); nowScore = next; } else restore(now);
    if (nowScore > bestScore + 1e-9) { best = now; bestScore = nowScore; calm = 0; }
    else if (++calm > CALM) { calm = 0; restore(best); now = best; nowScore = bestScore; }
  }
  restore(best);

  /* ---------- что выбрать на узлах характеристик ---------- */
  const attributes = new Map(kept.attributes), have = [...fixed];
  const main = have.map((_, k) => k).reduce((a, b) => (nodes[start].a?.[b] ?? 0) > (nodes[start].a?.[a] ?? 0) ? b : a, 0);
  for (const i of best) if (isHub[i]) {
    const missing = have.map((v, k) => wish.attributes[k] - v), most = missing.indexOf(Math.max(...missing));
    const choice = (missing[most] > 0 ? most : main) as Attribute;
    attributes.set(i, choice);
    have[choice] += 5;
  }
  return { start, taken: new Set([...kept.taken, ...best]), attributes };
}

/** То же самое, но страница не замирает, пока идёт подбор */
export async function makeBuild(tree: TreeData, wish: Wish, signal: AbortSignal, onProgress: (share: number) => void): Promise<Build | null> {
  const run = search(tree, wish), deadline = performance.now() + PATIENCE;
  for (;;) {
    const pause = performance.now() + SLICE;
    let step = run.next(performance.now() > deadline);
    while (!step.done && performance.now() < pause) step = run.next();
    if (step.done) return step.value;
    onProgress(step.value);
    await new Promise(done => setTimeout(done));
    if (signal.aborted) return null;
  }
}
