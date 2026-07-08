import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { MediaType, type MediaSearchResult } from '@bingelog/shared';

import { toWireMediaType } from '../lib/media/media-type.js';
import { PosterImage } from './ui/PosterImage.js';

export interface MediaCardProps {
  readonly result: MediaSearchResult;
}

function detailHref(result: MediaSearchResult): string {
  return `/${toWireMediaType(result.mediaType)}s/${result.tmdbId}`;
}

/**
 * A single catalog search result. The whole card is one accessible link to
 * the (not-yet-existing, T4b) detail route, following the same
 * one-big-link convention as `LibraryCard`.
 */
export function MediaCard({ result }: MediaCardProps): JSX.Element {
  const { t } = useTranslation();
  const typeLabel = t(result.mediaType === MediaType.SHOW ? 'media.type.show' : 'media.type.movie');

  return (
    <a
      href={detailHref(result)}
      className="flex flex-col gap-2 rounded-md border border-slate-800 bg-slate-900/40 p-3 transition-colors hover:border-slate-600"
    >
      <PosterImage posterPath={result.posterPath} alt={result.title} />
      <p className="text-sm font-medium text-slate-100">{result.title}</p>
      <div className="flex items-center gap-2">
        <span className="w-fit rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">{typeLabel}</span>
        {result.year !== null && <span className="text-xs text-slate-400">{result.year}</span>}
      </div>
    </a>
  );
}
