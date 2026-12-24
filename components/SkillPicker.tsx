import { useEffect, useRef, useState } from 'react';
import { byName, fitsWeapon, gems, weapons, type Gem } from '@/lib/skill-focus';
import type { SkillPreview } from '@/lib/skill-preview';
import Hint from './Hint';
import styles from './Planner.module.css';

export interface Selection { name: string; weapon: string }
export const noSkill: Selection = { name: '', weapon: '' };
const storage = 'simple-exile-main-skill';

export function savedSkill(): Selection {
  try {
    const { name, weapon } = JSON.parse(localStorage.getItem(storage) ?? '{}');
    const gem = byName.get(name);
    if ((weapon === '' || weapons.includes(weapon)) &&
      (!name || gem && fitsWeapon(gem, weapon) && (weapon || !gem.weapons.length))) return { name: gem?.name ?? '', weapon };
  } catch { /* Local storage may be disabled. */ }
  return noSkill;
}

interface Props {
  choice: Selection;
  preview: SkillPreview | null;
  all: boolean;
  onAll: (all: boolean) => void;
  onChange: (selection: Selection) => void;
}

/** The query is a draft. Only choosing a catalogue entry changes the tree. */
export default function SkillPicker({ choice, preview, all, onAll, onChange }: Props) {
  const focus = preview?.focus;
  const { name, weapon } = choice;
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const open = query !== null;
  const words = query?.toLowerCase().trim().split(/\s+/) ?? [];
  const options = open ? gems.filter(g => (name || fitsWeapon(g, weapon)) &&
    words.every(w => [g.name, ...g.tags].some(s => s.toLowerCase().includes(w)))) : [];
  const gear = focus?.gem.weapons.length ? focus.gem.weapons : weapons;
  useEffect(() => {
    try { localStorage.setItem(storage, JSON.stringify(choice)); } catch { /* Optional. */ }
  }, [choice]);
  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open, query]);
  function close() { setQuery(null); setActive(0); }
  function select(g: Gem) {
    onChange({ name: g.name, weapon: weapon && fitsWeapon(g, weapon) ? weapon : g.weapons[0] || '' });
    close();
    input.current?.blur();
  }
  function edit(value: string) { setQuery(value); setActive(0); }

  return (
    <div className={styles.skillBox}>
      <div className={styles.caption}>
        <label htmlFor="plan-gem">Main skill</label>
        <Hint title="Main skill">
          <p>Search {gems.length} active skill gems by name or tag. Picking a weapon first limits the list to compatible gems. Clear both fields to start over.</p>
          <p>Pink rings show matching passives within your point budget. Each passive is priced separately. Ties with another class start count as nearby.</p>
          <p>The preview includes nearby passives, your allocated matches and those seen in the selected league for this class or ascendancy. Continue measures from kept nodes. Show all removes the distance and sample filters.</p>
          <p>Hover to see the matching effects. In Simple view a ring can represent a whole branch. Changing the preview leaves your current build intact.</p>
          <p>Build it looks for these bonuses, travel paths and defences. League data covers the whole ascendancy, so a good match can be taken even if missing from the sample.</p>
          <p>These are potential benefits. Gear, supports, damage conversion and combat conditions can change the result. Gem data from <a href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/v0.27.0" target="_blank" rel="noreferrer">PoB 2 v0.27.0</a>.</p>
        </Hint>
        {(name || weapon) && <button type="button" className={styles.clearSkill} onClick={() => { close(); onChange(noSkill); }}>Reset skill</button>}
      </div>
      <div className={styles.gemInput}>
        <input ref={input} id="plan-gem" type="text" role="combobox" aria-autocomplete="list"
          aria-expanded={open} aria-controls="gem-options" aria-activedescendant={options[active] ? 'gem-' + active : undefined}
          autoComplete="off" spellCheck={false} placeholder={open && name ? name : 'Search gems or tags'}
          className={styles.line} value={query ?? name} onFocus={() => edit('')} onClick={() => { if (!open) edit(''); }}
          onBlur={close} onChange={e => edit(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); input.current?.blur(); }
            if (e.key === 'Enter' && open) { e.preventDefault(); if (options[active]) select(options[active]); }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) edit('');
              else if (options.length) setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
            }
          }} />
        {name && !open && <button type="button" aria-label="Clear main skill" onClick={() => onChange({ name: '', weapon })}>×</button>}
      </div>
      <ul ref={list} id="gem-options" hidden={!open} className={styles.gems} role="listbox" aria-label="Skill gems"
        onMouseDown={e => e.preventDefault()}>
        {options.map((g, i) => <li key={g.name} id={'gem-' + i} role="option" aria-selected={active === i}
          onClick={() => select(g)}>
          <span>{g.name}</span><small>{g.weapons.length === 1 ? g.weapons[0] : g.tags[0]}</small>
        </li>)}
        {!options.length && <li role="presentation">{weapon && !name ? 'No matching gem. Reset skill to search all weapons.' : 'No matching gem.'}</li>}
      </ul>
      <div className={styles.gear}>
        <label htmlFor="plan-weapon">Weapon</label>
        <select id="plan-weapon" className={styles.line} value={weapon} onChange={e => onChange({ name, weapon: e.target.value })}>
          {!focus?.gem.weapons.length && <option value="">Any weapon</option>}
          {gear.map(w => <option key={w}>{w}</option>)}
        </select>
      </div>
      <div role="status" className={styles.skillStatus}>
        {preview && focus ? <>
          <span>{focus.gem.tags.join(' · ')}</span>
          <p id="skill-coverage">{preview.hero && !all ? preview.hero + ' · ' + preview.matches.size + ' / ' : ''}{focus.matches.size} matching passives</p>
          {preview.hero && !all && !preview.matches.size && focus.matches.size > 0 &&
            <span>No class matches in range. Increase points or show all.</span>}
        </> : weapon && <span>{gems.filter(g => fitsWeapon(g, weapon)).length} compatible gems</span>}
      </div>
      {preview?.hero && <label className={styles.allMatches}>
        <input id="plan-all-matches" type="checkbox" checked={all} onChange={e => onAll(e.target.checked)} />
        Show all skill matches
      </label>}
    </div>
  );
}
