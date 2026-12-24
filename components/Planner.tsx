'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ATTRIBUTES, POINT_LIMIT, sumAttributes, type Build } from '@/lib/build';
import { classTree } from '@/lib/class-tree';
import ascendancies from '@/lib/ascendancies.json';
import { getSample, type GraphSample, type Ladder, type Mode } from '@/lib/graph';
import { importance, makeBuild } from '@/lib/planner';
import { skillFocus } from '@/lib/skill-focus';
import { classUsage, skillPreview, type SkillPreview } from '@/lib/skill-preview';
import SkillPicker, { noSkill, savedSkill } from './SkillPicker';
import type { Side, TreeData } from '@/lib/tree-types';
import BonusList from './BonusList';
import Hint from './Hint';
import shared from './BuildPanel.module.css';
import own from './Planner.module.css';

const styles = { ...shared, ...own };

interface Props {
  /** общее дерево: у класса, для которого подбираем, оно может быть своё */ base: TreeData;
  starts: { index: number; names: string[] }[];
  /** какой класс из стоящих на этом старте; undefined: игрок не говорил, а их там два */ classOf: (start: number) => string | undefined;
  onClass: (name: string) => void;
  onSample: (sample: GraphSample | null) => void;
  onSkill: (preview: SkillPreview | null) => void;
  build: Build;
  /** бонусы, выбранные в фильтре: с них удобно начать */ filter: string[];
  /** Keystone, которые надо взять */ keystones: number[];
  onKeystones: (keystones: number[]) => void;
  /** сейчас их выбирают на дереве */ choosing: boolean;
  onChoosing: (on: boolean) => void;
  /** выбрали класс, пока дерево пустое */ onStart: (start: number | null) => void;
  /** итог подбора, пока сборку не изменили */ report: string[] | null;
  /** кнопка выгрузки в игру */ children: ReactNode;
  /** подбор начался или закончился */ onBusy: (busy: boolean) => void;
  onDone: (build: Build, report: string[]) => void;
}

const NARROW = '(max-width: 979px)';   // как в Planner.module.css
const JEWELS = 'Jewel Sockets';        // как в scripts/build-tree.py
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const toNumber = (text: string, max: number) => Math.min(max, Math.max(0, Math.floor(Number(text)) || 0));

const modes = { sc: 'Softcore', hc: 'Hardcore' };
const byClass: Record<string, string[]> = ascendancies;

export default function Planner({ base, starts, classOf, onClass, onSample, onSkill, build, filter, keystones, onKeystones, choosing, onChoosing, onStart, report, onBusy, onDone, children }: Props) {
  // Компонент появляется только в браузере, после загрузки дерева, поэтому ширину можно спросить сразу
  const [open, setOpen] = useState(() => !matchMedia(NARROW).matches);
  /** класс для следующего подбора, если на дереве сейчас сборка другого; null: тот же */
  const [chosen, setChosen] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>('sc');
  const [selected, setSelected] = useState('');
  const [choice, setChoice] = useState(savedSkill);
  const [allMatches, setAllMatches] = useState(false);
  const [ladder, setLadder] = useState<Ladder | 'failed' | null>(null);
  /** null: список ещё не трогали, берём бонусы из фильтра */
  const [edited, setBonuses] = useState<string[] | null>(null);
  const bonuses = edited ?? filter;
  const [points, setPoints] = useState('');
  const [wanted, setWanted] = useState(['', '', '']);
  /** сколько процентов внимания урону, остальное выживаемости */
  const [damage, setDamage] = useState(50);
  /** сколько гнёзд нужно; пусто: сколько выгодно */
  const [sockets, setSockets] = useState('');
  const [keep, setKeep] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  /** открыто меню Features */
  const [listing, setListing] = useState(false);
  const featuresRef = useRef<HTMLButtonElement>(null), listRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const jobRef = useRef<AbortController | null>(null);
  useEffect(() => () => jobRef.current?.abort(), []);
  const busy = progress !== null;
  useEffect(() => onBusy(busy), [busy, onBusy]);

  // Дерево очистили, и выбранный раньше класс можно поставить сразу
  useEffect(() => { if (chosen !== null && !build.taken.size) { setChosen(null); onStart(chosen); } }, [chosen, build, onStart]);

  const taken = build.taken.size, kept = keep && taken > 0;
  /** Классы с одного старта отличаются только свойствами части узлов, поэтому смена между ними сборку не трогает */
  function pickClass(name: string) {
    const place = starts.find(s => s.names.includes(name));
    if (!place) return;
    setSelected('');
    onClass(name);
    setChosen(place.index === build.start ? null : place.index);
  }

  const start = kept ? build.start : chosen ?? build.start;
  const hero = start === null ? undefined : classOf(start);
  const tree = classTree(base, hero);
  const choices = hero ? byClass[hero] ?? [] : [];
  const ascendancy = choices.includes(selected) ? selected : '';
  // Все 54 выборки в одном файле. Переключение лиги не вызывает сетевых запросов.
  const needsData = (!!ascendancy || !!hero && !!choice.name && !allMatches) && ladder === null;
  useEffect(() => {
    if (!needsData) return;
    const request = new AbortController();
    fetch('/tree/ladder.json', { signal: request.signal })
      .then(async res => {
        if (!res.ok) throw new Error('Ladder unavailable');
        const data = await res.json();
        if (data?.version !== 2 || !data.groups?.sc || !data.groups?.hc || !data.source?.startsWith('https://')) throw new Error('Invalid snapshot');
        if (!request.signal.aborted) setLadder(data);
      })
      .catch(() => { if (!request.signal.aborted) setLadder('failed'); });
    return () => request.abort();
  }, [needsData]);
  const sample = useMemo(() => ascendancy && ladder && ladder !== 'failed'
    ? getSample(tree, ladder, mode, ascendancy) : null, [tree, ladder, mode, ascendancy]);
  useEffect(() => onSample(sample), [onSample, sample]);
  const skill = useMemo(() => choice.name ? skillFocus(tree, choice.name, choice.weapon) : null, [tree, choice]);
  const showClass = !!skill && !!hero && !allMatches;
  const usage = useMemo(() => {
    if (!showClass || !hero || !ladder || ladder === 'failed') return;
    if (!ascendancy) return classUsage(tree, ladder, mode, hero);
    if (sample) return { name: ascendancy, mode, size: sample.size, counts: sample.counts };
  }, [tree, ladder, mode, hero, ascendancy, showClass, sample]);
  // Продолжая сборку, тратим всё, что осталось
  const budget = kept ? POINT_LIMIT - taken : points === '' ? POINT_LIMIT : toNumber(points, POINT_LIMIT);
  const preview = useMemo(() => skill ? skillPreview(tree, skill, {
    start, hero, budget, build, keep: kept, keystones, usage, all: allMatches,
  }) : null, [tree, skill, start, hero, budget, build, kept, keystones, usage, allMatches]);
  useEffect(() => onSkill(preview), [onSkill, preview]);
  const attributes = wanted.map(text => toNumber(text, 999));
  const allSockets = base.bonuses.find(b => b.title === JEWELS)!.nodes.length;
  const limit = sockets === '' || !bonuses.includes(JEWELS) ? undefined : Math.max(1, toNumber(sockets, allSockets));
  const force = importance(damage / 100), sideOf = new Map(tree.bonuses.map(b => [b.title, b.side]));
  /** ползунок сдвинут до упора, и этот бонус не нужен */
  const ignored = (title: string) => { const side = sideOf.get(title); return !!side && !force[side]; };
  const sides = new Set(bonuses.map(title => sideOf.get(title)));
  // Стороны, для которой ничего не выбрано, может не хватать. Если ползунок её выключил, игрок так и хотел, и советовать нечего
  const absent: Side | undefined = !bonuses.length ? undefined : !sides.has('survival') ? 'survival' : sides.size === 1 ? 'damage' : undefined;
  const advice = skill ? '' : absent && force[absent] ? `You haven't picked any ${absent} features. That's fine, but we recommend adding at least one.`
    // Одни Keystone: подбор только дойдёт до них, а остальные очки потратить будет не на что
    : !sample && keystones.length && !bonuses.length ? `You've only picked keystones. Add some ${(['damage', 'survival'] as const).filter(side => force[side]).join(' and ')} features too, so the rest of your points go to something useful.`
    : '';
  /** Гнёзда полезны любой сборке. Молчим, если они уже выбраны или есть в сборке, которую продолжаем */
  const jewels = bonuses.length > 0 && !bonuses.includes(JEWELS) && !(kept && [...build.taken].some(i => tree.nodes[i].k === 'jewel'));
  const missing = start === null ? 'Choose a class'
    : !budget ? (kept ? 'No points left to spend' : 'No points to spend')
    : ascendancy && !sample ? needsData ? 'Loading ladder…' : 'Choose another sample'
    : skill && !skill.matches.size && !bonuses.length && !keystones.length ? 'Add features for this skill'
    : !sample && !skill && !bonuses.length && !keystones.length && !attributes.some(Boolean) ? 'Choose a skill, ascendancy or features'
    : !skill && bonuses.length && bonuses.every(ignored) && !keystones.length && !attributes.some(Boolean) ? `Add a ${damage ? 'damage' : 'survival'} feature or move the slider` : '';

  function list(on: boolean) {
    setListing(on);
    if (on) onChoosing(false); else featuresRef.current?.focus();
  }
  // Escape и клик по дереву закрывают меню
  useEffect(() => {
    if (!listing) return;
    listRef.current?.focus({ preventScroll: true });
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setListing(false); featuresRef.current?.focus(); } };
    const away = (e: PointerEvent) => { if (e.target instanceof HTMLCanvasElement) setListing(false); };
    addEventListener('keydown', escape);
    addEventListener('pointerdown', away);
    return () => { removeEventListener('keydown', escape); removeEventListener('pointerdown', away); };
  }, [listing]);

  function choose(on: boolean) {
    setListing(false);
    if (matchMedia(NARROW).matches) setOpen(!on);   // на узком экране форма уступает место дереву и потом возвращается
    onChoosing(on);
  }
  useEffect(() => {
    if (!choosing) return;
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') onChoosing(false); };
    addEventListener('keydown', escape);
    return () => removeEventListener('keydown', escape);
  }, [choosing, onChoosing]);

  /** Форма как в начале. Класс у готовой сборки свой, его убираем, только пока дерево пустое */
  const touched = !!choice.name || !!choice.weapon || !!ascendancy || mode !== 'sc' || bonuses.length > 0 || keystones.length > 0 || points !== '' || wanted.some(Boolean) || damage !== 50 || kept || chosen !== null || (!taken && start !== null);
  function reset() {
    setAllMatches(false);
    setChoice(noSkill);
    setChosen(null);
    setSelected('');
    setMode('sc');
    setBonuses(filter.length ? [] : null);
    setPoints('');
    setWanted(['', '', '']);
    setSockets('');
    setDamage(50);
    setKeep(false);
    onKeystones([]);
    onChoosing(false);
    if (!taken && build.start !== null) onStart(null);
  }

  async function run() {
    if (start === null) return;
    onChoosing(false);
    setListing(false);
    const job = jobRef.current = new AbortController();
    setProgress(0);
    const next = await makeBuild(tree, { start, keep: kept ? build : undefined, points: budget, bonuses, balance: damage / 100, sockets: limit, keystones, attributes, sample: sample ?? undefined, skill: skill ?? undefined }, job.signal, setProgress);
    if (job.signal.aborted || !next) return;
    setProgress(null);
    setChosen(null);
    if (matchMedia(NARROW).matches) setOpen(false);   // на узком экране форма закрывает дерево
    const spent = next.taken.size - (kept ? taken : 0), got = sumAttributes(tree, next);
    const coverage: string[] = [];
    if (skill) {
      const count = [...next.taken].filter(i => skill.matches.has(i)).length;
      coverage.push([skill.gem.name, skill.weapon, count ? plural(count, 'matching passive') : 'No matching passives reached'].filter(Boolean).join(' · '));
    }
    if (sample) {
      const seen = [...next.taken].filter(i => sample.counts[i]).length;
      const links = tree.edges.filter(([i, j]) => next.taken.has(i) && next.taken.has(j));
      const together = links.filter(([i, j]) => sample.joint(i, j)).length;
      coverage.push(`${modes[mode]} ${ascendancy} · ${plural(sample.size, 'tree')}`);
      if (next.taken.size) coverage.push(`Seen in sample · ${seen}/${next.taken.size} nodes${links.length ? `, ${together}/${links.length} linked pairs` : ''}`);
    }
    onDone(next, [
      `${plural(spent, 'point')} spent${spent < budget ? `, ${budget - spent} left over` : ''}`,
      ...coverage,
      ...keystones.map(i => `${tree.nodes[i].n}: ${next.taken.has(i) ? 'taken' : 'no points left to reach it'}`),
      ...bonuses.map(title => {
        const nodes = tree.bonuses.find(b => b.title === title)!.nodes;
        const count = nodes.filter(i => next.taken.has(i)).length;
        if (skill && !count && !ignored(title)) return `${title} not reached`;
        if (sample && !count && !ignored(title) && !nodes.some(i => sample.counts[i])) return `${title} missing from sample`;
        if (sample && !count && !ignored(title)) return `${title} not reached`;
        if (count && title === JEWELS && limit !== undefined && count < limit) return `${title}: only ${count} of ${limit} fits`;
        return count ? `${title}: ${plural(count, 'node')}` : ignored(title) ? `${title}: skipped, the slider is all ${damage ? 'damage' : 'survival'}` : `${title}: no points left to reach it`;
      }),
      ...ATTRIBUTES.flatMap((name, k) => got[k] < attributes[k] ? [`${name}: only ${got[k]} of ${attributes[k]} fits`] : []),
    ]);
  }
  function stop() { jobRef.current?.abort(); setProgress(null); }

  return (
    <>
    <button ref={buttonRef} type="button" className={styles.opener} aria-expanded={open} aria-controls="planner" onClick={() => setOpen(!open)}>Build it for me</button>
    <form id="planner" className={styles.planner} aria-label="Build it for me" hidden={!open}
      onScroll={e => e.currentTarget.querySelectorAll<HTMLElement>(':popover-open').forEach(hint => hint.hidePopover())}
      onKeyDown={e => {   // сначала Escape закрывает подсказку или меню, потом форму, если она поверх дерева
        if (e.key !== 'Escape' || listing || choosing || e.currentTarget.querySelector(':popover-open') || !matchMedia(NARROW).matches) return;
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
              <label htmlFor="plan-class">I play as</label>
              <Hint title="Class">
                <p>The class of your character. In the game you choose it once, when you create the character.</p>
                <p>It decides where on the tree you start. Nodes near your start take fewer points to reach, but every class can go anywhere. Some classes also have a few nodes of their own around the start.</p>
              </Hint>
            </div>
            <select id="plan-class" className={styles.line} disabled={kept} value={hero ?? ''} onChange={e => pickClass(e.target.value)}>
              {!hero && <option value="">{start === null ? 'Choose a class' : starts.find(s => s.index === start)!.names.join(' or ')}</option>}
              {starts.flatMap(s => s.names).sort().map(name => <option key={name}>{name}</option>)}
            </select>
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
          <div className={styles.caption}>
            <label htmlFor="plan-ascendancy">Ascendancy</label>
            <Hint title="Ladder passives">
              <p>Pick an ascendancy to see its most popular passives. Each league uses its own sample of up to 100 ladder characters.</p>
              <p>Build it favours nodes taken together, including notable passives in different branches. Each step costs a point. Rare or unseen paths cost more in the search.</p>
              <p>Features guide the choice among observed nodes. You can still keep your own nodes, request keystones, attributes or sockets, and cross missing nodes to reach a target.</p>
              <p>Choose Custom to plan without ladder data. Changing the sample leaves your existing tree intact.</p>
              {ladder && ladder !== 'failed' && ladder.source.startsWith('https://github.com/pobredux/corpus-public/') &&
                <p>Passive counts adapted from the <a href="https://github.com/pobredux/corpus-public" target="_blank" rel="noreferrer">PoB Redux build corpus</a> under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.</p>}
            </Hint>
          </div>
          <select id="plan-ascendancy" className={styles.line} disabled={!choices.length} value={ascendancy}
            onChange={e => setSelected(e.target.value)}>
            <option value="">{hero ? 'Custom' : 'Choose a class first'}</option>
            {choices.map(name => <option key={name}>{name}</option>)}
          </select>
          <div className={styles.modes} role="group" aria-label="League">
            {(['sc', 'hc'] as const).map(key => (
              <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(key)}>{modes[key]}</button>
            ))}
          </div>
          {ascendancy && <div role="status" className={styles.sample}>
            {needsData ? 'Loading ladder…' : ladder === 'failed' ? <>
              Ladder unavailable. <button type="button" className={styles.clear} onClick={() => setLadder(null)}>Retry</button> or select Custom.
            </> : sample && ladder ? <>
              <a href={ladder.source} target="_blank" rel="noreferrer" title={ladder.league}>
                {ladder.sampling === 'ranked' && sample.size === 100 ? 'Top 100' : `Sample · ${sample.size} / 100 trees`} · {ladder.capturedAt}
              </a>
              <p>Rings show popular nodes. Turn off Simple view to see pairs taken together.</p>
            </> : 'No matching trees. Change league or select Custom.'}
          </div>}
        </div>
        <SkillPicker choice={choice} preview={preview} all={allMatches} onAll={setAllMatches}
          onChange={next => { setChoice(next); if (!next.name) setAllMatches(false); }} />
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
        <div className={styles.field}>
          <div className={styles.caption}>
            <span id="features-label">Features I want</span>
            <Hint title="Features">
              <p>What your character should be good at, such as Life, Fire Damage or Attack Speed.</p>
                <p>{skill ? 'Choose extra priorities such as Evasion or Energy Shield. The main skill already covers its own damage and weapon modifiers.' : sample ? 'The planner looks for each feature in this sample, then favours common routes. A small sample may have few examples of your playstyle.' : 'The build looks for nodes that give these. Nodes for weapons and playstyles you didn’t add are skipped, so add the weapon you use.'}</p>
            </Hint>
          </div>
          <button ref={featuresRef} type="button" className={styles.choose} aria-expanded={listing} aria-controls="features" aria-describedby="features-label" onClick={() => list(!listing)}>Add features</button>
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
      <section ref={listRef} id="features" className={styles.drawer} aria-label="Features" tabIndex={-1} inert={!listing}>
        <div className={styles.head}>
          <h2>Features</h2>
          <button type="button" className={styles.choose} onClick={() => list(false)}>Done</button>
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
