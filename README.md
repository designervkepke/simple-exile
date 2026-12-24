# Simple Exile

A passive tree for people just starting out in Path of Exile 2: https://simpleexile.mroya.dev

- The whole tree is folded into named branches with plain explanations.
- Say what you want your character to be good at, and it builds a tree that fits your points.
- Skill order shows which node to take next.
- Use in game downloads the tree as a file for the game's Build Planner.
- Select a class, its ascendancy and Softcore or Hardcore to see popular passives. Choose Custom to turn off ladder weighting.

## Run it

```
npm install
npm run dev
```

After a game patch, `npm run data` downloads the tree again (needs Python and Pillow).

## Ladder planner

The static site includes a snapshot for Conquerors of Wraeclast on 2026-12-23. Each of the 27 ascendancies has eight Softcore and four Hardcore trees. These are ladder samples with no individual ranks. The sample size is shown against a target of 100. SSF and unascended characters are excluded. Popularity describes the sample, not the strength of a passive.

The snapshot comes from the [PoB Redux build corpus](https://github.com/pobredux/corpus-public) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We extracted and aggregated passive allocations from the [pinned snapshot](https://github.com/pobredux/corpus-public/tree/9101af8bcaac60bc274d40bfe93375b76b92cb20/poe2/conquerors-of-wraeclast/2026-12-23). Only counts and source metadata are served. Each character contributes at most once to a node, across all weapon sets. Ascendancy nodes, class starts and other IDs outside the ordinary tree are excluded.

`getGraph(tree)` shares adjacency and the GGG ID lookup across class views. Snapshot format 2 stores counts for each passive, each adjacent pair and each pair of notable or keystone nodes. The class start is implicit for all characters. `getSample` maps those counts to one league and ascendancy. The importer counts two nodes as a pair when both appear in a character's allocation, including weapon sets. A pair alone cannot determine purchase order or whether the character used that particular edge.

Teal rings mark popular passives. Folded branches show the highest individual frequency. Turn off Simple view to see teal lines for adjacent pairs. The tooltip shows raw counts. The result reports how many selected nodes and adjacent pairs occur at least once, excluding the class start. Different characters can supply different pairs.

### How routes are scored

Custom keeps the original feature weights. A selected ascendancy uses `lib/ladder-planner.ts` instead. It never uses the manually estimated per-node values in `bonuses.py`.

- For a transition from A to B the estimate is `(count(A,B) + 4 × p(B)) / (count(A) + 4)`, with `p(B) = count(B) / N`. This shrinks estimates from rare neighbours toward B's overall frequency. The confidence factor is `N / (N + 4)`. Four is a smoothing parameter, not extra characters.
- Each step spends one real passive point. For ranking paths, add a cost of `confidence × (1 − estimate)` and another `confidence` when two observed neighbours never occurred together. An unseen node costs `1 + 3 × confidence` in the search. It can connect targets or satisfy an explicit requirement, but a feature tag alone cannot make it a destination.
- A node's reward uses its pick rate. For notable passives the rate is averaged with the mean conditional frequency given already selected notable or keystone nodes. Matching features multiply the reward by one plus the number of matches. The survival/damage slider scales it. Generic travel attributes carry no reward unless requested.
- The planner prioritises requested keystones, then attribute and socket requirements, then first coverage of selected features among observed choices. It compares further routes by cumulative reward divided by cost. Unselected keystones are blocked. Existing allocations can be kept. Skill order and the game export follow the connected route chosen by the planner.

This is a greedy heuristic. It can leave points unused when no eligible destination remains. The sample describes endgame allocations and does not measure DPS, survival or levelling order.

### Refresh or replace the data

Use Node 22.12+ and Git. Run `npm run ladder:corpus` to reproduce the pinned snapshot, or `npm run ladder -- snapshot.json` to replace it with an authorised single-league export. Follow with `npm test` and `npm run build`. The app needs no account credentials, profile API calls or server-side routes.

The ranked import accepts JSON in this shape. This one-record example illustrates the schema.

```json
{
  "league": "Conquerors of Wraeclast",
  "capturedAt": "2026-12-23",
  "source": "https://example.org/ladder",
  "sampling": "ranked",
  "characters": [
    { "mode": "hc", "ascendancy": "Infernalist", "rank": 1, "id": "anon-1", "nodes": [56935, 57710, 40783] }
  ]
}
```

Provide a stable anonymous ID, numeric GGG passive IDs and the source's positive integer ladder rank (lowest first). The importer groups by mode (`sc` or `hc`) and ascendancy, deduplicates character IDs, then takes the best 100 in each group. Supply the complete ladder or its top entries for each group. Use `ladder-sample` for unranked samples of at most 100 per group. Missing groups stay unavailable. The test suite checks coverage of every class and mode for a release snapshot.

Tree data and images come from the official [poe2-skilltree-export](https://github.com/grindinggear/poe2-skilltree-export) and belong to Grinding Gear Games.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
