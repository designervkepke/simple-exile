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

`getGraph(tree)` caches adjacency and the GGG ID lookup across class views. `getSample` maps one group to node counts. Teal rings show the fraction of that group taking a passive. Folded branches show their highest individual frequency. Build it scores routes by gain per point, using squared pick rates to favour consensus. With explicit features, only relevant nodes receive a smaller popularity bonus. Attribute travel nodes can connect paths, and keystones still require explicit selection.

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
