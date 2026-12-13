import { useParams } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { MovieFiche } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { ExpandableOverview } from './components/ExpandableOverview.js';
import { MediaActionBar } from './components/MediaActionBar.js';
import { MediaFicheHeader } from './components/MediaFicheHeader.js';
import { TmdbLink } from './components/TmdbLink.js';
import { CommentSection } from '../comments/components/CommentSection.js';
import { AddToListButton } from '../lists/components/AddToListButton.js';
import { RatingWidget } from '../ratings/components/RatingWidget.js';
import { ApiError } from '../../lib/api/errors.js';
import { useTrackedItemByTmdb } from '../tracking/hooks/use-tracked-item.js';
import { WhereToWatch } from './components/WhereToWatch.js';
import { useAddTrackedItem } from './hooks/use-add-tracked-item.js';
import { useMovie } from './hooks/use-movie.js';
import { useWatchProviders } from './hooks/use-watch-providers.js';

function errorMessageKey(error: Error | null): string {
  return error instanceof ApiError && error.code === 'MEDIA_NOT_FOUND'
    ? 'media.notFound'
    : 'errors.generic';
}

function yearFromDate(date: string | null): string | null {
  return date === null ? null : date.slice(0, 4);
}

function AddToLibraryButton({ tmdbId }: { readonly tmdbId: number }): JSX.Element {
  const { t } = useTranslation();
  const mutation = useAddTrackedItem();

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        isLoading={mutation.isPending}
        onClick={() => mutation.mutate({ tmdbId, mediaType: 'movie' })}
      >
        {t('media.addToLibrary')}
      </Button>
      {mutation.isSuccess && (
        <p role="status" aria-label={t('media.addedToLibrary')}>
          {t('media.addedToLibrary')}
        </p>
      )}
      {mutation.isError && <ErrorBanner message={t('errors.generic')} />}
    </div>
  );
}

function InLibraryIndicator(): JSX.Element {
  const { t } = useTranslation();

  return <p className="text-sm text-slate-400">{t('tracking.inLibrary')}</p>;
}

function MovieDetails({
  movie,
  tmdbId,
  isTracked,
}: {
  readonly movie: MovieFiche;
  readonly tmdbId: number;
  readonly isTracked: boolean;
}): JSX.Element {
  return (
    <MediaFicheHeader posterPath={movie.posterPath} title={movie.title} year={yearFromDate(movie.releaseDate)}>
      <MediaActionBar tmdbId={tmdbId} mediaType="movie" />
      <ExpandableOverview text={movie.overview} />
      <RatingWidget targetType="movie" tmdbId={tmdbId} />
      <AddToListButton tmdbId={tmdbId} mediaType="movie" />
      {isTracked ? <InLibraryIndicator /> : <AddToLibraryButton tmdbId={tmdbId} />}
      <TmdbLink mediaType="movie" tmdbId={tmdbId} />
    </MediaFicheHeader>
  );
}

export function MovieFichePage(): JSX.Element {
  const { t } = useTranslation();
  const params = useParams({ strict: false });
  const tmdbId = Number(params.tmdbId);
  const { data, isPending, isError, error } = useMovie(tmdbId);
  const tracked = useTrackedItemByTmdb(tmdbId, 'movie').data ?? null;
  const isTracked = tracked !== null;
  const watchProviders = useWatchProviders('movie', tmdbId);

  return (
    <div className="flex flex-col gap-6">
      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t(errorMessageKey(error))} />}
      {!isPending && !isError && data !== undefined && (
        <>
          <MovieDetails movie={data.movie} tmdbId={tmdbId} isTracked={isTracked} />
          <WhereToWatch
            data={watchProviders.data}
            isPending={watchProviders.isPending}
            isError={watchProviders.isError}
          />
          <CommentSection mediaType="movie" tmdbId={tmdbId} />
        </>
      )}
      <footer className="text-xs text-slate-500">{t('media.tmdbAttribution')}</footer>
    </div>
  );
}
