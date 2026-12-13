import type { JSX } from 'react';

export interface ProgressBarProps {
  readonly value: number;
  readonly max: number;
  readonly label?: string;
}

/**
 * Accessible progress bar. Determinate when `max > 0` (exposes
 * aria-valuenow/aria-valuemax and a fill width in %), indeterminate when
 * `max <= 0` (no aria-valuenow, flagged with data-indeterminate="true" for
 * the pulse animation, and never dividing by zero).
 */
export function ProgressBar({ value, max, label }: ProgressBarProps): JSX.Element {
  const indeterminate = max <= 0;
  const percent = indeterminate ? 0 : Math.min(100, Math.max(0, (value / max) * 100));

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuenow={indeterminate ? undefined : value}
      aria-valuemax={indeterminate ? undefined : max}
      data-indeterminate={indeterminate ? 'true' : 'false'}
      className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
    >
      <div
        className={`h-full rounded-full bg-sky-500 transition-[width] ${indeterminate ? 'w-1/3 animate-pulse' : ''}`}
        style={indeterminate ? undefined : { width: `${percent}%` }}
      />
    </div>
  );
}
