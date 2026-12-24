import type { Ascendancy } from '@/lib/ascendancies';
import { portrait } from '@/lib/ascendancies';
import styles from './AscendancyPicker.module.css';

/** All ascendancies with portraits, by class */
export default function AscendancyPicker({ ascendancies, chosen, onChoose }: { ascendancies: Ascendancy[]; chosen: Ascendancy | undefined; onChoose: (ascendancy: Ascendancy) => void }) {
  return [...new Set(ascendancies.map(a => a.class))].sort().map(name => (
    <section key={name} className={styles.group} aria-label={name}>
      <h3>{name}</h3>
      <div className={styles.cards}>
        {ascendancies.filter(a => a.class === name).map(a => (
          <button key={a.id} type="button" className={styles.card} aria-pressed={a === chosen} onClick={() => onChoose(a)}>
            <img src={portrait(a, true)} alt="" width={96} height={96} loading="lazy" />
            {a.name}
          </button>
        ))}
      </div>
    </section>
  ));
}
