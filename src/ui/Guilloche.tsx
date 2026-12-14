import { memo } from 'react';

/**
 * A guilloché rosette — the engraved line pattern of banknotes and share
 * certificates — generated from a hypotrochoid. Purely decorative.
 */
function rosette(cx: number, cy: number, R: number, r: number, d: number, steps = 900): string {
  const points: string[] = [];
  const turns = r / gcd(R, r);
  for (let i = 0; i <= steps; i += 1) {
    const t = (i / steps) * Math.PI * 2 * turns;
    const x = cx + (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
    const y = cy + (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `M${points.join('L')}`;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export const Guilloche = memo(function Guilloche({ className }: { className?: string }) {
  const paths = [
    rosette(200, 200, 150, 42, 70),
    rosette(200, 200, 150, 42, 58),
    rosette(200, 200, 120, 36, 52),
    rosette(200, 200, 90, 27, 40),
  ];
  return (
    <svg className={className} viewBox="0 0 400 400" aria-hidden="true" focusable="false">
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="var(--guilloche)" strokeWidth={0.9} />
      ))}
    </svg>
  );
});
