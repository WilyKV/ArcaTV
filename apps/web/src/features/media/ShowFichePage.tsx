import { useParams } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { NextEpisodeSummary, ShowAggregate, ShowEpisodesViewResponse, ShowSeasonAggregate } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { PosterImage } from '../../components/ui/PosterImage.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { MediaActionBar } from './components/MediaActionBar.js';
import { AddToListButton } from '../lists/components/AddToListButton.js';
import { RatingWidget } from '../ratings/components/RatingWidget.js';
import { ApiError } from '../../lib/api/errors.js';
import { useMarkEpisodeWatched } from '../tracking/hooks/use-mark-episode-watched.js';
import { useMarkSeasonWatched } from '../tracking/hooks/use-mark-season-watched.js';
import { useNextEpisode } from '../tracking/hooks/use-next-episode.js';
import { useProgress } from '../tracking/hooks/use-progress.js';
import { useShowEpisodesView } from '../tracking/hooks/use-show-episodes-view.js';
import { useTrackedItemByTmdb } from '../tracking/hooks/use-tracked-item.js';
import { useUnmarkEpisodeWatched } from '../tracking/hooks/use-unmark-episode-watched.js';
import { NextEpisodePanel } from './components/NextEpisodePanel.js';
import { SeasonsAccordion } from './components/SeasonsAccordion.js';
import { WhereToWatch } from './components/WhereToWatch.js';
import { useAddTrackedItem } from './hooks/use-add-tracked-item.js';
import { useShow } from './hooks/use-show.js';
import { useWatchProviders } from './hooks/use-watch-providers.js';

function errorMessageKey(error: Error | null): string {
  return error instanceof ApiError && error.code === 'MEDIA_NOT_FOUND'
    ? 'media.notFound'
    : 'errors.generic';
}

function yearFromDate(date: string | null): string | null {
  return date === null ? null : date.slice(0, 4);
}

function SeasonList({
  seasons,
}: {
  readonly seasons: readonly ShowSeasonAggregate[];
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <ul className="flex flex-col gap-2">
      {seasons.map((season) => (
        <li
          key={season.season.seasonNumber}
          className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-900/40 px-3 py-2"
        >
          <span className="text-sm font-medium text-slate-100">
            {t('media.season', { number: season.season.seasonNumber })}
          </span>
          <span className="text-xs text-slate-400">
            {t('media.episodesCount', { count: season.episodes.length })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function AddToLibraryButton({ tmdbId }: { readonly tmdbId: number }): JSX.Element {
  const { t } = useTranslation();
  const mutation = useAddTrackedItem();

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        isLoading={mutation.isPending}
        onClick={() => mutation.mutate({ tmdbId, mediaType: 'show' })}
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

function ProgressBar({ percent }: { readonly percent: number }): JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800"
      >
        <div className="h-full rounded-full bg-sky-500" style={{ width: `${percent}%` }} />
      </div>
      <span className="text-xs text-slate-400">{percent}%</span>
    </div>
  );
}

interface TrackingSectionProps {
  readonly percent: number | null;
  readonly nextEpisode: NextEpisodeSummary | null;
  readonly isMarkingEpisode: boolean;
  readonly onMarkEpisodeWatched: (episodeId: string) => void;
  readonly onMarkSeasonWatched: (seasonNumber: number) => void;
  readonly episodesViewSeasons: ShowEpisodesViewResponse['seasons'] | undefined;
  readonly onToggleEpisodeWatched: (episodeId: string, nextWatched: boolean) => void;
  readonly posterPath: string | null;
}

function TrackingSection({
  percent,
  nextEpisode,
  isMarkingEpisode,
  onMarkEpisodeWatched,
  onMarkSeasonWatched,
  episodesViewSeasons,
  onToggleEpisodeWatched,
  posterPath,
}: TrackingSectionProps): JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      {percent !== null && <ProgressBar percent={percent} />}
      <NextEpisodePanel
        nextEpisode={nextEpisode}
        isMarking={isMarkingEpisode}
        onMarkWatched={onMarkEpisodeWatched}
      />
      {episodesViewSeasons !== undefined && (
        <SeasonsAccordion
          seasons={episodesViewSeasons}
          onToggleEpisodeWatched={onToggleEpisodeWatched}
          onMarkSeasonWatched={onMarkSeasonWatched}
          posterPath={posterPath}
        />
      )}
    </div>
  );
}

function ShowDetails({
  show,
  tmdbId,
  isTracked,
}: {
  readonly show: ShowAggregate['show'];
  readonly tmdbId: number;
  readonly isTracked: boolean;
}): JSX.Element {
  const year = yearFromDate(show.firstAirDate);

  return (
    <header className="flex flex-col gap-6 sm:flex-row">
      <div className="w-40 shrink-0 self-center sm:w-48 sm:self-start">
        <PosterImage posterPath={show.posterPath} alt={show.title} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h1 className="min-w-0 break-words text-2xl font-semibold text-slate-100">{show.title}</h1>
        {year !== null && <span className="text-sm text-slate-400">{year}</span>}
        <MediaActionBar tmdbId={tmdbId} mediaType="show" />
        <p className="text-sm text-slate-300">{show.overview}</p>
        <RatingWidget targetType="show" tmdbId={tmdbId} />
        <AddToListButton tmdbId={tmdbId} mediaType="show" />
        {!isTracked && <AddToLibraryButton tmdbId={tmdbId} />}
      </div>
    </header>
  );
}

export function ShowFichePage(): JSX.Element {
  const { t } = useTranslation();
  const params = useParams({ strict: false });
  const tmdbId = Number(params.tmdbId);
  const { data, isPending, isError, error } = useShow(tmdbId);

  // Rules of Hooks: every hook below is called unconditionally, on every
  // render, regardless of whether the item turns out to be tracked. Only the
  // `enabled` option (and what gets rendered) varies with `isTracked`.
  const tracked = useTrackedItemByTmdb(tmdbId).data ?? null;
  const trackedItemId = tracked?.trackedItemId ?? '';
  const isTracked = tracked !== null;
  const progress = useProgress(trackedItemId, { enabled: isTracked });
  const next = useNextEpisode(trackedItemId, { enabled: isTracked });
  const markEpisode = useMarkEpisodeWatched(trackedItemId);
  const markSeason = useMarkSeasonWatched(trackedItemId);
  const unmarkEpisode = useUnmarkEpisodeWatched(trackedItemId);
  const episodesView = useShowEpisodesView(tracked?.trackedItemId);
  const watchProviders = useWatchProviders('show', tmdbId);

  // Defensive guard: useProgress is expected to resolve show-shaped data for
  // a show's TrackedItem. If it unexpectedly resolves movie-shaped data
  // (data desync), neither the overall percent bar nor the episodes
  // accordion (which both assume a show) are rendered.
  const isShowProgressShape = progress.data === undefined || progress.data.mediaType === 'show';
  const showPercent = progress.data?.mediaType === 'show' ? progress.data.percent : null;
  const episodesViewSeasons = isShowProgressShape ? episodesView.data?.seasons : undefined;

  return (
    <div className="flex flex-col gap-6">
      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t(errorMessageKey(error))} />}
      {!isPending && !isError && data !== undefined && (
        <>
          <ShowDetails show={data.show} tmdbId={tmdbId} isTracked={isTracked} />
          {isTracked && (
            <TrackingSection
              percent={showPercent}
              nextEpisode={next.data?.episode ?? null}
              isMarkingEpisode={markEpisode.isPending}
              onMarkEpisodeWatched={(episodeId) => markEpisode.mutate({ episodeId })}
              onMarkSeasonWatched={(seasonNumber) => markSeason.mutate(seasonNumber)}
              episodesViewSeasons={episodesViewSeasons}
              onToggleEpisodeWatched={(episodeId, nextWatched) =>
                nextWatched ? markEpisode.mutate({ episodeId }) : unmarkEpisode.mutate(episodeId)
              }
              posterPath={data.show.posterPath}
            />
          )}
          {!isTracked && <SeasonList seasons={data.seasons} />}
          <WhereToWatch
            data={watchProviders.data}
            isPending={watchProviders.isPending}
            isError={watchProviders.isError}
          />
        </>
      )}
      <footer className="text-xs text-slate-500">{t('media.tmdbAttribution')}</footer>
    </div>
  );
}
