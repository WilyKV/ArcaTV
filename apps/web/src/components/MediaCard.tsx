import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { type MediaSearchResult } from '@arcatv/shared';

import { mediaAccent } from '../lib/media/media-accent.js';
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
 * the detail route, following the same one-big-link convention as
 * `LibraryCard`, including the media-type colour band (sky = série, amber =
 * film) so the type reads at a glance.
 */
export function MediaCard({ result }: MediaCardProps): JSX.Element {
  const { t } = useTranslation();
  const wireType = toWireMediaType(result.mediaType);
  const accent = mediaAccent(wireType);

  return (
    <a
      href={detailHref(result)}
      className="flex flex-col overflow-hidden rounded-md border border-slate-800 bg-slate-900/40 transition-colors hover:border-slate-600"
    >
      <span className={`h-1.5 w-full ${accent.band}`} aria-hidden="true" />
      <div className="flex flex-col gap-2 p-3">
        <PosterImage posterPath={result.posterPath} alt={result.title} />
        <div className="flex items-center gap-2">
          <span className={`w-fit rounded-full px-2 py-0.5 text-[11px] font-medium ${accent.chip}`}>
            {t(`media.type.${wireType}`)}
          </span>
          {result.year !== null && <span className="text-xs text-slate-400">{result.year}</span>}
        </div>
        <p className="text-sm font-medium text-slate-100">{result.title}</p>
      </div>
    </a>
  );
}
