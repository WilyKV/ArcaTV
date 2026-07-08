import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { useAddFavorite, useFavoriteByTmdb, useRemoveFavorite } from '../hooks/use-favorites.js';

export interface FavoriteButtonProps {
  readonly tmdbId: number;
  readonly mediaType: 'show' | 'movie';
}

/**
 * Autonomous heart/toggle button: derives its own favorited state from
 * `useFavoriteByTmdb` and wires clicks to `useAddFavorite`/`useRemoveFavorite`
 * — callers only ever pass `{ tmdbId, mediaType }`.
 */
export function FavoriteButton({ tmdbId, mediaType }: FavoriteButtonProps): JSX.Element {
  const { t } = useTranslation();
  const favorite = useFavoriteByTmdb(tmdbId);
  const addFavorite = useAddFavorite();
  const removeFavorite = useRemoveFavorite();

  const isFavorite = favorite.data !== null && favorite.data !== undefined;
  const isBusy = addFavorite.isPending || removeFavorite.isPending;

  function handleClick(): void {
    if (favorite.data !== null && favorite.data !== undefined) {
      removeFavorite.mutate(favorite.data.id);
    } else {
      addFavorite.mutate({ tmdbId, mediaType });
    }
  }

  return (
    <button
      type="button"
      aria-pressed={isFavorite}
      aria-busy={isBusy}
      disabled={isBusy}
      onClick={handleClick}
      className="inline-flex items-center justify-center rounded-full border border-slate-700 px-3 py-1.5 text-sm text-slate-200 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {isFavorite ? t('favorites.remove') : t('favorites.add')}
    </button>
  );
}
