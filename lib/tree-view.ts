import { ATTRIBUTES, EMPTY, POINT_LIMIT, type Build, type Plan, type Rules } from './build';
import type { GraphSample } from './graph';
import { modifierText } from './tree-search';
import type { ClusterData, Edge, Rect, SolidKind, SolidNode, TreeData, TreeNode } from './tree-types';

/** Что показать в подсказке и где */
export interface Hover { title: string; lines: string[]; total?: { caption: string; lines: string[] }; action?: string; usage?: string; skill?: string; x: number; y: number }

type Point = { x: number; y: number };

interface Cluster extends Omit<ClusterData, 'nodes' | 'main' | 'symbols'> {
  k: 'cluster';
  main: SolidNode;
  members: TreeNode[];
  /** связи с остальным деревом */ outer: Edge[];
  open: boolean;
  /** подпись, длинная разбита на две строки */ label: string[];
  /** подпись над узлом, если снизу занято */ labelAbove: boolean;
  /** контур вокруг узлов ветки: основа подложки */ hull: Point[];
  /** узлы, подходящие под поиск и фильтр; null, если ничего не ищем */ hits: Set<TreeNode> | null;
  /** узлы, взятые в сборку */ taken: Set<TreeNode>;
  /** фильтр не оставил в ветке ни одного узла */ hidden: boolean;
}
type Target = SolidNode | Cluster;

const SPRITE = 2;                 // 1 пиксель графики GGG = 2 единицы дерева
const RING = 3742;                // диаметр центрального круга: медальоны совпадают со стартами классов
const RING_PX = 1400;
const MAX_ZOOM = 1;
const MIN_ZOOM = .5;              // доля от масштаба, при котором дерево видно целиком: чтобы оно помещалось и между панелями
const CLUSTER_R = 130;            // внешнее кольцо свёрнутой ветки
const LABEL = 64, LABEL_MIN = 13; // высота подписи: в единицах дерева и не мельче стольких пикселей
const AREA_PAD = 105;              // поля подложки вокруг узлов развёрнутой ветки
const READABLE = .3;              // масштаб, который ставим, раскрывая ветку издалека
const DIM = .4;                   // яркость того, что не подошло под поиск
const RADIUS: Record<SolidKind, number> = { small: 51, notable: 76, keystone: 109, jewel: 76 };
const DOT: Record<SolidKind, number> = { small: 34, notable: 62, keystone: 105, jewel: 58 };
const SHEETS = { skills: 'skills', frame: 'frame', mastery: 'mastery-effect-disabled', ring: 'group-background' } as const;
type Sheet = keyof typeof SHEETS;

const PAGE = '#07090c';            // фон страницы: к нему приглушаем узлы вне сборки и поиска

/** Цвет, приглушённый до фона: light от 0 до 1. Не прозрачность, поэтому линии под узлом не просвечивают */
function shade(color: string, light: number) {
  if (light >= 1) return color;
  const part = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `rgb(${[1, 3, 5].map(i => Math.round(part(PAGE, i) + (part(color, i) - part(PAGE, i)) * light)).join(' ')})`;
}

const isSolid = (n: TreeNode): n is SolidNode => n.k in RADIUS;

/** «Evasion & Energy Shield» переносим после «&», чтобы подпись не залезала на соседей */
const twoLines = (title: string) => title.length > 14 ? title.split(/(?<=&) /) : [title];

/** Выпуклый контур вокруг точек */
function hullOf(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return sorted.length < 3 ? sorted : [...half(sorted), ...half(sorted.reverse())];
}

/** Расстояние от точки до контура, внутри него 0 */
function distanceTo(hull: Point[], x: number, y: number) {
  let inside = hull.length > 2, best = Infinity;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length], dx = b.x - a.x, dy = b.y - a.y;
    if (dx * (y - a.y) - dy * (x - a.x) < 0) inside = false;
    const k = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a.x + dx * k - x, a.y + dy * k - y));
  });
  return inside ? 0 : best;
}

/** Короткая дуга между узлами вокруг центра (cx, cy) */
function arcOf(a: TreeNode, b: TreeNode, cx: number, cy: number) {
  const from = Math.atan2(a.y - cy, a.x - cx), to = Math.atan2(b.y - cy, b.x - cx);
  const turn = ((to - from) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  return { cx, cy, radius: Math.hypot(a.x - cx, a.y - cy), from, turn };
}

/** Рисует дерево на canvas и вешает управление. */
export function createTreeView(canvas: HTMLCanvasElement, tree: TreeData, rules: Rules, startSimple: boolean, onHover: (hover: Hover | null) => void, onPress: (node: number) => void, onAttribute: (node: number, x: number, y: number) => void, onKeystone: (node: number) => void) {
  const { edges, frames, ring } = tree;
  const nodes = tree.nodes.map(n => ({ ...n }));   // свои копии: setNodes меняет их на месте
  const ctx = canvas.getContext('2d')!;
  const solid = nodes.filter(isSolid);
  const masteries = nodes.filter(n => n.k === 'mastery');
  const starts = nodes.filter(n => n.k === 'start');
  const indexOf = new Map(nodes.map((n, i) => [n, i]));
  const links = new Map<TreeNode, Edge[]>();
  for (const e of edges) for (const i of [e[0], e[1]]) {
    const list = links.get(nodes[i]);
    if (list) list.push(e); else links.set(nodes[i], [e]);
  }

  const owner = new Map<TreeNode, Cluster>();
  const clusters = tree.clusters.map(({ nodes: ids, main, symbols, ...rest }): Cluster => {
    const inside = new Set(ids);
    const cluster: Cluster = {
      ...rest, k: 'cluster', main: nodes[main] as SolidNode, open: !startSimple, label: twoLines(rest.title), labelAbove: false, hull: hullOf(ids.map(i => nodes[i])), hits: null, taken: new Set(), hidden: false,
      members: ids.map(i => nodes[i]),
      outer: edges.filter(e => inside.has(e[0]) !== inside.has(e[1])),
    };
    for (const n of [...cluster.members, ...symbols.map(i => nodes[i])]) owner.set(n, cluster);
    return cluster;
  });

  /* ---------- подписи веток ---------- */
  type Box = [left: number, top: number, right: number, bottom: number];
  const labelFont = (size: number) => `600 ${size}px "Palatino Linotype", Palatino, Georgia, serif`;
  const labelBox = (c: Cluster, size: number): Box => {
    ctx.font = labelFont(size);
    const half = Math.max(...c.label.map(line => ctx.measureText(line).width)) / 2 + size * .15, height = size * c.label.length;
    const top = c.labelAbove ? c.y - CLUSTER_R - 24 - height : c.y + CLUSTER_R + 24;
    return [c.x - half, top, c.x + half, top + height];
  };
  const overlap = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const ringBox = (c: Cluster): Box => [c.x - CLUSTER_R, c.y - CLUSTER_R, c.x + CLUSTER_R, c.y + CLUSTER_R];
  const isFree = (c: Cluster, box: Box, taken: Box[], others: Cluster[]) =>
    !taken.some(b => overlap(box, b)) && !others.some(o => o !== c && overlap(box, ringBox(o)));

  // Сторону выбираем один раз, чтобы подписи не прыгали при масштабировании
  const placed: Box[] = [];
  for (const c of clusters) {
    if (!isFree(c, labelBox(c, LABEL * 1.2), placed, clusters)) {
      c.labelAbove = true;
      if (!isFree(c, labelBox(c, LABEL * 1.2), placed, clusters)) c.labelAbove = false;
    }
    placed.push(labelBox(c, LABEL * 1.2));
  }

  /** Издалека подписи крупнее узлов: те, что не помещаются, прячем. Под курсором видна всегда. */
  function drawLabels(shown: Cluster[], alpha: number) {
    const size = Math.max(LABEL, LABEL_MIN / view.s), taken: Box[] = [];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.lineJoin = 'round'; ctx.lineWidth = size * .3; ctx.strokeStyle = '#07090c';
    const rank = (c: Cluster) => c === hover ? 2 : lightOf(c);   // найденным место в первую очередь
    for (const c of [...shown].sort((a, b) => rank(b) - rank(a))) {
      const box = labelBox(c, size);
      if (c !== hover && !isFree(c, box, taken, shown)) continue;
      taken.push(box);
      ctx.fillStyle = shade(c === hover ? '#f0d391' : '#ecdcb4', lightOf(c));
      c.label.forEach((line, i) => ctx.strokeText(line, c.x, box[1] + i * size));
      c.label.forEach((line, i) => ctx.fillText(line, c.x, box[1] + i * size));
    }
    ctx.restore();
  }

  /* ---------- поиск и фильтр ---------- */
  let kept: Set<TreeNode> | null = null;    // фильтр: остальных узлов на дереве нет
  let build: Build = EMPTY;
  let plan: Plan | null = null;             // что случится по клику на узел под курсором
  let path = new Set<TreeNode>();           // узлы этого плана: пока курсор на месте, видны все
  let found: Set<TreeNode> | null = null;   // поиск: остальные узлы приглушены
  /** Что выбрано на взятом узле Attribute */
  const attributeOf = (n: TreeNode) => build.attributes.get(indexOf.get(n)!);
  /** Узел Attribute после выбора выглядит как Strength, Dexterity или Intelligence */
  const lookOf = (n: TreeNode) => { const k = attributeOf(n); return k === undefined ? n : tree.attributes[k]; };
  const isTaken = (n: TreeNode) => build.taken.has(indexOf.get(n)!);
  const hubs = new Set(tree.hubs.map(i => nodes[i])), home = new Set(tree.home.map(i => nodes[i]));
  // Своя сборка, узлы характеристик и стартовые сети видны при любом фильтре: иначе не проложить маршрут
  const isHidden = (n: TreeNode) => !!kept && !kept.has(n) && (!!wanted || (!hubs.has(n) && !home.has(n))) && !isTaken(n);
  /** Узел стартовой сети, не подошедший под фильтр: кружок в цвет линий, пока на него не наведут */
  const isMuted = (n: TreeNode) => !!kept && !wanted && home.has(n) && !kept.has(n) && !isTaken(n) && n !== hover && !path.has(n);
  /** выбор Keystone для подбора: на дереве только они, клик меняет список; null: обычный режим */
  let wanted: ReadonlySet<number> | null = null;
  const keystones = solid.filter(n => n.k === 'keystone');
  const isFolding = () => simple && !wanted;
  /** прокачка: have уже взяты, next брать следующим, остальное в сборке на потом; null: сборка целиком */
  let stage: { have: Set<number>; next: number; step: Map<number, number> } | null = null;
  const LATER = .5;                         // яркость узлов сборки, до которых ещё не дошло
  /** 2: взят, 1: на очереди, 0: на потом */
  const turnOf = (n: TreeNode) => { const i = indexOf.get(n)!; return !stage || stage.have.has(i) ? 2 : stage.next === i ? 1 : 0; };
  const TURN = ['#8a7038', '#fff2cc', '#ffcf4d'];
  /** У свёрнутой ветки цвет самого раннего её узла в сборке */
  const turnIn = (c: Cluster) => Math.max(...[...c.taken].map(turnOf));
  let others = 1;                           // яркость остальных узлов, её выбирает игрок
  let building = false;                     // идёт подбор: дерево приглушаем сразу, а не когда он закончится
  /** Остальные есть, только когда что-то выделено: сборка, фильтр или поиск. Иначе всё дерево в полную яркость */
  const rest = () => kept || found || building || build.taken.size ? others : 1;
  function lightOf(t: SolidNode | Cluster) {
    if (t === hover || (t.k === 'cluster' ? t.members.some(n => path.has(n)) : path.has(t))) return 1;
    const mine = t.k === 'cluster' ? t.taken.size > 0 : isTaken(t);
    if (found) return (t.k === 'cluster' ? t.hits?.size : found.has(t)) ? 1 : mine ? DIM : Math.min(DIM, others);
    if (stage && mine && (t.k === 'cluster' ? turnIn(t) : turnOf(t)) === 0) return Math.max(LATER, others);
    if (mine || (kept && (t.k === 'cluster' ? t.hits?.size : kept.has(t)))) return 1;
    return rest();
  }

  /** Свёрнутая ветка, внутри которой спрятан узел */
  const foldedInto = (n: TreeNode) => { const c = owner.get(n); return c && !c.open && !wanted ? c : undefined; };

  // В свёрнутой ветке считаем только те совпадения, которые видны при текущем поиске и фильтре.
  let skillMatches: ReadonlyMap<number, readonly string[]> | null = null;
  let skillHero: string | undefined;
  const skillHints = new Map<Target, string>();
  function refreshSkill() {
    skillHints.clear();
    if (!skillMatches) return;
    const counts = new Map<Cluster, number>();
    for (const [i, reasons] of skillMatches) {
      const n = nodes[i];
      if (!n || !isSolid(n) || (kept && !kept.has(n)) || (found && !found.has(n))) continue;
      skillHints.set(n, ['Main skill', ...reasons].join(' · '));
      const c = owner.get(n);
      if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    for (const [c, count] of counts) skillHints.set(c, `${skillHero ?? 'Main skill'} · ${count} of ${c.members.length} nodes match the skill`);
  }

  let sample: GraphSample | null = null;
  // В свёрнутой ветке показываем самый популярный узел. Одного героя нельзя считать несколько раз.
  const picks = new Map<Target, number>();
  const pairLinks = new Map<number, Edge[]>();  // число взявших оба узла → линии одной толщины
  const ratio = (count: number, total: number) => `${count}/${total} (${Math.round(100 * count / total)}%)`;
  function usageOf(t: Target) {
    if (!sample) return;
    const count = picks.get(t) ?? 0;
    const label = t.k === 'cluster' ? 'Most popular node' : 'This node';
    const text = `${sample.mode.toUpperCase()} · ${sample.ascendancy}\n${label} · ${ratio(count, sample.size)}`;
    if (t.k === 'cluster' || !count || wanted) return text;
    // Предпочитаем соседей в сборке. Совпадение в дереве не говорит о порядке прокачки.
    const i = indexOf.get(t)!;
    let best = -1, both = 0, selected = false;
    for (const [a, b] of links.get(t) ?? []) {
      const j = a === i ? b : a;
      if (!isSolid(nodes[j]) || !sample.counts[j]) continue;
      const joint = sample.joint(i, j), taken = build.taken.has(j);
      if ((taken && !selected) || (taken === selected && joint > both)) {
        best = j;
        both = joint;
        selected = taken;
      }
    }
    if (best < 0) return text;
    const neighbour = nodes[best].n ? `the adjacent ${nodes[best].n} node` : 'the adjacent node';
    return text + `\nOf those who took ${neighbour}, ${ratio(both, sample.counts[best])} also took this one.`;
  }

  const highway = new Set<TreeNode | Cluster>(tree.roads.map(i => nodes[i]));
  /** линии, которые остаются при фильтре; null: рисуем все */
  let roads: Set<Edge> | null = null;

  /** При фильтре оставляем магистрали и кратчайшую дорогу от них к каждому видимому узлу, чтобы линии не обрывались в пустоте */
  function layRoads() {
    roads = null;
    if (!kept) return;
    type Stop = TreeNode | Cluster;
    const near = new Map<Stop, { to: Stop; edge: Edge }[]>();
    const shown = new Set<Edge>();
    const isShown = (t: Stop) => t.k === 'cluster' || t.k === 'start' || !isHidden(t);
    for (const e of edges) {
      const a = foldedInto(nodes[e[0]]) ?? nodes[e[0]], b = foldedInto(nodes[e[1]]) ?? nodes[e[1]];
      if (a === b || (a.k === 'cluster' && a.hidden) || (b.k === 'cluster' && b.hidden)) continue;
      if ((highway.has(a) || isShown(a)) && (highway.has(b) || isShown(b))) shown.add(e);
      for (const [from, to] of [[a, b], [b, a]]) {
        const list = near.get(from);
        if (list) list.push({ to, edge: e }); else near.set(from, [{ to, edge: e }]);
      }
    }
    const far = new Map<Stop, number>([...highway].map(t => [t, 0]));
    const back = new Map<Stop, { from: Stop; edge: Edge }>();
    const queue = [...highway];
    for (const from of queue) for (const { to, edge } of near.get(from) ?? []) {
      const way = far.get(from)! + Math.hypot(from.x - to.x, from.y - to.y);
      if (way < (far.get(to) ?? Infinity) - .01) { far.set(to, way); back.set(to, { from, edge }); queue.push(to); }
    }
    for (const stop of near.keys()) if (isShown(stop)) {
      for (let step = back.get(stop); step; step = back.get(step.from)) shown.add(step.edge);
    }
    roads = shown;
  }

  const extent = Math.max(...solid.map(n => Math.hypot(n.x, n.y))) + 250;
  const view = { x: 0, y: 0, s: 0 };
  const sheet: Partial<Record<Sheet, CanvasImageSource>> = {};
  const listeners = new AbortController();
  const { signal } = listeners;
  let W = 0, H = 0, fit = 0, frameId = 0;
  let hover: Target | null = null;
  let simple = startSimple;

  for (const key of Object.keys(SHEETS) as Sheet[]) {
    const img = new Image();
    img.onload = () => {
      if (signal.aborted) return;
      sheet[key] = key === 'ring' ? brightRing(img) : img;
      draw();
    };
    img.src = `/tree/${SHEETS[key]}.webp`;
  }

  /* ---------- отрисовка ---------- */
  function brightRing(img: HTMLImageElement) {   // исходный круг почти сливается с фоном, осветляем один раз
    const c = document.createElement('canvas');
    c.width = c.height = RING_PX;
    const g = c.getContext('2d')!;
    g.filter = 'brightness(2.2)';
    g.drawImage(img, ...ring, 0, 0, RING_PX, RING_PX);
    return c;
  }

  /** Картинки, приглушённые до фона точно по контуру. Уровней яркости одновременно не больше трёх, старые заменяем */
  const shaded = new Map<string, HTMLCanvasElement>();
  function shadedSheet(key: 'skills' | 'frame', light: number) {
    const img = sheet[key];
    if (!(img instanceof HTMLImageElement) || light >= 1) return img;
    const id = `${key} ${light.toFixed(3)}`, ready = shaded.get(id);
    if (ready) return ready;
    let c: HTMLCanvasElement | undefined;
    if (shaded.size >= 6) {
      const old = [...shaded.keys()].find(k => k.startsWith(key))!;
      c = shaded.get(old);
      shaded.delete(old);
    }
    c ??= document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;   // заодно очищает
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = 1 - light;
    g.fillStyle = PAGE;
    g.fillRect(0, 0, c.width, c.height);
    shaded.set(id, c);
    return c;
  }

  function draw() {
    if (!frameId) frameId = requestAnimationFrame(paint);
  }

  function sprite(img: CanvasImageSource | undefined, r: Rect | null | undefined, x: number, y: number) {
    if (!img || !r) return;       // у гнёзд самоцветов иконки нет, только рамка
    const w = r[2] * SPRITE, h = r[3] * SPRITE;
    ctx.drawImage(img, r[0], r[1], r[2], r[3], x - w / 2, y - h / 2, w, h);
  }

  function trace(e: Edge, always = false) {
    if (roads && !roads.has(e) && !always) return;
    const a = nodes[e[0]], b = nodes[e[1]], foldA = foldedInto(a), foldB = foldedInto(b);
    if (foldA || foldB) {         // связь свёрнутой ветки ведёт прямо к её узлу, внутренние связи скрыты
      if (foldA === foldB) return;
      const from = foldA ?? a, to = foldB ?? b;
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      return;
    }
    ctx.moveTo(a.x, a.y);
    if (e.length === 2) { ctx.lineTo(b.x, b.y); return; }
    const { cx, cy, radius, from, turn } = arcOf(a, b, e[2], e[3]);
    ctx.arc(cx, cy, radius, from, from + turn, turn < 0);
  }

  /** Линии сборки: между узлами, которые в ней уже есть или появятся */
  function drawLinks(ids: ReadonlySet<number>, extra: ReadonlySet<number>, color: string, width: number) {
    ctx.beginPath();
    const own = (i: number) => ids.has(i) || extra.has(i);
    for (const e of edges) if ((ids.has(e[0]) && own(e[1])) || (ids.has(e[1]) && own(e[0]))) trace(e, true);
    ctx.lineWidth = Math.max(width, width / 9 / view.s);
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  /** Подложка развёрнутой ветки под курсором: видно её границы, клик по ней сворачивает */
  function drawArea(c: Cluster) {
    const border = Math.max(5, 1 / view.s), lit = c === hover;
    ctx.beginPath();
    c.hull.forEach(p => ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = lit ? '#a08a58' : '#3d3625';
    ctx.lineWidth = AREA_PAD * 2;
    ctx.stroke();
    ctx.strokeStyle = ctx.fillStyle = lit ? '#1b1a17' : '#11131a';
    ctx.lineWidth = (AREA_PAD - border) * 2;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  function drawCluster(c: Cluster, near: number) {
    const s = view.s, main = c === hover ? '#f0d391' : c.taken.size ? TURN[turnIn(c)] : '#a08a58', light = lightOf(c);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.fillStyle = '#07090c';
    ctx.strokeStyle = shade(main, light);
    ctx.lineWidth = c.taken.size ? Math.max(14, 2 / s) : Math.max(7, 1.2 / s);
    ctx.beginPath(); ctx.arc(0, 0, CLUSTER_R, 0, 7); ctx.fill();
    ctx.stroke();
    if (near < 1) {
      ctx.globalAlpha = 1 - near;
      ctx.fillStyle = shade(c.main.c ?? '#d8cfb8', light);
      ctx.beginPath(); ctx.arc(0, 0, 84, 0, 7); ctx.fill();
    }
    if (near > 0) {
      ctx.globalAlpha = near;
      c.members.forEach((n, i, all) => {   // бусины на кольце: сколько узлов внутри, яркие подошли под поиск и фильтр
        const mine = c.taken.has(n) || path.has(n);
        ctx.fillStyle = shade(mine ? (c.taken.has(n) ? TURN[turnOf(n)] : '#fff2cc')
          : c.hits?.size ? (c.hits.has(n) ? '#ffe2a0' : '#4b412b') : c.taken.size ? '#6d5f3e' : main, light);
        const a = (i / all.length) * 2 * Math.PI - Math.PI / 2;
        ctx.beginPath(); ctx.arc(Math.cos(a) * CLUSTER_R, Math.sin(a) * CLUSTER_R, mine ? 22 : 15, 0, 7); ctx.fill();
      });
      ctx.save();
      ctx.scale(1.15, 1.15);
      sprite(shadedSheet('skills', light), c.main.i, 0, 0);
      sprite(shadedSheet('frame', light), frames[c === hover ? 'notableHover' : 'notable'], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  const popularityWidth = (share: number) => Math.max(5, .65 / view.s) * (1 + 1.6 * share);
  const markerRadius = (t: Target, near: number) => t.k === 'cluster' ? CLUSTER_R + 16
    : DOT[t.k] + (RADIUS[t.k] - DOT[t.k]) * near + 5;

  /** Бирюзовый ободок виден и у точек вдали, и у иконок вблизи. Золотые кольца сборки важнее. */
  function drawPopularity(near: number, seen: (p: Point, margin: number) => boolean) {
    if (!sample || wanted || building) return;
    ctx.save();
    ctx.strokeStyle = '#6ee7d8';
    // У свёрнутой ветки нет единственного ребра, а при поиске и фильтре важнее совпадения.
    if (!simple && !found && !kept) {
      const busy = (n: TreeNode) => n === hover || isTaken(n) || path.has(n);
      for (const [count, list] of pairLinks) {
        ctx.beginPath();
        for (const e of list) {
          const a = nodes[e[0]], b = nodes[e[1]];
          if ((seen(a, 1700) || seen(b, 1700)) && !busy(a) && !busy(b)) trace(e);
        }
        const share = count / sample.size;
        ctx.globalAlpha = (.18 + .77 * share) * rest();
        ctx.lineWidth = Math.max(12, .8 / view.s) * (1 + share);
        ctx.stroke();
      }
    }
    for (const [t, count] of picks) {
      if (t === hover || !seen(t, 200)) continue;
      if (t.k === 'cluster') {
        if (t.open || t.hidden || t.taken.size || t.members.some(n => path.has(n)) || (found && !t.hits?.size)) continue;
      } else {
        if (foldedInto(t) || isTaken(t) || path.has(t) || isHidden(t) || isMuted(t) || (found && !found.has(t))) continue;
      }
      const share = count / sample.size;
      ctx.globalAlpha = (.22 + .78 * share) * lightOf(t);
      ctx.lineWidth = popularityWidth(share);
      ctx.beginPath();
      ctx.arc(t.x, t.y, markerRadius(t, near) + ctx.lineWidth / 2, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Кольцо умения снаружи бирюзового или золотого. Даже при затемнении сборки видны альтернативы. */
  function drawSkill(near: number, seen: (p: Point, margin: number) => boolean) {
    if (!skillHints.size || wanted || building) return;
    ctx.save();
    ctx.strokeStyle = '#ff80cf';
    ctx.lineWidth = Math.max(7, 1.45 / view.s);
    for (const t of skillHints.keys()) {
      if (!seen(t, 260) || (t.k === 'cluster' ? t.open || t.hidden : foldedInto(t))) continue;
      const mine = t.k === 'cluster' ? t.taken.size > 0 : isTaken(t);
      const count = picks.get(t);
      const gap = mine ? Math.max(7, 1 / view.s) : sample && count ? popularityWidth(count / sample.size) : 0;
      const r = markerRadius(t, near) + gap + Math.max(3, .45 / view.s) + ctx.lineWidth / 2;
      ctx.globalAlpha = mine || t === hover ? 1 : .6 + .4 * lightOf(t);
      ctx.beginPath();
      ctx.arc(t.x, t.y, r, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Радиус Keystone в режиме выбора: издалека не мельче 13 пикселей, чтобы было видно иконку и легко попасть */
  const keystoneR = () => Math.max(RADIUS.keystone, 13 / view.s);

  function drawKeystones(chosen: ReadonlySet<number>) {
    const s = view.s, r = keystoneR(), size = Math.max(LABEL, LABEL_MIN / s), placed: Box[] = [];
    const isChosen = (n: SolidNode) => chosen.has(indexOf.get(n)!);
    const rank = (n: SolidNode) => n === hover ? 2 : isChosen(n) ? 1 : 0;   // подписям выбранных место в первую очередь
    const sorted = [...keystones].sort((a, b) => rank(b) - rank(a));
    ctx.save();
    for (const n of sorted) {
      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.fillStyle = '#07090c';
      ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, 7); ctx.fill();
      ctx.scale(r / RADIUS.keystone, r / RADIUS.keystone);
      sprite(sheet.skills, n.i, 0, 0);
      sprite(sheet.frame, frames[n === hover || isChosen(n) ? 'keystoneHover' : 'keystone'], 0, 0);
      ctx.restore();
      if (!isChosen(n) && n !== hover) continue;
      ctx.strokeStyle = isChosen(n) ? '#ffcf4d' : '#f0d391';
      ctx.lineWidth = (isChosen(n) ? 3 : 1.5) / s;
      ctx.beginPath(); ctx.arc(n.x, n.y, r + 4 / s, 0, 7); ctx.stroke();
    }
    ctx.font = `600 ${size}px "Palatino Linotype", Palatino, Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.lineJoin = 'round'; ctx.lineWidth = size * .3; ctx.strokeStyle = '#07090c';
    for (const n of sorted) {
      const w = ctx.measureText(n.n ?? '').width / 2, y = n.y + r + 6 / s, box: Box = [n.x - w, y, n.x + w, y + size];
      const covers = keystones.some(o => o !== n && overlap(box, [o.x - r, o.y - r, o.x + r, o.y + r]));
      if (n !== hover && (covers || placed.some(b => overlap(box, b)))) continue;
      placed.push(box);
      ctx.fillStyle = isChosen(n) ? '#ffcf4d' : n === hover ? '#f0d391' : '#ecdcb4';
      ctx.strokeText(n.n ?? '', n.x, y);
      ctx.fillText(n.n ?? '', n.x, y);
    }
    ctx.restore();
  }

  /** Кольцо вокруг узла, который брать следующим, или вокруг свёрнутой ветки с ним. Издалека не мельче 9 пикселей */
  function drawNext(i: number, near: number) {
    const n = nodes[i], t = foldedInto(n) ?? n;
    const own = t.k === 'cluster' ? CLUSTER_R : isSolid(t) ? DOT[t.k] + (RADIUS[t.k] - DOT[t.k]) * near : 0;
    ctx.strokeStyle = TURN[1];
    ctx.lineWidth = Math.max(14, 2.5 / view.s);
    ctx.beginPath();
    ctx.arc(t.x, t.y, Math.max(own + 34, 9 / view.s), 0, 7);
    ctx.stroke();
  }

  function paint() {
    frameId = 0;
    const dpr = canvas.width / W, s = view.s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s * dpr, 0, 0, s * dpr, (W / 2 - view.x * s) * dpr, (H / 2 - view.y * s) * dpr);
    const hw = W / 2 / s, hh = H / 2 / s;
    const seen = (n: { x: number; y: number }, m: number) => Math.abs(n.x - view.x) < hw + m && Math.abs(n.y - view.y) < hh + m;
    const near = Math.min(1, Math.max(0, (s - .075) / .05));   // 0: цветные точки, 1: иконки

    // И над узлами ветки тоже, иначе подложка мигала бы, пока курсор идёт через них
    const active = hover && (hover.k === 'cluster' ? hover : owner.get(hover));
    if (isFolding() && active?.open) drawArea(active);
    ctx.globalAlpha = Math.min(found ? DIM : 1, rest());
    if (!kept) for (const n of masteries) if (seen(n, 260) && !foldedInto(n)) sprite(sheet.mastery, n.i, n.x, n.y);
    ctx.globalAlpha = 1;
    if (sheet.ring) ctx.drawImage(sheet.ring, -RING / 2, -RING / 2, RING, RING);

    ctx.beginPath();
    for (const e of edges) if (seen(nodes[e[0]], 1700) || seen(nodes[e[1]], 1700)) trace(e);
    ctx.lineWidth = Math.max(12, .8 / s);
    ctx.strokeStyle = '#544a35';
    ctx.globalAlpha = Math.min(kept ? .4 : found ? .6 : 1, rest());   // линии остаются, чтобы было видно место на дереве
    ctx.stroke();
    ctx.globalAlpha = 1;
    drawPopularity(near, seen);
    drawSkill(near, seen);

    if (hover) {
      ctx.beginPath();
      if (hover.k !== 'cluster') links.get(hover)?.forEach(e => trace(e));
      else if (!hover.open) hover.outer.forEach(e => trace(e));
      ctx.lineWidth = Math.max(14, 1.6 / s);
      ctx.strokeStyle = '#d9b466';
      ctx.stroke();
    }

    const root = build.start === null ? [] : [build.start];
    if (stage) {
      drawLinks(build.taken, new Set(root), '#5f5030', 24);
      drawLinks(new Set([stage.next]), new Set([...root, ...stage.have]), TURN[1], 18);
      drawLinks(stage.have, new Set(root), TURN[2], 24);
    } else if (build.taken.size) drawLinks(build.taken, new Set(root), TURN[2], 24);
    if (plan && !(plan.kind === 'drop' && hover && hubs.has(hover as SolidNode))) drawLinks(new Set(plan.nodes), new Set([...build.taken, plan.start]), plan.kind === 'add' ? '#fff2cc' : '#e0654a', plan.kind === 'add' ? 18 : 26);   // взятый Attribute клик не снимает, а открывает меню

    if (kept) {
      for (const n of solid) if (isMuted(n) && seen(n, 120)) {
        ctx.fillStyle = shade('#544a35', Math.min(.4, lightOf(n)));   // как линии при фильтре
        ctx.beginPath();
        ctx.arc(n.x, n.y, DOT[n.k], 0, 7);
        ctx.fill();
      }
    }
    if (near < 1) {
      ctx.globalAlpha = 1 - near;
      for (const n of solid) if (seen(n, 120) && !foldedInto(n) && (!isHidden(n) || path.has(n)) && !isMuted(n)) {
        ctx.fillStyle = shade(lookOf(n).c ?? '#d8cfb8', lightOf(n));
        ctx.beginPath();
        ctx.arc(n.x, n.y, DOT[n.k], 0, 7);
        ctx.fill();
      }
    }
    if (near > 0) {
      ctx.globalAlpha = near;
      for (const n of solid) if (seen(n, 120) && !foldedInto(n) && (!isHidden(n) || path.has(n)) && !isMuted(n)) {
        const light = lightOf(n);
        sprite(shadedSheet('skills', light), lookOf(n).i, n.x, n.y);
        sprite(shadedSheet('frame', light), frames[n === hover || isTaken(n) ? `${n.k}Hover` as const : n.k], n.x, n.y);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 108px "Palatino Linotype", Palatino, Georgia, serif';
      for (const n of starts) {
        (n.n ?? '').split(' / ').forEach((name, i, all) => {
          ctx.fillStyle = name === skillHero ? '#ff80cf' : !skillHero && indexOf.get(n) === build.start ? '#ffcf4d' : '#b9a67a';
          ctx.fillText(name, n.x * .7, n.y * .76 + (i - (all.length - 1) / 2) * 130);
        });
      }
    }
    // Кольца вокруг взятых узлов и старта, чтобы сборка читалась на любом масштабе
    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(12, 1.6 / s);
    for (const turn of stage ? [0, 1, 2] : [2]) {
      ctx.strokeStyle = TURN[turn];
      ctx.beginPath();
      for (const i of [...root, ...build.taken]) {
        const n = nodes[i];
        if (!seen(n, 260) || foldedInto(n) || (isSolid(n) ? turnOf(n) : 2) !== turn) continue;
        const r = isSolid(n) ? DOT[n.k] + (RADIUS[n.k] - DOT[n.k]) * near + 6 : 190;
        ctx.moveTo(n.x + r, n.y);
        ctx.arc(n.x, n.y, r, 0, 7);
      }
      ctx.stroke();
    }
    if (isFolding()) {
      const folded = clusters.filter(c => !c.open && (!c.hidden || c.members.some(n => path.has(n))) && seen(c, 600));
      for (const c of folded) drawCluster(c, near);
      if (near > 0) drawLabels(folded, near);
    }
    if (stage && !wanted) drawNext(stage.next, near);
    if (wanted) drawKeystones(wanted);
    else if (hover && hover.k !== 'cluster' && near < 1) {
      ctx.beginPath();
      ctx.arc(hover.x, hover.y, DOT[hover.k] + 3 / s, 0, 7);
      ctx.lineWidth = 1.5 / s;
      ctx.strokeStyle = '#f0d391';
      ctx.stroke();
    }
  }

  /* ---------- камера ---------- */
  const limit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  function clamp() {
    view.s = limit(view.s, fit * MIN_ZOOM, MAX_ZOOM);
    view.x = limit(view.x, -extent, extent);
    view.y = limit(view.y, -extent, extent);
  }
  function zoom(px: number, py: number, k: number) {   // точка под курсором остаётся на месте
    const wx = view.x + (px - W / 2) / view.s, wy = view.y + (py - H / 2) / view.s;
    view.s = limit(view.s * k, fit * MIN_ZOOM, MAX_ZOOM);
    view.x = wx - (px - W / 2) / view.s;
    view.y = wy - (py - H / 2) / view.s;
    clamp();
    draw();
  }
  function resize() {
    const wasFit = !view.s || Math.abs(view.s - fit) < 1e-6, dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    fit = Math.min(W, H) / 2 / extent;
    if (wasFit) view.s = fit;
    clamp();
    point(null);
    draw();
  }

  /* ---------- наведение ---------- */
  let last = { x: 0, y: 0 };
  /** Когда брать узел, если сборка показана по шагам */
  function stepOf(i: number) {
    const step = stage?.step.get(i);
    return step && !stage!.have.has(i) ? [`Take it with point ${step}`] : [];
  }
  /** Цена узла словами */
  function priceOf(p: Plan, target: SolidNode) {
    const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`, n = p.nodes.length;
    if (hubs.has(target) && p.kind !== 'blocked') return p.kind === 'drop' ? 'Click to change or remove' : `Click to choose an attribute, ${points(n)}`;
    if (p.kind === 'drop') return `Click to remove, ${points(n)} back`;
    if (p.kind === 'blocked') return `Needs ${points(n)}, you have ${POINT_LIMIT - build.taken.size} left`;
    return build.start === null ? `Click to start as ${nodes[p.start].n}, ${points(n)}` : `Click to take, ${points(n)}`;
  }
  function point(target: Target | null, x = 0, y = 0, fresh = false) {
    last = { x, y };
    if (target !== hover || fresh) {
      hover = target;
      plan = target && target.k !== 'cluster' && !wanted ? rules.plan(build, indexOf.get(target)!) : null;
      path = new Set(plan?.nodes.map(i => nodes[i]));
      draw();
      if (!fingers.size) canvas.dataset.cursor = !target ? '' : target.k === 'cluster' ? 'act' : 'over';
      if (!target) onHover(null);
    }
    if (!target) return;
    const own = target.k === 'cluster' ? undefined : attributeOf(target);
    const info = { usage: usageOf(target), skill: wanted ? undefined : skillHints.get(target), x, y };
    if (target.k !== 'cluster') {
      const i = indexOf.get(target)!;
      const stats = own === undefined ? target.s ?? [] : [`+5 to [${ATTRIBUTES[own]}]`];
      // The matching modifiers are already listed in pink. Keep every other line visible, including drawbacks.
      const reasons = info.skill && skillMatches?.get(i);
      const rest = reasons ? stats.filter(s => !reasons.includes(modifierText(s))) : stats;
      onHover({ title: own === undefined ? target.n ?? '' : ATTRIBUTES[own], lines: [...rest, ...wanted ? [] : stepOf(i)],
        action: wanted ? (wanted.has(i) ? 'Click to remove from the list' : 'Click to add to the list') : plan ? priceOf(plan, target) : undefined, ...info });
    }
    else if (target.open) onHover({ title: target.title, lines: [], action: 'Click to collapse', ...info });
    else onHover({ title: target.title, lines: [target.hint, ...target.hits ? [`${target.hits.size} of ${target.members.length} nodes match`] : [], ...target.taken.size ? [`${target.taken.size} of ${target.members.length} nodes taken`] : []], total: { caption: `All ${target.members.length} nodes together:`, lines: target.total }, action: 'Click to expand', ...info });
  }
  function press(target: Target | null, x: number, y: number, touch: boolean) {
    if (target?.k !== 'cluster') {
      const known = target === hover;        // на телефоне первое касание показывает узел и цену, второе берёт
      point(target, x, y);
      if (target && !wanted && hubs.has(target) && plan && plan.kind !== 'blocked') { onAttribute(indexOf.get(target)!, x, y); return; }   // цена видна в меню
      if (target && (known || !touch)) { if (wanted) onKeystone(indexOf.get(target)!); else onPress(indexOf.get(target)!); }
      return;
    }
    point(null);
    target.open = !target.open;
    layRoads();
    if (target.open && view.s < READABLE * .45) {   // издалека содержимое ветки не разглядеть
      view.x = target.x;
      view.y = target.y;
      view.s = READABLE;
    }
    draw();
  }
  function pick(px: number, py: number, slack: number): Target | null {
    const x = view.x + (px - W / 2) / view.s, y = view.y + (py - H / 2) / view.s;
    if (wanted) {
      const far = (n: SolidNode) => Math.hypot(n.x - x, n.y - y), nearest = keystones.reduce((a, b) => far(b) < far(a) ? b : a);
      return far(nearest) < Math.max(keystoneR() + 4 / view.s, slack / view.s) ? nearest : null;
    }
    let fold: Cluster | null = null, dist = Math.max(CLUSTER_R + 20, slack / view.s);
    if (simple) for (const c of clusters) if (!c.open && !c.hidden) {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < dist) { fold = c; dist = d; }
    }
    if (fold) return fold;
    let best: SolidNode | null = null;
    dist = Infinity;
    for (const n of solid) {
      if (foldedInto(n) || isHidden(n)) continue;
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < Math.max(RADIUS[n.k], slack / view.s) && d < dist) { best = n; dist = d; }
    }
    if (best || !simple) return best;
    // Мимо узлов: может быть, это подложка развёрнутой ветки
    let area: Cluster | null = null;
    dist = AREA_PAD;
    for (const c of clusters) if (c.open && !c.hidden) {
      const d = distanceTo(c.hull, x, y);
      if (d < dist) { area = c; dist = d; }
    }
    return area;
  }

  /* ---------- мышь, касания, клавиатура ---------- */
  const fingers = new Map<number, { x: number; y: number }>();
  let moved = 0;

  canvas.addEventListener('pointerdown', e => {
    if (e.button) return;
    canvas.setPointerCapture(e.pointerId);
    if (!fingers.size) moved = 0;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }, { signal });

  canvas.addEventListener('pointermove', e => {
    const p = fingers.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== 'touch') point(pick(e.clientX, e.clientY, 5), e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    moved += Math.hypot(dx, dy);
    const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    const before = other ? Math.hypot(p.x - other.x, p.y - other.y) : 0;
    p.x = e.clientX; p.y = e.clientY;
    if (moved < 4) return;
    point(null);
    canvas.dataset.cursor = 'drag';
    const share = other ? 2 : 1;
    view.x -= dx / view.s / share;
    view.y -= dy / view.s / share;
    if (other && before) zoom((p.x + other.x) / 2, (p.y + other.y) / 2, Math.hypot(p.x - other.x, p.y - other.y) / before);
    clamp();
    draw();
  }, { signal });

  function release(e: PointerEvent) {
    if (!fingers.delete(e.pointerId) || fingers.size) return;
    canvas.dataset.cursor = '';
    if (e.type === 'pointerup' && moved < 4) press(pick(e.clientX, e.clientY, e.pointerType === 'touch' ? 14 : 5), e.clientX, e.clientY, e.pointerType === 'touch');
  }
  canvas.addEventListener('pointerup', release, { signal });
  canvas.addEventListener('pointercancel', release, { signal });
  canvas.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') point(null); }, { signal });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? H : 1);
    zoom(e.clientX, e.clientY, Math.exp(-limit(px, -240, 240) * (e.ctrlKey ? .008 : .0018)));
    point(pick(e.clientX, e.clientY, 5), e.clientX, e.clientY);
  }, { passive: false, signal });

  canvas.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey) return;
    const step = 90 / view.s;
    switch (e.key) {
      case 'ArrowLeft': view.x -= step; break;
      case 'ArrowRight': view.x += step; break;
      case 'ArrowUp': view.y -= step; break;
      case 'ArrowDown': view.y += step; break;
      case '+': case '=': zoom(W / 2, H / 2, 1.3); break;
      case '-': zoom(W / 2, H / 2, 1 / 1.3); break;
      default: return;
    }
    e.preventDefault();
    clamp();
    point(null);
    draw();
  }, { signal });

  addEventListener('resize', resize, { signal });
  resize();

  return {
    /** keep: какие узлы оставить, find: какие выделить; null значит все */
    show(keep: Set<number> | null, find: Set<number> | null) {
      const pickNodes = (ids: Set<number> | null) => ids && new Set([...ids].map(i => nodes[i]));
      kept = pickNodes(keep);
      found = pickNodes(find);
      refreshSkill();
      for (const c of clusters) {
        c.hidden = c.members.every(isHidden);
        c.hits = kept || found ? new Set(c.members.filter(n => (!kept || kept.has(n)) && (!found || found.has(n)))) : null;
      }
      layRoads();
      point(null);
      draw();
    },
    /** У класса часть узлов своя: меняются название, эффекты и иконка, а место и вид те же */
    setNodes(next: TreeNode[]) {
      next.forEach((n, i) => Object.assign(nodes[i], n));
      point(hover, last.x, last.y, true);
      draw();
    },
    setSkill(matches: ReadonlyMap<number, readonly string[]> | null, hero?: string) {
      skillMatches = matches;
      skillHero = hero;
      refreshSkill();
      point(hover, last.x, last.y, true);
      draw();
    },
    setSample(next: GraphSample | null) {
      sample = next?.size ? next : null;
      picks.clear();
      pairLinks.clear();
      if (sample) {
        const { counts } = sample;
        for (const e of edges) {
          const count = sample.joint(e[0], e[1]);
          if (!count) continue;
          const list = pairLinks.get(count);
          if (list) list.push(e); else pairLinks.set(count, [e]);
        }
        for (const n of solid) {
          const count = counts[indexOf.get(n)!];
          if (count) picks.set(n, count);
        }
        for (const c of clusters) {
          const peak = Math.max(...c.members.map(n => counts[indexOf.get(n)!]));
          if (peak) picks.set(c, peak);
        }
      }
      point(hover, last.x, last.y, true);
      draw();
    },
    setBuild(next: Build) {
      build = next;
      for (const c of clusters) {
        c.taken = new Set(c.members.filter(isTaken));
        c.hidden = c.members.every(isHidden);
      }
      layRoads();
      point(hover, last.x, last.y, true);     // цена под курсором изменилась
      draw();
    },
    /** Показать прокачку: order порядок узлов сборки, now сколько уже взято; null: сборка целиком */
    setStage(order: number[], now: number | null) {
      stage = now === null ? null : { have: new Set(order.slice(0, now)), next: order[now], step: new Map(order.map((i, k) => [i, k + 1])) };
      point(hover, last.x, last.y, true);
      draw();
    },
    /** Режим выбора Keystone: chosen уже в списке, null выключает режим */
    setKeystones(chosen: ReadonlySet<number> | null) {
      const same = !!chosen === !!wanted;
      wanted = chosen;
      if (same) point(hover, last.x, last.y, true); else { layRoads(); point(null); }
      draw();
    },
    /** Яркость узлов вне сборки, фильтра и поиска, от 0 до 1 */
    setOthers(light: number) {
      others = light;
      draw();
    },
    setBuilding(on: boolean) {
      building = on;
      draw();
    },
    /** Показать сборку целиком в свободной части экрана */
    frame({ start, taken }: Build, area: { left: number; right: number; top: number; bottom: number }) {
      const all = [...taken, ...start === null ? [] : [start]].map(i => nodes[i]);
      if (!all.length) return;
      const xs = all.map(n => n.x), ys = all.map(n => n.y), left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
      view.s = Math.max(fit * MIN_ZOOM, Math.min((area.right - area.left) / (right - left + 600), (area.bottom - area.top) / (bottom - top + 600), READABLE));
      view.x = (left + right) / 2 - ((area.left + area.right) / 2 - W / 2) / view.s;
      view.y = (top + bottom) / 2 - ((area.top + area.bottom) / 2 - H / 2) / view.s;
      clamp();
      point(null);
      draw();
    },
    setSimple(on: boolean) {
      if (on === simple) return;
      simple = on;
      point(null);
      for (const c of clusters) c.open = !on;
      layRoads();
      draw();
    },
    destroy() {
      listeners.abort();
      cancelAnimationFrame(frameId);
    },
  };
}
