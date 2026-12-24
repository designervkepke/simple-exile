import { ATTRIBUTES, sumAttributes, type Build } from './build';
import type { TreeData } from './tree-types';

export interface SummaryGroup { title: string; lines: string[] }

/** Numbers that can be added up: not a duration and not a distance. scripts/build-tree.py has the same rule for clusters */
const AMOUNT = /\d+(?:\.\d+)?(?![\d.]| ?(?:seconds?|metres?)\b)/g;
/** The same number, but not inside a markup id [Id|Text] */
const OUTSIDE_ID = new RegExp(`(\\[[^\\]|]*\\|)|${AMOUNT.source}`, 'g');
const plain = (text: string) => text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1');
/** One GGG effect can have several lines; a line that starts with a lowercase letter or follows “up to” continues the previous one */
export const linesOf = (effect: string) => effect.split(/(?<!up to)\n(?=[[A-Z0-9+-])/);
const FLAT = /^\+\d+ to (all Attributes|(Strength|Dexterity|Intelligence)( and (Strength|Dexterity|Intelligence))?)$/;

/** All bonuses of the build: equal ones are added up and sorted into the filter's groups */
export function summarize(tree: TreeData, build: Build): SummaryGroup[] {
  const sums = new Map<string, { line: string; sum: number; count: number; canSum: boolean }>();
  const keystones: string[] = [];
  let sockets = 0;
  for (const i of build.taken) {
    const n = tree.nodes[i];
    if (n.k === 'jewel') sockets++;
    if (n.k === 'keystone') { keystones.push(`[${n.n}]: ${(n.s ?? []).join(' ')}`); continue; }
    if (build.attributes.has(i)) continue;
    for (const line of (n.s ?? []).flatMap(linesOf)) {
      const text = plain(line);
      if (FLAT.test(text)) continue;            // attributes are counted separately, together with Attribute nodes
      const numbers = text.match(AMOUNT) ?? [];
      // more and less multiply, and with several numbers it is unclear which one to add
      const canSum = numbers.length === 1 && !/\b(more|less)\b/.test(text);
      const key = canSum ? text.replace(AMOUNT, '#') : text;
      const same = sums.get(key) ?? { line, sum: 0, count: 0, canSum };
      same.count++;
      if (canSum) same.sum += Number(numbers[0]);
      sums.set(key, same);
    }
  }

  const byGroup = new Map<string, { text: string; count: number }[]>();
  for (const { line, sum, count, canSum } of sums.values()) {
    const text = canSum ? line.replace(OUTSIDE_ID, (all, id) => id ?? String(Math.round(sum * 100) / 100)) : count > 1 ? `${line} (×${count})` : line;
    const group = tree.effects[line] ?? 'Other';
    byGroup.set(group, [...byGroup.get(group) ?? [], { text, count }]);
  }
  const attributes = sumAttributes(tree, build).flatMap((v, k) => v ? [`+${v} to [${ATTRIBUTES[k]}]`] : []);
  const order = [...new Set(tree.bonuses.map(b => b.group)), 'Other'];
  return [
    { title: 'Attributes', lines: attributes },
    { title: 'Keystones', lines: keystones.sort() },
    ...order.map(title => ({ title, lines: (byGroup.get(title) ?? []).sort((a, b) => b.count - a.count || (plain(a.text) < plain(b.text) ? -1 : 1)).map(l => l.text) })),
    { title: 'Jewels', lines: sockets ? [`${sockets} [Jewel Socket${sockets === 1 ? '' : 's'}]`] : [] },
  ].filter(g => g.lines.length);
}
