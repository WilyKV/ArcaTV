import { TrackStatus, type FavoriteResponse, type LibraryItem } from '@bingelog/shared';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { MediaCarousel, type MediaCarouselItem } from '../../components/ui/MediaCarousel.js';
import { PosterImage } from '../../components/ui/PosterImage.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useFavorites } from '../favorites/hooks/use-favorites.js';
import { useLibrary } from '../library/hooks/use-library.js';

function showProgressPercent(show: LibraryItem): number | null {
  return show.progress.mediaType === 'show' ? show.progress.percent : null;
}

function toShowCarouselItem(show: LibraryItem): MediaCarouselItem {
  return {
    key: show.trackedItemId,
    href: `/shows/${show.tmdbId}`,
    title: show.title,
    posterPath: show.posterPath,
    progressPercent: showProgressPercent(show),
  };
}

function toMovieCarouselItem(movie: LibraryItem): MediaCarouselItem {
  return {
    key: movie.trackedItemId,
    href: `/movies/${movie.tmdbId}`,
    title: movie.title,
    posterPath: movie.posterPath,
  };
}

function favoriteHref(favorite: FavoriteResponse): string {
  return favorite.mediaType === 'show' ? `/shows/${favorite.tmdbId}` : `/movies/${favorite.tmdbId}`;
}

function toFavoriteCarouselItem(favorite: FavoriteResponse): MediaCarouselItem {
  return {
    key: favorite.id,
    href: favoriteHref(favorite),
    title: favorite.title,
    posterPath: favorite.posterPath,
  };
}

function HeroBanner({ show }: { readonly show: LibraryItem }): JSX.Element {
  const percent = showProgressPercent(show) ?? 0;

  return (
    <a href={`/shows/${show.tmdbId}`} className="flex items-center gap-4 rounded-lg border border-slate-800 bg-slate-900/60 p-4">
      <div className="w-24 shrink-0">
        <PosterImage posterPath={show.posterPath} alt={show.title} />
      </div>
      <div className="flex flex-1 flex-col gap-2">
        <p className="text-lg font-semibold text-slate-100">{show.title}</p>
        <div
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-800"
        >
          <div className="h-full rounded-full bg-sky-500" style={{ width: `${percent}%` }} />
        </div>
      </div>
    </a>
  );
}

function EmptyHome(): JSX.Element {
  const { t } = useTranslation();

  return (
    <EmptyState
      title={t('home.emptyTitle')}
      description={t('home.emptyDescription')}
      action={
        <div className="flex gap-3">
          <a href="/import" className="text-sky-400">
            {t('nav.import')}
          </a>
          <a href="/search" className="text-sky-400">
            {t('nav.search')}
          </a>
        </div>
      }
    />
  );
}

/**
 * Home "Séance" screen: a hero for the show currently being watched (if
 * any), followed by three carousels (shows, favorite shows/movies, movies).
 * Replaced by a single `EmptyState` when the library and favorites are both
 * entirely empty.
 */
export function HomePage(): JSX.Element {
  const { t } = useTranslation();
  const showsQuery = useLibrary({ mediaType: 'show' });
  const moviesQuery = useLibrary({ mediaType: 'movie' });
  const favoritesQuery = useFavorites();

  if (showsQuery.isPending || moviesQuery.isPending || favoritesQuery.isPending) {
    return <Spinner />;
  }

  if (showsQuery.isError || moviesQuery.isError || favoritesQuery.isError) {
    return <ErrorBanner message={t('errors.generic')} />;
  }

  const shows = showsQuery.data?.items ?? [];
  const movies = moviesQuery.data?.items ?? [];
  const favorites = favoritesQuery.data?.items ?? [];

  if (shows.length === 0 && movies.length === 0 && favorites.length === 0) {
    return <EmptyHome />;
  }

  const heroShow = shows.find((show) => show.effectiveStatus === TrackStatus.WATCHING);

  return (
    <div className="flex flex-col gap-8">
      {heroShow !== undefined && <HeroBanner show={heroShow} />}
      <MediaCarousel
        title={t('home.shows')}
        items={shows.map(toShowCarouselItem)}
        seeMoreHref="/library"
        seeMoreLabel={t('home.seeMore')}
      />
      <MediaCarousel
        title={t('home.favoriteShows')}
        items={favorites.map(toFavoriteCarouselItem)}
        seeMoreHref="/favorites"
        seeMoreLabel={t('home.seeMore')}
      />
      <MediaCarousel
        title={t('home.movies')}
        items={movies.map(toMovieCarouselItem)}
        seeMoreHref="/library"
        seeMoreLabel={t('home.seeMore')}
      />
    </div>
  );
}
