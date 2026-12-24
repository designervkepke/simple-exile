# Simple Exile

A passive tree for people just starting out in Path of Exile 2: https://simpleexile.mroya.dev

- The whole tree is folded into named branches with plain explanations.
- Say what you want your character to be good at, and it builds a tree that fits your points.
- Pick a main skill and weapon to highlight compatible modifiers and plan around them.
- Skill order shows which node to take next.
- Use in game downloads the tree as a file for the game's Build Planner.
- Select a class, its ascendancy and Softcore or Hardcore to see popular passives. Choose Custom to turn off ladder weighting.

## Run it

```
npm install
npm run dev
```

After a game patch, `npm run data` downloads the tree again (needs Python and Pillow).

## Main skill and weapon

Search **Main skill** by name or tag, then click a result or press Enter. The picker supplies the first valid weapon when needed. Change it in **Weapon**. Selecting a weapon first limits the list to compatible skills. Clearing just the gem keeps the weapon filter. **Reset skill** clears both. The browser remembers this selection locally.

Pink rings mark passives with a matching effect. In Simple view, hover a branch to see the number of matches and expand it for the individual effects. Teal shows the league sample. Gold shows allocated passives. Changing the gem or weapon immediately updates the preview. **Build it** calculates a route. **Continue my current build** keeps allocated nodes. The game export contains the resulting passives in order.

### Class highlights

Choose **I play as** to narrow the pink rings. The counter shows the number of highlighted candidates and the total matching modifiers by passive. The planner uses the selected class's version of the starting nodes, even for classes that share a start. With no class selected or **Show all skill matches** checked, the preview shows every match.

- A breadth-first search measures the fewest passive points required to reach each candidate separately. It skips other starts, masteries and unrequested keystones. A candidate must fit within **Points**. When continuing a build, retained nodes are free starting positions and only the remaining budget is available.
- A candidate is nearby if it costs no more to reach from this start or kept tree than from the closest class start. Ties are included. A matching allocation on the current start or a passive seen in the selected league can extend this region within the budget.
- Selecting an ascendancy uses its sample. Custom pools the selected class's ascendancies in the selected league for the preview only. Without sample data the preview still uses distance and existing allocations. The samples cover all playstyles, so seeing a passive in the sample does not mean it was used with the same gem.

The preview filter never changes the skill matches passed to the solver, the current tree or the export. A new build can reach further for useful passives and those allocations will then appear in the preview.

The static catalogue contains 290 engravable skill and spirit gems and 19 equipment choices from [Path of Building 2 v0.27.0](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/fe64d19f40608af7595d4a737441c7651aa33e2f/src/Data). Gem and skill data © Grinding Gear Games. To regenerate it, run `npm run data:skills` or `npm run data:skills -- path/to/PoB/src` with a local directory containing Data. The importer checks the pinned input files. Support gems and tier-zero grants from equipment or ascendancies are excluded.

`lib/skill-focus.ts` checks each modifier separately against the gem, its effects, its summons and equipment restrictions. A modifier may affect one part of a skill. The matcher skips many conditional effects and cannot infer actual gear, support gems, conversions or combat state. An untyped attack can benefit from physical damage if the weapon has physical damage. Keystones still require manual selection.

With a main skill, the graph ranks eligible goals by relevance and path cost. Utility, direct and specialised effects have base scores of 1, 2 and 3. Defence starts at 2. Further investment in either direction has diminishing returns. The balance slider and explicit feature requests adjust these scores. Ascendancy evidence multiplies reward by 1 plus the observed affinity and adds half of the usual statistical travel penalty. The sample covers all builds of the ascendancy. A matching passive outside it remains eligible. Unrelated offensive nodes can connect other goals. These scores estimate relevance and do not predict DPS.

## Ladder planner

The static site includes a snapshot for Conquerors of Wraeclast on 2026-12-23. Each of the 27 ascendancies has eight Softcore and four Hardcore trees. These are ladder samples with no individual ranks. The sample size is shown against a target of 100. SSF and unascended characters are excluded. Popularity describes the sample, not the strength of a passive.

The snapshot comes from the [PoB Redux build corpus](https://github.com/pobredux/corpus-public) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We extracted and aggregated passive allocations from the [pinned snapshot](https://github.com/pobredux/corpus-public/tree/9101af8bcaac60bc274d40bfe93375b76b92cb20/poe2/conquerors-of-wraeclast/2026-12-23). Only counts and source metadata are served. Each character contributes at most once to a node, across all weapon sets. Ascendancy nodes, class starts and other IDs outside the ordinary tree are excluded.

`getGraph(tree)` shares adjacency and the GGG ID lookup across class views. Snapshot format 2 stores counts for each passive, each adjacent pair and each pair of notable or keystone nodes. The class start is implicit for all characters. `getSample` maps those counts to one league and ascendancy. The importer counts two nodes as a pair when both appear in a character's allocation, including weapon sets. A pair alone cannot determine purchase order or whether the character used that particular edge.

Teal rings mark popular passives. Folded branches show the highest individual frequency. Turn off Simple view to see teal lines for adjacent pairs. The tooltip shows raw counts. The result reports how many selected nodes and adjacent pairs occur at least once, excluding the class start. Different characters can supply different pairs.

### How routes are scored

With the main skill blank, Custom keeps the original feature weights. A selected ascendancy uses `lib/ladder-planner.ts` and the following rules. It never uses the manually estimated per-node values in `bonuses.py`.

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
