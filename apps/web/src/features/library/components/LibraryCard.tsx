import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { LibraryItem } from '@arcatv/shared';

import { PosterImage } from '../../../components/ui/PosterImage.js';
import { mediaAccent } from '../../../lib/media/media-accent.js';

export interface LibraryCardProps {
  readonly item: LibraryItem;
}

function detailHref(item: LibraryItem): string {
  return item.mediaType === 'show' ? `/shows/${item.tmdbId}` : `/movies/${item.tmdbId}`;
}

/**
 * A single tracked item in the library grid. The whole card is one
 * accessible link to the detail screen (`/shows/:tmdbId` or
 * `/movies/:tmdbId`); a show also shows its watch progress, a movie never
 * does (InitialPrompt.md: movies have no completion percentage).
 */
export function LibraryCard({ item }: LibraryCardProps): JSX.Element {
  const { t } = useTranslation();
  const accent = mediaAccent(item.mediaType);

  return (
    <a
      href={detailHref(item)}
      className="flex flex-col overflow-hidden rounded-md border border-slate-800 bg-slate-900/40 transition-colors hover:border-slate-600"
    >
      {/* Colour band: sky = série, amber = film — the media type at a glance. */}
      <span className={`h-1.5 w-full ${accent.band}`} aria-hidden="true" />
      <div className="flex flex-col gap-2 p-3">
        <PosterImage posterPath={item.posterPath} alt={item.title} />
        <div className="flex items-center gap-2">
          <span className={`w-fit rounded-full px-2 py-0.5 text-[11px] font-medium ${accent.chip}`}>
            {t(`media.type.${item.mediaType}`)}
          </span>
        </div>
        <p className="text-sm font-medium text-slate-100">{item.title}</p>
        <div className="flex items-center gap-2">
          <span className="w-fit rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
            {t(`tracking.status.${item.effectiveStatus}`)}
          </span>
          {item.rating !== null && (
            <span data-testid="library-card-rating" className="text-xs text-amber-400">
              ★ {item.rating}
            </span>
          )}
        </div>
      {item.progress.mediaType === 'show' && (
        <div className="flex items-center gap-2">
          <div
            role="progressbar"
            aria-valuenow={item.progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800"
          >
            <div className="h-full rounded-full bg-sky-500" style={{ width: `${item.progress.percent}%` }} />
          </div>
          <span className="text-xs text-slate-400">{item.progress.percent}%</span>
        </div>
        )}
      </div>
    </a>
  );
}
