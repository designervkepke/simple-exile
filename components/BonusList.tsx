import { Fragment, type ReactNode } from 'react';
import type { BonusData } from '@/lib/tree-types';
import styles from './BonusList.module.css';

/** All bonuses as checkboxes by group: in the filter and in the Features menu */
export default function BonusList({ bonuses, picked, onPicked, extra }: { bonuses: BonusData[]; picked: string[]; onPicked: (picked: string[]) => void; /** what to show next to a bonus */ extra?: (title: string) => ReactNode }) {
  const toggle = (title: string) => onPicked(picked.includes(title) ? picked.filter(t => t !== title) : [...picked, title]);
  return [...new Set(bonuses.map(b => b.group))].map(group => (
    <fieldset key={group} className={styles.group}>
      <legend>{group}</legend>
      <div className={styles.options}>
        {bonuses.filter(b => b.group === group).map(b => (
          <Fragment key={b.title}>
          <label className={styles.option}>
            <input type="checkbox" checked={picked.includes(b.title)} onChange={() => toggle(b.title)} />
            {b.title} <span>{b.nodes.length}</span>
          </label>
          {extra?.(b.title)}
          </Fragment>
        ))}
      </div>
    </fieldset>
  ));
}
