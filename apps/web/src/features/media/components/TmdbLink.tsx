import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { tmdbPageUrl } from '../../../lib/media/tmdb-link.js';

/**
 * A small outbound link to the title's page on TMDB, for the full details ArcaTV
 * doesn't surface itself. Opens in a new tab (external site).
 */
export function TmdbLink({ mediaType, tmdbId }: { readonly mediaType: 'show' | 'movie'; readonly tmdbId: number }): JSX.Element {
  const { t } = useTranslation();

  return (
    <a
      href={tmdbPageUrl(mediaType, tmdbId)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex w-fit items-center gap-1 text-xs font-medium text-sky-400 transition-colors hover:text-sky-300"
    >
      {t('media.tmdbDetails')}
      <span aria-hidden="true">↗</span>
    </a>
  );
}
