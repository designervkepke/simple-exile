'use client';

import { useId, useRef, type ReactNode } from 'react';
import styles from './Hint.module.css';

const WIDTH = 300, EDGE = 12, GAP = 8;

/** A question mark with an explanation. A click outside and Escape close it by themselves: it is a native popover */
export default function Hint({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Below the question mark, or above it in the lower part of the screen
  function place(box: HTMLElement) {
    const r = buttonRef.current!.getBoundingClientRect(), below = r.bottom < innerHeight * .6;
    box.style.left = `${Math.max(EDGE, Math.min(r.left - 16, innerWidth - WIDTH - EDGE))}px`;
    box.style.top = below ? `${r.bottom + GAP}px` : 'auto';
    box.style.bottom = below ? 'auto' : `${innerHeight - r.top + GAP}px`;
  }

  return (
    <>
      <button ref={buttonRef} type="button" className={styles.button} popoverTarget={id} aria-label={`What is this: ${title}`}>?</button>
      <div id={id} popover="auto" className={styles.hint} role="note" onBeforeToggle={e => { if (e.newState === 'open') place(e.currentTarget); }}>
        <b>{title}</b>
        {children}
      </div>
    </>
  );
}
