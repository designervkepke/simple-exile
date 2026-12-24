# Simple Exile

A passive tree for people just starting out in Path of Exile 2: https://simpleexile.mroya.dev

- The whole tree is folded into named branches with plain explanations.
- Say what you want your character to be good at, and it builds a tree that fits your points.
- Pick your ascendancy: nodes its players take more often weigh more in the build.
- Click a node to make the build include it, double-click to ban it. The tree rebuilds around your marks.
- Skill order shows which node to take next.
- Use in game downloads the tree as a file for the game's Build Planner.

## Run it

```
npm install
npm run dev
```

After a game patch, `npm run data` downloads the tree again (needs Python and Pillow).

Node weights for each ascendancy are in `public/tree/ascendancies.json`, made by `scripts/ascendancies.py` from `scripts/usage.json`: how often players take each node. It is a one-time snapshot of the [poe.ninja](https://poe.ninja/poe2/builds) passive heatmaps (Conquerors of Wraeclast, 2026-12-24). Without the snapshot, weights come from the ascendancy's own nodes.

Tree data and images come from the official [poe2-skilltree-export](https://github.com/grindinggear/poe2-skilltree-export) and belong to Grinding Gear Games.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
