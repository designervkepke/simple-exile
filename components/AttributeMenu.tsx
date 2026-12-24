'use client';

import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { ATTRIBUTES, type Attribute, type Plan } from '@/lib/build';
import styles from './AttributeMenu.module.css';

const GAP = 14, EDGE = 12;

/** Menu of an Attribute node: which attribute it gives */
export default function AttributeMenu({ x, y, plan, chosen, starting, startName, onChoose, onRemove, onClose }: {
  x: number;
  y: number;
  plan: Plan | null;
  /** undefined until the node is taken */ chosen: Attribute | undefined;
  /** no class yet, the node will choose it too */ starting: boolean;
  startName: (start: number) => string;
  onChoose: (attribute: Attribute) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current!, w = el.offsetWidth, h = el.offsetHeight;
    const left = x + GAP + w > innerWidth - EDGE ? x - GAP - w : x + GAP, top = y + GAP + h > innerHeight - EDGE ? y - GAP - h : y + GAP;
    el.style.left = `${Math.max(EDGE, Math.min(left, innerWidth - w - EDGE))}px`;
    el.style.top = `${Math.max(EDGE, top)}px`;
    (el.querySelector<HTMLElement>('[aria-checked="true"]') ?? el.querySelector('button'))?.focus({ preventScroll: true });
  }, [x, y]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const items = [...ref.current!.querySelectorAll('button')];
    items[(items.indexOf(document.activeElement as HTMLButtonElement) + step + items.length) % items.length].focus();
  }

  const n = plan?.nodes.length ?? 0, points = `${n} point${n === 1 ? '' : 's'}`;
  return (
    <>
      {/* A press outside the menu only closes it and does not touch the tree */}
      <div className={styles.away} onPointerDown={onClose} onWheel={onClose} />
      <div ref={ref} className={styles.menu} role="menu" aria-label="Choose an attribute" onKeyDown={onKeyDown}>
        {chosen === undefined && plan && <p>{starting ? `Start as ${startName(plan.start)}, ${points}` : `Takes ${points}`}</p>}
        {ATTRIBUTES.map((name, k) => (
          <button key={name} type="button" role="menuitemradio" aria-checked={chosen === k} data-attribute={k} onClick={() => onChoose(k as Attribute)}>
            {name}<span>+5</span>
          </button>
        ))}
        {chosen !== undefined && <button type="button" role="menuitem" className={styles.remove} onClick={onRemove}>Remove<span>{points} back</span></button>}
      </div>
    </>
  );
}
