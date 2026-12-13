import type { JSX } from 'react';

export interface CountdownRingProps {
  readonly msRemaining: number;
  readonly fractionRemaining: number;
  readonly size?: number;
}

/**
 * Circular countdown for a blind-test round (same SVG idiom as the gamification
 * LevelRing). The arc depletes with the remaining time and turns amber then red
 * in the final seconds, and the centre shows whole seconds left.
 */
export function CountdownRing({ msRemaining, fractionRemaining, size = 88 }: CountdownRingProps): JSX.Element {
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = Math.max(0, Math.min(1, fractionRemaining)) * circumference;
  const seconds = Math.ceil(Math.max(0, msRemaining) / 1000);
  const isLow = fractionRemaining <= 0.2;
  const color = isLow ? '#f87171' : fractionRemaining <= 0.5 ? '#fbbf24' : '#38bdf8';

  return (
    <div className={`relative shrink-0 ${isLow ? 'animate-pulse' : ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${String(size)} ${String(size)}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#1e293b" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${String(filled)} ${String(circumference)}`}
          className="transition-[stroke-dasharray] duration-200 ease-linear"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-2xl font-bold tabular-nums text-slate-50" style={{ color }}>
          {seconds}
        </span>
        <span className="text-[10px] uppercase tracking-wide text-slate-500">sec</span>
      </div>
    </div>
  );
}
