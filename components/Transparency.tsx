import type { CSSProperties } from 'react';

/** How much nodes outside the build, filter and search are dimmed. We store brightness and show transparency */
export default function Transparency({ className, light, onLight }: { className: string; /** brightness in percent, from 10 to 100 */ light: number; onLight: (percent: number) => void }) {
  const value = 100 - light;
  return (
    <label className={className}>
      <span>Nodes Transparency<output>{value}%</output></span>
      <input type="range" min={0} max={90} step={5} style={{ '--at': value / 90 } as CSSProperties} value={value} aria-valuetext={`${value}%`} onChange={e => onLight(100 - Number(e.target.value))} />
    </label>
  );
}
