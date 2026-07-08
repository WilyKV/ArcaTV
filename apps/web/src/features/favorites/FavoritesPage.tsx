import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { FavoriteResponse } from '@bingelog/shared';

import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { PosterImage } from '../../components/ui/PosterImage.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useFavorites } from './hooks/use-favorites.js';

function detailHref(favorite: FavoriteResponse): string {
  return favorite.mediaType === 'show' ? `/shows/${favorite.tmdbId}` : `/movies/${favorite.tmdbId}`;
}

function FavoriteCard({ favorite }: { readonly favorite: FavoriteResponse }): JSX.Element {
  return (
    <a
      href={detailHref(favorite)}
      className="flex flex-col gap-2 rounded-md border border-slate-800 bg-slate-900/40 p-3 transition-colors hover:border-slate-600"
    >
      <PosterImage posterPath={favorite.posterPath} alt={favorite.title} />
      <p className="text-sm font-medium text-slate-100">{favorite.title}</p>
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

export function FavoritesPage(): JSX.Element {
  const { t } = useTranslation();
  const { data, isPending, isError } = useFavorites();

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold text-slate-100">{t('favorites.title')}</h1>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {!isPending && !isError && data !== undefined && <FavoritesGrid items={data.items} />}
    </div>
  );
}
