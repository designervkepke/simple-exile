'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { POINT_LIMIT } from '@/lib/build';
import type { BonusData } from '@/lib/tree-types';
import BonusList from './BonusList';
import styles from './Toolbar.module.css';

interface Props {
  bonuses: BonusData[];
  query: string;
  onQuery: (query: string) => void;
  picked: string[];
  onPicked: (picked: string[]) => void;
  simple: boolean;
  onSimple: (on: boolean) => void;
  /** how many points are spent */ spent: number;
  /** how many points are already taken when levelling is shown; spent means the whole build */ now: number;
  onNow: (points: number) => void;
  /** undefined if there is nothing to undo */ onUndo?: () => void;
  /** clear the tree; undefined if it is already empty */ onClear?: () => void;
  /** how many nodes matched; undefined if nothing is being searched */ count?: number;
}

export default function Toolbar({ bonuses, query, onQuery, picked, onPicked, simple, onSimple, spent, now, onNow, onUndo, onClear, count }: Props) {
  const [open, setOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // A click outside the panel and Escape close the list
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!barRef.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    addEventListener('pointerdown', away);
    addEventListener('keydown', escape);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', escape); };
  }, [open]);

  const toggle = (title: string) => onPicked(picked.includes(title) ? picked.filter(t => t !== title) : [...picked, title]);

  return (
    <div ref={barRef} className={styles.bar}>
      <div className={styles.rows}>
        <div className={styles.row}>
        <input className={styles.search} type="search" value={query} onChange={e => onQuery(e.target.value)}
          placeholder="Search" aria-label="Search nodes by name or effect" autoComplete="off" spellCheck={false} />
        <button ref={buttonRef} type="button" className={styles.button} aria-expanded={open} aria-controls="bonus-filter" onClick={() => setOpen(!open)}>
          Filter{picked.length > 0 && ` (${picked.length})`}
        </button>
        <label className={styles.switch}>
          <input type="checkbox" role="switch" checked={simple} onChange={e => onSimple(e.target.checked)} />
          Simple view
        </label>
        <div className={styles.points} role="status" aria-label={`${spent} of ${POINT_LIMIT} points used`}>
          <span><b>{spent}</b> / {POINT_LIMIT}<span className={styles.word}> points</span></span>
          <i style={{ width: `${spent / POINT_LIMIT * 100}%` }} />
        </div>
        <button type="button" className={`${styles.button} ${styles.wipe}`} disabled={!onUndo} onClick={onUndo}>Undo</button>
        <button type="button" className={`${styles.button} ${styles.wipe}`} disabled={!onClear} onClick={onClear}>Clear tree</button>
        </div>
        <div className={styles.row}>
        <div className={styles.order}>
          <label htmlFor="skill-order">Skill order</label>
          <button type="button" aria-label="Previous step" disabled={now <= 0} onClick={() => onNow(now - 1)}>−</button>
          <input id="skill-order" type="range" min={0} max={spent || 1} disabled={!spent} style={{ '--at': spent ? now / spent : 0 } as CSSProperties} value={now} aria-valuetext={`${now} of ${spent} points`} onChange={e => onNow(Number(e.target.value))} />
          <button type="button" aria-label="Next step" disabled={now >= spent} onClick={() => onNow(now + 1)}>+</button>
          <output htmlFor="skill-order">{spent > 0 && `${now} of ${spent}`}</output>
        </div>
        </div>
      </div>

      {open && (
        <div id="bonus-filter" className={styles.panel}>
          <p className={styles.hint}>Show only nodes that give any of these:</p>
          <BonusList bonuses={bonuses} picked={picked} onPicked={onPicked} />
        </div>
      )}

      <div className={styles.status}>
        {picked.map(title => (
          <button key={title} type="button" className={styles.chip} aria-label={`Remove ${title}`} onClick={() => toggle(title)}>
            {title}<span aria-hidden="true">×</span>
          </button>
        ))}
        {picked.length > 1 && <button type="button" className={styles.clear} onClick={() => onPicked([])}>Clear all</button>}
        <span role="status">{count !== undefined && <span className={styles.count}>{count ? `${count} node${count === 1 ? '' : 's'}` : 'Nothing found'}</span>}</span>
      </div>
    </div>
  );
}
