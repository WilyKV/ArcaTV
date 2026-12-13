import type { JSX } from 'react';

export interface BarDatum {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  /** Optional accessible/tooltip text (e.g. "12 h"). Defaults to the value. */
  readonly title?: string;
}

/**
 * Minimal dependency-free vertical bar chart (CSS heights, normalized to the
 * max). Used for the Stats page's hours/episodes-over-time series — kept
 * lightweight to avoid a charting library in the bundle. Reduced-motion safe
 * (no animation). An empty/all-zero series renders flat baselines.
 */
export function BarChart({ data, barClassName = 'bg-sky-500' }: { readonly data: readonly BarDatum[]; readonly barClassName?: string }): JSX.Element {
  const max = data.reduce((m, d) => Math.max(m, d.value), 0);

  return (
    <div className="flex h-32 items-end gap-1" role="img" aria-label={data.map((d) => `${d.label}: ${d.title ?? String(d.value)}`).join(', ')}>
      {data.map((d) => {
        const heightPercent = max > 0 ? Math.round((d.value / max) * 100) : 0;
        return (
          <div key={d.key} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${d.label} · ${d.title ?? String(d.value)}`}>
            <div className="flex w-full flex-1 items-end">
              <div
                className={`w-full rounded-t ${d.value > 0 ? barClassName : 'bg-slate-800'}`}
                style={{ height: `${String(Math.max(heightPercent, d.value > 0 ? 4 : 2))}%` }}
              />
            </div>
            <span className="w-full truncate text-center text-[10px] leading-none text-slate-500">{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}
