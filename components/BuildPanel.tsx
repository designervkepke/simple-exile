'use client';

import type { Build } from '@/lib/build';
import type { CSSProperties, ReactNode } from 'react';
import Transparency from './Transparency';
import styles from './BuildPanel.module.css';

interface Props {
  /** clicks set marks instead of taking nodes */ guide: boolean;
  build: Build;
  /** the player's ascendancy or class; both classes if they did not choose */ name: string;
  /** ascendancy portrait */ image: string | undefined;
  /** how many points now; the size of the build means all of it */ now: number;
  onNow: (points: number) => void;
  /** brightness of nodes outside the build, filter and search, in percent */ others: number;
  /** result of the search, until the build is changed */ report: string[] | null;
  canUndo: boolean;
  onOthers: (percent: number) => void;
  onUndo: () => void;
  onClear: () => void;
  /** button that exports to the game */ children: ReactNode;
}

export default function BuildPanel({ guide, build, name, image, now, onNow, others, report, canUndo, onOthers, onUndo, onClear, children }: Props) {
  const spent = build.taken.size;
  return (
    <section className={styles.panel} aria-label="My build">
      <div className={styles.row}>
        {image && <img className={styles.portrait} src={image} alt="" width={44} height={44} />}
        <h2 className={styles.title}>My build{name && <small>{name}</small>}</h2>
        <button type="button" className={styles.button} disabled={!canUndo} onClick={onUndo}>Undo</button>
        <button type="button" className={styles.button} disabled={!spent} onClick={onClear}>Clear</button>
      </div>
      {spent ? (
        <div className={styles.stage}>
          <label htmlFor="points-now">Skill order<output htmlFor="points-now">{now} of {spent}</output></label>
          <div className={styles.steps}>
            <button type="button" className={styles.button} aria-label="Previous step" disabled={now <= 0} onClick={() => onNow(now - 1)}>−</button>
            <input id="points-now" type="range" style={{ '--at': now / spent } as CSSProperties} min={0} max={spent} value={now} aria-valuetext={`${now} of ${spent} points`} onChange={e => onNow(Number(e.target.value))} />
            <button type="button" className={styles.button} aria-label="Next step" disabled={now >= spent} onClick={() => onNow(now + 1)}>+</button>
          </div>
        </div>
      ) : <p className={styles.note}>{guide ? 'Click nodes you want, double-click ones you don’t, then press Build it' : 'Click a node to take it with the path to it'}</p>}
      <Transparency className={styles.others} light={others} onLight={onOthers} />
      {children}
      {report && <p className={styles.report} role="status">{report.join(' · ')}</p>}
    </section>
  );
}
