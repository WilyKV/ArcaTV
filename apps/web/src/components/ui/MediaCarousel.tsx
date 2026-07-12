import type { JSX } from 'react';

import { PosterImage } from './PosterImage.js';

export interface MediaCarouselItem {
  readonly key: string;
  readonly href: string;
  readonly title: string;
  readonly posterPath: string | null;
  readonly progressPercent?: number | null;
}

export interface MediaCarouselProps {
  readonly title: string;
  readonly items: readonly MediaCarouselItem[];
  readonly seeMoreHref?: string;
  readonly seeMoreLabel?: string;
}

function MediaCarouselItemCard({ item }: { readonly item: MediaCarouselItem }): JSX.Element {
  return (
    <a href={item.href} className="flex w-28 shrink-0 flex-col gap-1">
      <PosterImage posterPath={item.posterPath} alt={item.title} />
      <p className="text-sm font-medium text-slate-100">{item.title}</p>
      {typeof item.progressPercent === 'number' && (
        <div className="flex items-center gap-2">
          <div
            role="progressbar"
            aria-valuenow={item.progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800"
          >
            <div className="h-full rounded-full bg-sky-500" style={{ width: `${item.progressPercent}%` }} />
          </div>
          <span className="text-xs text-slate-400">{item.progressPercent}%</span>
        </div>
      )}
    </a>
  );
}

/**
 * A horizontally scrollable row of media posters under a section title, with
 * an optional "see more" link. Purely presentational: labels are provided
 * pre-translated by the caller.
 */
export function MediaCarousel({ title, items, seeMoreHref, seeMoreLabel }: MediaCarouselProps): JSX.Element {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-100">{title}</h2>
        {seeMoreHref !== undefined && (
          <a href={seeMoreHref} aria-label={seeMoreLabel ?? title} className="text-sm text-sky-400">
            {seeMoreLabel ?? title}
          </a>
        )}
      </div>
      <div role="list" className="flex gap-3 overflow-x-auto pb-2">
        {items.map((item) => (
          <div key={item.key} role="listitem">
            <MediaCarouselItemCard item={item} />
          </div>
        ))}
      </div>
    </section>
  );
}
