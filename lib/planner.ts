import { ATTRIBUTES, EMPTY, POINT_LIMIT, sumAttributes, type Attribute, type Build } from './build';
import type { Side, TreeData } from './tree-types';

/** What the player wants */
export interface Wish {
  start: number;
  /** a build to keep and continue; without it we start from scratch */ keep?: Build;
  /** how many points can be spent */ points: number;
  /** bonus titles from the filter */ bonuses: string[];
  /** ascendancy: the weight of every node and how close bonuses are, see lib/ascendancies.ts */ ascendancy?: { weights: Float64Array; themes: Record<string, number> };
  /** what matters more: 0 only survival, 1 only damage, equal in the middle */ balance?: number;
  /** indexes of nodes that must be taken: keystones and everything the player marked */ keystones: readonly number[];
  /** nodes that must not be taken; keep must not contain them */ banned?: ReadonlySet<number>;
  /** how many sockets the tree should have, including kept ones: no more, and no fewer if possible; without a number, as many as pay off */ sockets?: number;
  /** how much Strength, Dexterity and Intelligence the tree should give */ attributes: readonly number[];
}

const WANTED = 1000;              // a keystone the player picked: more important than anything else
const FIRST = 3;                  // the cost of not giving a requested bonus at all
const MUST = 3;                   // the cost of a missing attribute node: higher than any bonus
const SOCKET = 3;                 // the cost of a socket missing from the requested number
const FIT = 1.2;                 // strength of ascendancy weights next to one picked bonus: the tree resembles what players take, and requests hardly suffer
const CLOSE = .7;                 // a bonus so close to the ascendancy that its nodes are useful even without asking
const PLAYED = .6;               // a node with this weight (one player in five takes it) is useful to the ascendancy even if it is for a special weapon or playstyle
const STEP = 8;                   // length of a step to a node without weight; the more valuable the node, the shorter the step, but never below 1
const PULLS = [0, .5, 1.5, 4];    // how much valuable nodes shorten the road: 0 is simply fewer points
const ROUNDS = 900;
const TINY = 1e-6;                // sums are fractional, and zero can be inexact after subtraction
const REACH = 24;                 // never go further than this many points for one node
const CALM = 200;                 // after this many attempts without improvement, go back to the best tree
const SLICE = 12, PATIENCE = 6000; // ms: how long to compute without a pause, and in total
/** Nodes for another weapon or playstyle are useless unless the player picked them */
const NARROW = new Set(['Shapeshifting', 'Traps & Hazards', 'Grenades', 'Warcries', 'Triggered Skills', 'Endurance Charges', 'Frenzy Charges', 'Power Charges']);
const NARROW_GROUPS = new Set(['Weapons', 'Allies']);

/** How important each side is. When equal, both are at full strength; beyond that only the side the slider moved away from weakens */
export const importance = (balance: number): Record<Side, number> => ({ survival: Math.min(1, 2 - 2 * balance), damage: Math.min(1, 2 * balance) });

/** The same request always gives the same tree */
function dice(seed: number) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/**
 * Tree search: build greedily, then many times tear off a random part and grow it again, keeping what works.
 * An exact solution to this problem cannot be found in reasonable time, so the result is good but not necessarily the best.
 */
export function* search(tree: TreeData, wish: Wish): Generator<number, Build, boolean | undefined> {
  const { nodes, edges } = tree, N = nodes.length, { start } = wish;
  const near: number[][] = nodes.map(() => []);
  for (const [a, b] of edges) { near[a].push(b); near[b].push(a); }
  const random = dice(1);

  const asked = tree.bonuses.filter(b => wish.bonuses.includes(b.title));
  const isNarrow = (b: { title: string; group: string }) => NARROW_GROUPS.has(b.group) || NARROW.has(b.title);
  const close = Object.entries(wish.ascendancy?.themes ?? {}).flatMap(([title, near]) => near >= CLOSE ? [title] : []);
  const wantedTitles = new Set([...wish.bonuses, ...close]);
  const useful = new Set(tree.bonuses.filter(b => wantedTitles.has(b.title)).flatMap(b => isNarrow(b) ? b.nodes : []));
  const useless = new Set(tree.bonuses.flatMap(b => isNarrow(b) ? b.nodes.filter(i => !useful.has(i)) : []));
  // “Damage against Blinded Enemies” is useless unless the player asked for blinding
  for (const [i, titles] of tree.needs) if (!titles.some(t => wantedTitles.has(t))) useless.add(i);
  const force = importance(wish.balance ?? .5);
  wish.ascendancy?.weights.forEach((weight, i) => { if (weight >= PLAYED) useless.delete(i); });
  /** how much the slider weakened a node: it is about survival, damage or neither */
  const share = new Float64Array(N).fill(1);
  for (const i of tree.sides.survival) share[i] = force.survival;
  for (const i of tree.sides.damage) share[i] = force.damage;
  /** which of the picked bonuses a node gives and how much: one is a typical small node */
  const gives: [bonus: number, amount: number][][] = nodes.map(() => []);
  // Bonuses that the slider turned off completely do not take part
  const picked = asked.flatMap(b => {
    if (b.side && !force[b.side]) return [];
    const found = b.nodes.flatMap((i, n) => {
      if (useless.has(i) || nodes[i].k === 'keystone') return [];
      const amount = b.worth[n] * (b.side ? 1 : share[i]);
      return amount ? [[i, amount]] : [];
    });
    return found.length ? [{ force: b.side ? force[b.side] : 1, first: FIRST, found }] : [];
  });
  // Ascendancy weights work like one more bonus, except that nobody is obliged to give it
  const fit = [...wish.ascendancy?.weights ?? []].flatMap((weight, i): [number, number][] => weight * share[i] > 0 && !useless.has(i) && nodes[i].k !== 'keystone' ? [[i, weight * share[i]]] : []);
  if (fit.length) picked.push({ force: FIT, first: 0, found: fit });
  picked.forEach((b, k) => b.found.forEach(([i, amount]) => gives[i].push([k, amount])));

  const kept = wish.keep?.start === start ? wish.keep : EMPTY;
  const budget = Math.min(wish.points, POINT_LIMIT - kept.taken.size);
  const isHub = new Uint8Array(N);
  for (const i of tree.hubs) if (!kept.taken.has(i)) isHub[i] = 1;
  const wanted = new Set(wish.keystones.filter(i => !kept.taken.has(i)));
  // A keystone changes the rules of the game and usually has a downside, so only take those the player picked
  const closed = nodes.map((n, i) => n.k === 'start' || n.k === 'mastery' || (n.k === 'keystone' && !wanted.has(i)) || kept.taken.has(i) || !!wish.banned?.has(i));

  /* ---------- current tree ---------- */
  const has = new Uint8Array(N);
  const totals = picked.map(() => 0);
  const already = sumAttributes(tree, kept), fixed = [...already];
  const isSocket = nodes.map(n => n.k === 'jewel'), limit = wish.sockets ?? Infinity;
  let sockets = [...kept.taken].filter(i => isSocket[i]).length;
  const isFull = (i: number) => isSocket[i] && sockets >= limit && !wanted.has(i);
  let size = 0, spare = 0, missing = wanted.size;
  function put(i: number, sign: 1 | -1) {
    has[i] = sign === 1 ? 1 : 0;
    size += sign;
    spare += sign * isHub[i];
    if (wanted.has(i)) missing -= sign;
    if (isSocket[i]) sockets += sign;
    for (const [k, amount] of gives[i]) totals[k] += sign * amount;
    nodes[i].a?.forEach((v, k) => { fixed[k] += sign * v; });
  }
  for (const i of kept.taken) {   // the player's nodes count, but they do not cost points from the request
    has[i] = 1;
    for (const [k, amount] of gives[i]) totals[k] += amount;
  }
  const lack = () => Math.max(0, ATTRIBUTES.reduce((sum, _, k) => sum + Math.ceil(Math.max(0, wish.attributes[k] - fixed[k]) / 5), 0) - spare);
  // The root evens out bonuses: the first nodes of each are worth more than the tenth of the same one
  const score = () => totals.reduce((sum, t, k) => sum + picked[k].force * (t > TINY ? Math.sqrt(t) : -picked[k].first), 0) - WANTED * missing - MUST * lack() - (limit < Infinity ? SOCKET * Math.max(0, limit - sockets) : 0) - size * 1e-4;

  /* ---------- steps ---------- */
  const usable = nodes.flatMap((_, i) => closed[i] ? [] : [i]);
  const seenAt = new Int32Array(N), doneAt = new Int32Array(N), way = new Int32Array(N), cost = new Int32Array(N), from = new Int32Array(N);
  const gain = new Float64Array(N), help = new Float64Array(N), ownGain = new Float64Array(N), ownHelp = new Float64Array(N);
  let tick = 0;
  /**
   * Growing: each time take the road that gives the most per point.
   * Roads are searched on a weighted graph (Dijkstra): the more valuable a node, the shorter the step to it, so a road can
   * make a detour through useful nodes. pull: how strongly they attract it.
   */
  function grow(noise: number, must: number, pull: number) {
    while (size < budget) {
      const need = lack(), hurry = must === MUST ? 5 : 1;
      const sums = totals.map(t => Math.max(0, t)), roots = sums.map(Math.sqrt);
      const reach = Math.min(budget - size, missing || totals.some((t, k) => t <= TINY && picked[k].first) ? POINT_LIMIT : REACH);
      const worth = (i: number) => { let sum = wanted.has(i) ? WANTED : isSocket[i] && limit < Infinity ? SOCKET : 0; for (const [k, amount] of gives[i]) sum += picked[k].force * (Math.sqrt(sums[k] + amount) - roots[k] + (sums[k] > TINY ? 0 : picked[k].first * hurry)); return sum; };
      const helps = (i: number) => {
        if (!need) return 0;
        if (isHub[i]) return must;
        const a = nodes[i].a;
        return a ? must * a.reduce((sum, v, k) => sum + Math.min(v, Math.max(0, wish.attributes[k] - fixed[k])), 0) / 5 : 0;
      };
      tick++;
      const queues: number[][] = [];   // nodes by road length: it is a small integer, so no heap is needed
      const visit = (i: number, back: number, c: number) => {
        if (doneAt[i] === tick) return;
        if (seenAt[i] !== tick) { ownGain[i] = gives[i].length || wanted.has(i) ? worth(i) : 0; ownHelp[i] = need ? helps(i) : 0; }
        const g = (back < 0 ? 0 : gain[back]) + ownGain[i], h = (back < 0 ? 0 : help[back]) + ownHelp[i];
        const length = (back < 0 ? 0 : way[back]) + Math.max(1, Math.round(STEP / (1 + pull * (ownGain[i] + ownHelp[i]))));
        if (seenAt[i] === tick && (length > way[i] || (length === way[i] && gain[i] + help[i] >= g + h))) return;
        if (seenAt[i] !== tick || length < way[i]) (queues[length] ??= []).push(i);
        seenAt[i] = tick; way[i] = length; cost[i] = c;
        gain[i] = g; help[i] = h; from[i] = back;
      };
      const around = (i: number, back: number, c: number) => { for (const j of near[i]) if (!has[j] && !closed[j] && !isFull(j)) visit(j, back, c); };
      around(start, -1, 1);
      for (let i = 0; i < N; i++) if (has[i]) around(i, -1, 1);
      let best = -1, top = 1e-9;
      for (let length = 1; length < queues.length; length++) for (const i of queues[length] ?? []) {
        if (doneAt[i] === tick || way[i] !== length) continue;
        doneAt[i] = tick;
        const rate = (gain[i] + Math.min(help[i], must * need)) / cost[i] * (1 + noise * random());
        if (rate > top) { top = rate; best = i; }
        if (cost[i] < reach) around(i, i, cost[i] + 1);
      }
      if (best < 0) return;
      const path: number[] = [];
      for (let i = best; i >= 0; i = from[i]) path.unshift(i);
      for (const i of path) { if (isFull(i)) break; put(i, 1); }   // one road can have two sockets
    }
  }

  /** Remove everything that is no longer held by the start */
  function dropLoose() {
    tick++;
    const queue = [start];
    for (const i of queue) for (const j of near[i]) if (has[j] && seenAt[j] !== tick) { seenAt[j] = tick; queue.push(j); }
    if (queue.length - 1 === size + kept.taken.size) return;
    for (let i = 0; i < N; i++) if (has[i] && seenAt[i] !== tick) put(i, -1);
  }
  /** Useless dead ends: they give nothing and lead nowhere */
  function trim() {
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < N; i++) if (has[i] && !closed[i] && !gives[i].length && !wanted.has(i)) {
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

  grow(0, MUST, 0);
  trim();
  let now = mine(), nowScore = score(), best = now, bestScore = nowScore, calm = 0;
  for (let round = 0; round < ROUNDS && now.length && (picked.length || wanted.size > 1); round++) {
    if (yield round / ROUNDS) break;   // the answer was true: time is up
    const heat = .25 * (1 - round / ROUNDS) ** 2 + .002;
    for (let cuts = 1 + Math.floor(random() * 3); cuts > 0; cuts--) {
      const list = mine();
      if (!list.length) break;
      put(list[Math.floor(random() * list.length)], -1);
      dropLoose();
    }
    grow(random() * 2, random() < .5 ? MUST : .5, PULLS[Math.floor(random() * PULLS.length)]);
    trim();
    grow(0, MUST, 0);               // points that were freed
    const next = score();
    if (next >= nowScore || random() < Math.exp((next - nowScore) / heat)) { now = mine(); nowScore = next; } else restore(now);
    if (nowScore > bestScore + 1e-9) { best = now; bestScore = nowScore; calm = 0; }
    else if (++calm > CALM) { calm = 0; restore(best); now = best; nowScore = bestScore; }
  }
  restore(best);

  /* ---------- what to choose on attribute nodes ---------- */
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

/** The same, but the page does not freeze while the search runs */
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
