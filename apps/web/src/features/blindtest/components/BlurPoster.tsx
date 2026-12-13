import type { JSX } from 'react';

import { posterUrl } from '../../../lib/media/poster.js';

export interface BlurPosterProps {
  readonly posterPath: string | null;
  /** Max blur radius in px (from the difficulty preset). */
  readonly maxBlurPx: number;
  /** 1 at round start (fully blurred) → 0 as time runs out (progressive reveal). */
  readonly fractionRemaining: number;
  /** When true, the poster is shown fully sharp regardless of the fraction. */
  readonly revealed: boolean;
  readonly alt: string;
}

/**
 * A poster that starts heavily blurred and sharpens as the round timer elapses
 * (progressive reveal), then snaps fully sharp on reveal. The title is never
 * exposed via the `alt` while hidden — the accessible label stays generic until
 * revealed so screen-reader users aren't handed the answer.
 */
export function BlurPoster({ posterPath, maxBlurPx, fractionRemaining, revealed, alt }: BlurPosterProps): JSX.Element {
  const src = posterUrl(posterPath, 'w500');
  const blurPx = revealed ? 0 : maxBlurPx * Math.max(0, Math.min(1, fractionRemaining));

  if (src === null) {
    return (
      <div
        role="img"
        aria-label={revealed ? alt : ''}
        className="flex aspect-[2/3] w-full items-center justify-center rounded-lg bg-slate-800 text-4xl text-slate-600"
      >
        <span aria-hidden="true">🎬</span>
      </div>
    );
  }

  // The blur is applied on an inner img inside an overflow-hidden frame so the
  // blurred edges never bleed outside the poster's rounded rectangle.
  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl bg-slate-900 shadow-2xl ring-1 ring-slate-800 ${
        revealed ? 'ring-emerald-500/40' : ''
      }`}
    >
      <img
        src={src}
        alt={revealed ? alt : ''}
        aria-hidden={revealed ? undefined : true}
        draggable={false}
        className="aspect-[2/3] w-full scale-105 object-cover transition-[filter] duration-300 ease-linear"
        style={{ filter: `blur(${String(blurPx)}px)` }}
      />
      {!revealed && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="text-5xl opacity-20" aria-hidden="true">
            ❓
          </span>
        </div>
      )}
    </div>
  );
}
