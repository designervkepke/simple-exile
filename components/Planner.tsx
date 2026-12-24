'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { portrait, weightsOf, type Ascendancy } from '@/lib/ascendancies';
import { ATTRIBUTES, marked, POINT_LIMIT, sumAttributes, without, type Build, type Marks } from '@/lib/build';
import { classTree } from '@/lib/class-tree';
import { importance, makeBuild } from '@/lib/planner';
import type { Side, TreeData } from '@/lib/tree-types';
import AscendancyPicker from './AscendancyPicker';
import BonusList from './BonusList';
import Hint from './Hint';
import shared from './BuildPanel.module.css';
import own from './Planner.module.css';

const styles = { ...shared, ...own };

interface Props {
  /** the common tree: the class we are building for may have its own */ base: TreeData;
  starts: { index: number; names: string[] }[];
  /** which of the classes at this start; undefined: the player did not say, and there are two */ classOf: (start: number) => string | undefined;
  ascendancies: Ascendancy[];
  /** the ascendancy picked for this start */ ascendancyOf: (start: number | null) => Ascendancy | undefined;
  onAscendancy: (ascendancy: Ascendancy) => void;
  build: Build;
  /** bonuses picked in the filter: a handy starting point */ filter: string[];
  /** keystones to take */ keystones: number[];
  onKeystones: (keystones: number[]) => void;
  /** they are being picked on the tree right now */ choosing: boolean;
  onChoosing: (on: boolean) => void;
  /** a class was chosen while the tree is empty */ onStart: (start: number | null) => void;
  /** result of the search, until the build is changed */ report: string[] | null;
  /** button that exports to the game */ children: ReactNode;
  /** the search started or finished */ onBusy: (busy: boolean) => void;
  /** again: the tree was rebuilt because of a mark, leave the camera alone */ onDone: (build: Build, report: string[], again: boolean) => void;
  marks: Marks;
  /** again: the tree should be rebuilt afterwards */ onClearMarks: (again: boolean) => void;
  /** clicks take nodes by hand instead of setting marks */ byHand: boolean;
  onByHand: (on: boolean) => void;
  /** grows when marks mean it is time to rebuild the tree */ rebuild: number;
  /** the tree holds a build from an earlier search: bring back what was asked for then */ restore: boolean;
}

const NARROW = '(max-width: 979px)';   // same as in Planner.module.css
const JEWELS = 'Jewel Sockets';        // same as in scripts/build-tree.py
const SAVED_FORM = 'simple-exile-form';
interface Form { bonuses: string[] | null; points: string; wanted: string[]; damage: number; sockets: string }
function readForm(): Form | null {
  try {
    const f = JSON.parse(localStorage.getItem(SAVED_FORM) ?? 'null'), text = (v: unknown) => typeof v === 'string' ? v : '';
    if (!f) return null;
    return { bonuses: Array.isArray(f.bonuses) ? f.bonuses.filter((b: unknown) => typeof b === 'string') : null, points: text(f.points), wanted: [0, 1, 2].map(k => text(f.wanted?.[k])), damage: f.damage >= 0 && f.damage <= 100 ? f.damage : 50, sockets: text(f.sockets) };
  } catch { return null; }
}
/** «Life, Attribute ×3» */
function namesOf(tree: TreeData, nodes: number[]) {
  const counts = new Map<string, number>();
  for (const i of nodes) counts.set(tree.nodes[i].n ?? '', (counts.get(tree.nodes[i].n ?? '') ?? 0) + 1);
  return [...counts].map(([name, n]) => n > 1 ? `${name} ×${n}` : name).join(', ');
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const toNumber = (text: string, max: number) => Math.min(max, Math.max(0, Math.floor(Number(text)) || 0));

export default function Planner({ base, starts, classOf, ascendancies, ascendancyOf, onAscendancy, build, filter, keystones, onKeystones, choosing, onChoosing, onStart, report, onBusy, onDone, marks, onClearMarks, byHand, onByHand, rebuild, restore, children }: Props) {
  const [saved] = useState(() => restore ? readForm() : null);
  // The component appears only in the browser, after the tree has loaded, so the width can be read right away
  const [open, setOpen] = useState(() => !matchMedia(NARROW).matches);
  /** class for the next search if the tree now holds a build of another one; null: the same */
  const [chosen, setChosen] = useState<number | null>(null);
  /** null: the list has not been touched yet, take bonuses from the filter */
  const [edited, setBonuses] = useState<string[] | null>(saved?.bonuses ?? null);
  const bonuses = edited ?? filter;
  const [points, setPoints] = useState(saved?.points ?? '');
  const [wanted, setWanted] = useState(saved?.wanted ?? ['', '', '']);
  /** percentage of attention given to damage, the rest goes to survival */
  const [damage, setDamage] = useState(saved?.damage ?? 50);
  /** how many sockets are needed; empty: as many as pay off */
  const [sockets, setSockets] = useState(saved?.sockets ?? '');
  const [keep, setKeep] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  /** which menu is open */
  const [menu, setMenu] = useState<'features' | 'ascendancy' | null>(null);
  const listing = menu === 'features', picking = menu === 'ascendancy';
  const featuresRef = useRef<HTMLButtonElement>(null), listRef = useRef<HTMLElement>(null);
  const heroRef = useRef<HTMLButtonElement>(null), heroesRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const jobRef = useRef<AbortController | null>(null);
  useEffect(() => () => jobRef.current?.abort(), []);
  const busy = progress !== null;
  useEffect(() => onBusy(busy), [busy, onBusy]);

  // The tree was cleared, so the class chosen earlier can be set right away
  useEffect(() => { if (chosen !== null && !build.taken.size) { setChosen(null); onStart(chosen); } }, [chosen, build, onStart]);

  const taken = build.taken.size, kept = keep && taken > 0;
  /** Classes with the same start differ only in some node properties, so switching between them does not touch the build */
  function pickHero(picked: Ascendancy) {
    const place = starts.find(s => s.names.includes(picked.class));
    if (!place) return;
    onAscendancy(picked);
    setChosen(place.index === build.start ? null : place.index);
    openMenu(null);
  }

  const start = kept ? build.start : chosen ?? build.start;
  const hero = start === null ? undefined : classOf(start);
  const tree = classTree(base, hero), ascendancy = ascendancyOf(start);
  const wants = marked(marks, 'want').filter(i => !keystones.includes(i)), banned = new Set(marked(marks, 'ban'));
  /** continue the build, but banned nodes leave it */
  const base2 = kept ? without(tree, build, banned) : undefined;
  // When continuing a build, spend everything that is left
  const budget = base2 ? POINT_LIMIT - base2.taken.size : points === '' ? POINT_LIMIT : toNumber(points, POINT_LIMIT);
  const attributes = wanted.map(text => toNumber(text, 999));
  const allSockets = base.bonuses.find(b => b.title === JEWELS)!.nodes.length;
  const limit = sockets === '' || !bonuses.includes(JEWELS) ? undefined : Math.max(1, toNumber(sockets, allSockets));
  const force = importance(damage / 100), sideOf = new Map(tree.bonuses.map(b => [b.title, b.side]));
  /** the slider is all the way to one side and this bonus is not needed */
  const ignored = (title: string) => { const side = sideOf.get(title); return !!side && !force[side]; };
  const sides = new Set(bonuses.map(title => sideOf.get(title)));
  // A side with nothing picked may be lacking. If the slider turned it off, the player wanted that and there is nothing to advise
  const absent: Side | undefined = !bonuses.length ? undefined : !sides.has('survival') ? 'survival' : sides.size === 1 ? 'damage' : undefined;
  const advice = absent && force[absent] ? `You haven't picked any ${absent} features. That's fine, but we recommend adding at least one.`
    : '';
  /** Sockets are useful to any build. Say nothing if they are already picked or are in the build being continued */
  const jewels = bonuses.length > 0 && !bonuses.includes(JEWELS) && !(kept && [...build.taken].some(i => tree.nodes[i].k === 'jewel'));
  const missing = !ascendancy ? 'Choose an ascendancy'
    : !budget ? (kept ? 'No points left to spend' : 'No points to spend')
    : bonuses.length && bonuses.every(ignored) && !keystones.length && !attributes.some(Boolean) ? `Add a ${damage ? 'damage' : 'survival'} feature or move the slider` : '';

  function openMenu(next: typeof menu) {
    setMenu(next);
    if (next) onChoosing(false); else (picking ? heroRef : featuresRef).current?.focus();
  }
  // Escape and a click on the tree close the menu
  useEffect(() => {
    if (!menu) return;
    const [list, button] = menu === 'features' ? [listRef, featuresRef] : [heroesRef, heroRef];
    list.current?.focus({ preventScroll: true });
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(null); button.current?.focus(); } };
    const away = (e: PointerEvent) => { if (e.target instanceof HTMLCanvasElement) setMenu(null); };
    addEventListener('keydown', escape);
    addEventListener('pointerdown', away);
    return () => { removeEventListener('keydown', escape); removeEventListener('pointerdown', away); };
  }, [menu]);

  function choose(on: boolean) {
    setMenu(null);
    if (matchMedia(NARROW).matches) setOpen(!on);   // on a narrow screen the form gives way to the tree and then comes back
    onChoosing(on);
  }
  useEffect(() => {
    if (!choosing) return;
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') onChoosing(false); };
    addEventListener('keydown', escape);
    return () => removeEventListener('keydown', escape);
  }, [choosing, onChoosing]);

  /** The form as it was at first. A finished build has its own class, so it is cleared only while the tree is empty */
  const touched = bonuses.length > 0 || keystones.length > 0 || points !== '' || wanted.some(Boolean) || damage !== 50 || kept || marks.size > 0 || chosen !== null || (!taken && start !== null);
  function reset() {
    setChosen(null);
    setBonuses(filter.length ? [] : null);
    setPoints('');
    setWanted(['', '', '']);
    setSockets('');
    setDamage(50);
    setKeep(false);
    onKeystones([]);
    onClearMarks(false);
    onChoosing(false);
    if (!taken && build.start !== null) onStart(null);
  }

  async function run(again = false) {
    if (start === null || !ascendancy) return;
    onChoosing(false);
    setMenu(null);
    const goals = bonuses.length ? bonuses : ascendancy.features;   // the player picked nothing: use what the ascendancy relies on
    jobRef.current?.abort();      // another node was marked while the search was running: the previous one is no longer needed
    const job = jobRef.current = new AbortController();
    try { localStorage.setItem(SAVED_FORM, JSON.stringify({ bonuses, points, wanted, damage, sockets } satisfies Form)); } catch { /* it will not be remembered, and that is fine */ }
    setProgress(0);
    const next = await makeBuild(tree, { start, keep: base2, points: budget, bonuses: goals, ascendancy: { weights: weightsOf(tree, ascendancy), themes: ascendancy.themes }, balance: damage / 100, sockets: limit, keystones: [...keystones, ...wants].filter(i => !banned.has(i)), banned, attributes }, job.signal, setProgress);
    if (job.signal.aborted || !next) return;
    setProgress(null);
    setChosen(null);
    if (matchMedia(NARROW).matches && !again) setOpen(false);   // on a narrow screen the form covers the tree
    const spent = next.taken.size - (base2?.taken.size ?? 0), lost = wants.filter(i => !next.taken.has(i)), got = sumAttributes(tree, next);
    onDone(next, [
      `${plural(spent, 'point')} spent${spent < budget ? `, ${budget - spent} left over` : ''}`,
      ...keystones.map(i => `${tree.nodes[i].n}: ${next.taken.has(i) ? 'taken' : banned.has(i) ? 'banned' : 'can’t be reached'}`),
      ...(wants.length ? [`Wanted: ${wants.length - lost.length} of ${wants.length} taken${lost.length ? `, can’t reach ${namesOf(tree, lost)}` : ''}`] : []),
      ...goals.map(title => {
        const count = tree.bonuses.find(b => b.title === title)!.nodes.filter(i => next.taken.has(i)).length;
        if (count && title === JEWELS && limit !== undefined && count < limit) return `${title}: only ${count} of ${limit} fits`;
        return count ? `${title}: ${plural(count, 'node')}` : ignored(title) ? `${title}: skipped, the slider is all ${damage ? 'damage' : 'survival'}` : `${title}: no points left to reach it`;
      }),
      ...ATTRIBUTES.flatMap((name, k) => got[k] < attributes[k] ? [`${name}: only ${got[k]} of ${attributes[k]} fits`] : []),
    ], again);
  }
  // A mark changed what the tree should be. A build the player asked to continue is not touched on its own: wait for the button
  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; });
  const readyRef = useRef(false);
  useEffect(() => { readyRef.current = !missing && !kept; });
  useEffect(() => { if (rebuild && readyRef.current) runRef.current(true); }, [rebuild]);
  function stop() { jobRef.current?.abort(); setProgress(null); }

  return (
    <>
    <button ref={buttonRef} type="button" className={styles.opener} aria-expanded={open} aria-controls="planner" onClick={() => setOpen(!open)}>Build it for me</button>
    <form id="planner" className={styles.planner} aria-label="Build it for me" hidden={!open}
      onScroll={e => e.currentTarget.querySelectorAll<HTMLElement>(':popover-open').forEach(hint => hint.hidePopover())}
      onKeyDown={e => {   // Escape first closes a hint or menu, then the form if it is over the tree
        if (e.key !== 'Escape' || menu || choosing || e.currentTarget.querySelector(':popover-open') || !matchMedia(NARROW).matches) return;
        setOpen(false);
        buttonRef.current?.focus();
      }}
      onSubmit={e => { e.preventDefault(); if (progress === null && !missing) run(); }}>
      <div className={styles.head}>
        <h2>Build it for me</h2>
        <button type="button" className={styles.reset} aria-label="Clear the form" disabled={!touched || progress !== null} onClick={reset}>Clear</button>
        <button type="button" className={styles.close} aria-label="Close" onClick={() => setOpen(false)}>×</button>
      </div>
      <fieldset disabled={progress !== null}>
        <div className={kept ? undefined : styles.who}>
          <div className={styles.field}>
            <div className={styles.caption}>
              <span id="hero-label">I play as</span>
              <Hint title="Ascendancy">
                <p>The specialisation of your class. In the game you pick a class first and an ascendancy later, after a trial.</p>
                <p>Nodes that players of your ascendancy take more often count for more when we build the tree.</p>
                <p>The class decides where on the tree you start. Nodes near your start take fewer points to reach, but every class can go anywhere. Some classes also have a few nodes of their own around the start.</p>
              </Hint>
            </div>
            <button ref={heroRef} type="button" className={styles.hero} aria-expanded={picking} aria-controls="ascendancies" aria-describedby="hero-label" onClick={() => openMenu(picking ? null : 'ascendancy')}>
              {ascendancy && <img src={portrait(ascendancy, true)} alt="" width={52} height={52} />}
              <span>{ascendancy?.name ?? 'Choose an ascendancy'}{start !== null && <small>{hero ?? starts.find(s => s.index === start)!.names.join(' or ')}</small>}</span>
            </button>
          </div>
          {!kept && (
            <div className={styles.field}>
              <div className={styles.caption}>
                <label htmlFor="plan-points">Points</label>
                <Hint title="Points">
                  <p>One point takes one node. You get them by levelling up and from some quests.</p>
                  <p>Leave this empty to plan all {POINT_LIMIT}, or enter fewer to see a build for a lower level.</p>
                </Hint>
              </div>
              <input id="plan-points" className={styles.line} type="number" inputMode="numeric" min={1} max={POINT_LIMIT} placeholder={String(POINT_LIMIT)} value={points} onChange={e => setPoints(e.target.value)} />
            </div>
          )}
        </div>
        <div className={styles.field}>
          <div className={styles.check}>
            <label>
              <input type="checkbox" checked={kept} disabled={!taken} aria-describedby="plan-keep" onChange={e => setKeep(e.target.checked)} />
              Continue my current build
            </label>
            <Hint title="Continue my build">
              <p>You can start the build yourself: click nodes on the tree and take the branch you like.</p>
              <p>Then tick this and press the button below. Your nodes stay where they are, and the points you have left go to the features, keystones and attributes you asked for.</p>
              <p>Without the tick, the tree is built again from the start.</p>
            </Hint>
          </div>
          <p id="plan-keep" className={styles.under}>{!taken ? 'Take some nodes on the tree first' : kept ? `Keeps your ${plural(taken, 'point')} and spends the other ${budget}` : `Keeps your ${plural(taken, 'point')} and spends the rest`}</p>
        </div>
        <div className={styles.field}>
          <div className={styles.caption}>
            <label htmlFor="plan-balance">I want my build to</label>
            <Hint title="Survive or damage">
              <p>Surviving means taking hits without dying. Damage means killing faster.</p>
              <p>You can&apos;t afford everything, so this decides which of your features get points first. At 50% both sides matter equally. All the way to one side, features of the other side are ignored.</p>
            </Hint>
          </div>
          <div className={styles.sides}><b>Survive<output>{100 - damage}%</output></b><b><output>{damage}%</output>Damage</b></div>
          <input id="plan-balance" className={styles.balance} style={{ '--at': damage / 100 } as CSSProperties} type="range" min={0} max={100} step={5} value={damage} aria-valuetext={`${100 - damage}% survive, ${damage}% damage`} onChange={e => setDamage(Number(e.target.value))} />
        </div>
        <div className={styles.field}>
          <div className={styles.caption}>
            <span id="keystones-label">Keystones I need are</span>
            <Hint title="Keystones">
              <p>Big nodes that change how your character works. Most give something strong and take something away, so read them before picking.</p>
              <p>The build goes to the ones you pick first and never takes any others. You can skip this if you&apos;re not sure.</p>
            </Hint>
          </div>
          <button type="button" className={styles.choose} aria-pressed={choosing} aria-describedby="keystones-label" onClick={() => choose(!choosing)}>
            {choosing ? 'Done' : 'Pick keystones'}
          </button>
          {keystones.length > 0 && <p className={styles.added}>Added: {keystones.map(i => tree.nodes[i].n).join(', ')}</p>}
        </div>
        <div className={styles.field} role="group" aria-labelledby="clicks-label">
          <div className={styles.caption}>
            <span id="clicks-label">Clicking a node on the tree</span>
            <Hint title="Clicking nodes">
              <p>Want / ban: click a node to make the build go through it, double-click to keep the build away from it. Click a marked node to clear the mark.</p>
              <p>If the tree was made with Build it, it is rebuilt right away when a mark changes it. In Simple view, open a branch first to get to its nodes.</p>
              <p>By hand: a click takes the node with the path to it, or removes it.</p>
            </Hint>
          </div>
          <div className={styles.two}>
            <button type="button" className={styles.choose} aria-pressed={!byHand} onClick={() => onByHand(false)}>Want / ban</button>
            <button type="button" className={styles.choose} aria-pressed={byHand} onClick={() => onByHand(true)}>By hand</button>
          </div>
          {marks.size > 0 && (
            <p className={styles.added}>
              {wants.length > 0 && <>Wanted: {namesOf(tree, wants)}. </>}
              {banned.size > 0 && <>Banned: {namesOf(tree, [...banned])}. </>}
              <button type="button" className={styles.clear} onClick={() => onClearMarks(true)}>Clear marks</button>
            </p>
          )}
        </div>
        <div className={styles.field}>
          <div className={styles.caption}>
            <span id="features-label">Features I want</span>
            <Hint title="Features">
              <p>What your character should be good at, such as Life, Fire Damage or Attack Speed.</p>
              <p>The build looks for nodes that give these. Nodes for weapons and playstyles you didn&apos;t add are skipped, so add the weapon you use.</p>
            </Hint>
          </div>
          <button ref={featuresRef} type="button" className={styles.choose} aria-expanded={listing} aria-controls="features" aria-describedby="features-label" onClick={() => openMenu(listing ? null : 'features')}>Add features</button>
          {!bonuses.length && ascendancy && <p className={styles.added}>None added, so we&apos;ll use what suits {ascendancy.name}: {ascendancy.features.join(', ')}</p>}
          {bonuses.length > 0 && <p className={styles.added}>Added: {bonuses.map(title => title === JEWELS && limit !== undefined ? `${title} (${limit})` : title).join(', ')}</p>}
        </div>
        <div className={styles.field} role="group" aria-label="Attributes I need">
          <div className={styles.caption}>
            <span>Attributes I need</span>
            <Hint title="Attributes">
              <p>Weapons, armour and skills ask for a certain amount of Strength, Dexterity or Intelligence before you can use them.</p>
              <p>Enter how much the tree should give you. Every 5 cost about one point, so leave these empty if your gear already covers it.</p>
            </Hint>
          </div>
          <div className={styles.three}>
            {ATTRIBUTES.map((name, k) => (
              <label key={name}>
                {name}
                <input className={styles.number} type="number" inputMode="numeric" min={0} max={999} step={5} placeholder="0" value={wanted[k]}
                  onChange={e => setWanted(wanted.map((w, i) => i === k ? e.target.value : w))} />
              </label>
            ))}
          </div>
        </div>
      </fieldset>
      <div className={styles.foot}>
        <div className={styles.go}>
        {progress === null
          ? <button type="submit" className={styles.main} disabled={!!missing}>{missing || (kept ? `Continue with ${plural(budget, 'point')}` : 'Build it')}</button>
          : <button type="button" className={styles.main} onClick={stop}>Building, {Math.round(progress * 100)}%. Cancel</button>}
        <Hint title="Build it">
          <p>Finds a tree for you: the class, keystones, features and attributes you picked above, within the points you have.</p>
          <p>It replaces the tree you have now. To keep your nodes, tick Continue my current build first.</p>
          <p>You can change any node afterwards, or press Undo to go back.</p>
        </Hint>
        </div>
        {children}
        {report && !busy && <p className={styles.result} role="status">{report.join(' · ')}</p>}
        {(advice || jewels) && (
          <div className={styles.advice} role="status">
            {advice && <p>{advice}</p>}
            {jewels && <p>We {advice && 'also '}recommend adding Jewel Sockets. Each one holds a jewel with extra bonuses.</p>}
          </div>
        )}
      </div>
    </form>
    {createPortal(
      <section ref={heroesRef} id="ascendancies" className={styles.drawer} aria-label="Ascendancies" tabIndex={-1} inert={!picking}>
        <div className={styles.head}>
          <h2>Ascendancy</h2>
          <button type="button" className={styles.choose} onClick={() => openMenu(null)}>Done</button>
        </div>
        <div className={styles.list}>
          {/* When continuing a build only the ascendancy can change: the start is already taken */}
          <AscendancyPicker ascendancies={kept ? ascendancies.filter(a => starts.find(s => s.index === start)?.names.includes(a.class)) : ascendancies} chosen={ascendancy} onChoose={pickHero} />
        </div>
      </section>, document.body)}
    {createPortal(
      <section ref={listRef} id="features" className={styles.drawer} aria-label="Features" tabIndex={-1} inert={!listing}>
        <div className={styles.head}>
          <h2>Features</h2>
          <button type="button" className={styles.choose} onClick={() => openMenu(null)}>Done</button>
        </div>
        <div className={styles.list}>
          <p>The number shows how many nodes give it.{bonuses.length > 0 && <> {bonuses.length} added. <button type="button" className={styles.clear} onClick={() => setBonuses([])}>Clear all</button></>}</p>
          <BonusList bonuses={tree.bonuses} picked={bonuses} onPicked={setBonuses} extra={title => title === JEWELS && bonuses.includes(JEWELS) && (
            <label className={styles.limit}>
              How many
              <input type="number" inputMode="numeric" min={1} max={allSockets} placeholder="Any" value={sockets} onChange={e => setSockets(e.target.value)} />
            </label>
          )} />
        </div>
      </section>, document.body)}
    {choosing && (
      <div id="keystone-bar" className={styles.bar} role="status">
        <p><b>Only keystones are shown.</b> Click the ones you want{keystones.length ? `, ${keystones.length} picked` : ''}.</p>
        <button type="button" className={styles.choose} onClick={() => choose(false)}>Done</button>
      </div>
    )}
    </>
  );
}
