import { useState } from 'react';
import type { Ascendancy } from '@/lib/ascendancies';
import type { Build } from '@/lib/build';
import { toGameFile } from '@/lib/export-build';
import type { TreeData } from '@/lib/tree-types';
import Hint from './Hint';
import styles from './UseInGame.module.css';

/** Downloads the build as a file that the game's own Build Planner opens */
export default function UseInGame({ className, tree, build, order, name, ascendancy }: { className: string; tree: TreeData; build: Build; order: number[]; /** class */ name: string; ascendancy: Ascendancy | undefined }) {
  /** which build was downloaded: the note disappears after any change */
  const [saved, setSaved] = useState<{ build: Build; filename: string } | null>(null);
  if (!build.taken.size) return null;

  function save() {
    const { filename, text } = toGameFile(tree, build, order, name, ascendancy);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setSaved({ build, filename });
  }

  return (
    <div className={className}>
      <div className={styles.row}>
        <button type="button" className={styles.button} onClick={save}>Use in game</button>
        <Hint title="Use this tree in the game">
          <p>Path of Exile 2 can load a build from a file and show it on your passive tree. You still spend the points yourself.</p>
          <ol>
            <li>Press Use in game to download the file.</li>
            <li>Move it to Documents\My Games\Path of Exile 2\BuildPlanner, or upload it at <a href="https://pathofexile2.com/my-account/builds" target="_blank" rel="noreferrer">pathofexile2.com</a>.</li>
            <li>In the game, open the passive tree and pick the build in Build Planner.</li>
          </ol>
          <p>This feature of the game is still experimental.</p>
        </Hint>
      </div>
      <p className={styles.note} role="status">{saved?.build === build && <>Downloaded <b>{saved.filename}</b>. Move it to Documents\My Games\Path of Exile 2\BuildPlanner.</>}</p>
    </div>
  );
}
