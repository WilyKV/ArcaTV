import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { FavoriteResponse } from '@arcatv/shared';

import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { PosterImage } from '../../components/ui/PosterImage.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { mediaAccent } from '../../lib/media/media-accent.js';
import { useFavorites } from './hooks/use-favorites.js';

function detailHref(favorite: FavoriteResponse): string {
  return favorite.mediaType === 'show' ? `/shows/${favorite.tmdbId}` : `/movies/${favorite.tmdbId}`;
}

function FavoriteCard({ favorite }: { readonly favorite: FavoriteResponse }): JSX.Element {
  const { t } = useTranslation();
  const accent = mediaAccent(favorite.mediaType);
  return (
    <a
      href={detailHref(favorite)}
      className="flex flex-col overflow-hidden rounded-md border border-slate-800 bg-slate-900/40 transition-colors hover:border-slate-600"
    >
      <span className={`h-1.5 w-full ${accent.band}`} aria-hidden="true" />
      <div className="flex flex-col gap-2 p-3">
        <PosterImage posterPath={favorite.posterPath} alt={favorite.title} />
        <span className={`w-fit rounded-full px-2 py-0.5 text-[11px] font-medium ${accent.chip}`}>
          {t(`media.type.${favorite.mediaType}`)}
        </span>
        <p className="text-sm font-medium text-slate-100">{favorite.title}</p>
      </div>
    </a>
  );
}

function FavoritesGrid({ items }: { readonly items: readonly FavoriteResponse[] }): JSX.Element {
  const { t } = useTranslation();

  if (items.length === 0) {
    return (
      <EmptyState
        title={t('favorites.emptyTitle')}
        description={t('favorites.emptyDescription')}
        action={<a href="/search">{t('favorites.emptyCta')}</a>}
      />
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {items.map((favorite) => (
        <FavoriteCard key={favorite.id} favorite={favorite} />
      ))}
    </div>
  );
}

export function FavoritesPage({
  mediaType = 'all',
  query = '',
}: { readonly mediaType?: 'all' | 'movie' | 'show'; readonly query?: string } = {}): JSX.Element {
  const { t } = useTranslation();
  const { data, isPending, isError } = useFavorites();
  const items = data?.items.filter((item) =>
    (mediaType === 'all' || mediaType === item.mediaType) &&
    item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  ) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-lg font-semibold text-slate-100">
        {t('favorites.title')}
        {data && <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-400">{items.length}</span>}
      </h2>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {!isPending && !isError && data !== undefined && (
        items.length === 0 && data.items.length > 0
          ? <p className="text-sm text-slate-400">{t('search.noResults')}</p>
          : <FavoritesGrid items={items} />
      )}
    </div>
  );
}
