/** Format of public/tree/tree.json, built by scripts/build-tree.py */
export type Rect = [x: number, y: number, w: number, h: number];
export type SolidKind = 'small' | 'notable' | 'keystone' | 'jewel';

export interface TreeNode {
  x: number;
  y: number;
  k: SolidKind | 'mastery' | 'start';
  /** name */ n?: string;
  /** effects */ s?: string[];
  /** position of the icon on the sheet */ i?: Rect | null;
  /** colour of the dot when seen from far away */ c?: string;
  /** Strength, Dexterity, Intelligence: what the node adds; for a start, the class's base values */ a?: [number, number, number];
}
export type SolidNode = TreeNode & { k: SolidKind };

/** Indexes of two nodes; if there are two more numbers, they are the centre of the arc */
export type Edge = [a: number, b: number] | [a: number, b: number, cx: number, cy: number];

/** A branch that folds into one node in the simple view */
export interface ClusterData {
  title: string;
  hint: string;
  /** sum of the effects of all nodes */ total: string[];
  /** background symbols of the branch, hidden together with it */ symbols: number[];
  /** main skill: the folded node shows its icon */ main: number;
  /** indexes of the branch's nodes */ nodes: number[];
  /** position of the folded node */ x: number;
  y: number;
}

export type Side = 'survival' | 'damage';

/** A bonus for the filter, the list is in scripts/bonuses.py */
export interface BonusData {
  title: string;
  group: string;
  /** what the bonus is about; empty if it can be either */ side?: Side;
  /** indexes of the nodes that give it */ nodes: number[];
  /** how much each of them gives compared with a typical small node */ worth: number[];
}

/** How a class's tree differs from the common one: its own nodes near the start and everything that depends on them */
export interface ClassData {
  nodes: [node: number, own: Pick<TreeNode, 'n' | 's' | 'i' | 'c' | 'a'>][];
  /** bonus title -> which of these nodes give it and how much */ bonuses: Record<string, [node: number, worth: number][]>;
  sides: Record<Side, number[]>;
  needs: [node: number, bonuses: string[]][];
}

export interface TreeData {
  /** GGG node ids, in the same order as nodes */ ids: string[];
  /** node names for the .build file, in the same order */ names: string[];
  /** nodes purely about survival or purely about damage */ sides: Record<Side, number[]>;
  /** nodes that are useful only together with one of these bonuses */ needs: [node: number, bonuses: string[]][];
  bonuses: BonusData[];
  /** main road nodes: visible under any filter */ roads: number[];
  /** attribute nodes (Attribute): routes go through them */ hubs: number[];
  /** nodes of the six start networks */ home: number[];
  /** effect line -> bonus group; anything missing is Other */ effects: Record<string, string>;
  /** what an Attribute node looks like with Strength, Dexterity or Intelligence chosen */ attributes: { i: Rect; c: string }[];
  nodes: TreeNode[];
  /** classes that have some nodes of their own; the others share the common tree */ classes: Record<string, ClassData>;
  edges: Edge[];
  clusters: ClusterData[];
  frames: Record<SolidKind | `${SolidKind}Hover`, Rect>;
  ring: Rect;
}
