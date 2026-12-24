import type { Ascendancy } from './ascendancies';
import { ATTRIBUTES, type Build } from './build';
import type { TreeData } from './tree-types';

/** File for the in-game Build Planner. Format: https://www.pathofexile.com/developer/docs/game (Version 1, Experimental).
 *  order: the order in which to take nodes; the player sees it in the node's tooltip. The file cannot choose an attribute for the player, only recommend one.
 *  Nodes that a class has of its own are also written under their common names: GGG's Warrior example does the same. */
export function toGameFile(tree: TreeData, build: Build, order: number[], className: string, ascendancy?: Ascendancy) {
  const name = `Simple Exile ${(ascendancy?.name ?? className).replaceAll(' / ', ' or ')}`;
  return {
    filename: `${name}.build`,
    text: JSON.stringify({
      name,
      author: 'Simple Exile',
      link: 'https://simpleexile.mroya.dev',
      ...(ascendancy && { ascendancy: ascendancy.id }),
      description: `${order.length} passive points`,
      passives: order.map((i, step) => {
        const attribute = build.attributes.get(i);
        return { id: tree.names[i], additional_text: `Point ${step + 1} of ${order.length}${attribute === undefined ? '' : `\n${ATTRIBUTES[attribute]} +5 is recommended`}` };
      }),
    }, null, 2),
  };
}
