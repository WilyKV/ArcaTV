import { useLocation, useParams } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ShowAggregate } from '@arcatv/shared';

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
import { useNextEpisode } from '../tracking/hooks/use-next-episode.js';
import { useProgress } from '../tracking/hooks/use-progress.js';
import { useShowEpisodesByTmdb } from '../tracking/hooks/use-show-episodes-by-tmdb.js';
import { useShowWatchActions } from '../tracking/hooks/use-show-watch-actions.js';
import { useTrackedItemByTmdb } from '../tracking/hooks/use-tracked-item.js';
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

function ShowDetails({
  show,
  tmdbId,
  isTracked,
}: {
  readonly show: ShowAggregate['show'];
  readonly tmdbId: number;
  readonly isTracked: boolean;
}): JSX.Element {
  return (
    <MediaFicheHeader posterPath={show.posterPath} title={show.title} year={yearFromDate(show.firstAirDate)}>
      <MediaActionBar tmdbId={tmdbId} mediaType="show" />
      <ExpandableOverview text={show.overview} />
      <RatingWidget targetType="show" tmdbId={tmdbId} />
      <AddToListButton tmdbId={tmdbId} mediaType="show" />
      {!isTracked && <AddToLibraryButton tmdbId={tmdbId} />}
      <TmdbLink mediaType="show" tmdbId={tmdbId} />
    </MediaFicheHeader>
  );
}

export function ShowFichePage(): JSX.Element {
  const { t } = useTranslation();
  const params = useParams({ strict: false });
  const hash = useLocation({ select: (location) => location.hash });
  const seasonMatch = /^#?season-(\d+)$/.exec(hash);
  const linkedSeason = seasonMatch ? Number(seasonMatch[1]) : undefined;
  const tmdbId = Number(params.tmdbId);
  const { data, isPending, isError, error } = useShow(tmdbId);

  // Rules of Hooks: every hook below is called unconditionally, on every
  // render. Only the `enabled` option (and what gets rendered) varies with
  // `isTracked`. The seasons/episodes accordion is driven by the by-tmdb
  // episodes view, so it works whether or not the show is tracked.
  const tracked = useTrackedItemByTmdb(tmdbId, 'show').data ?? null;
  const trackedItemId = tracked?.trackedItemId ?? '';
  const isTracked = tracked !== null;
  const progress = useProgress(trackedItemId, { enabled: isTracked });
  const next = useNextEpisode(trackedItemId, { enabled: isTracked });
  const episodes = useShowEpisodesByTmdb(tmdbId);
  const watchActions = useShowWatchActions(tmdbId, tracked);
  const watchProviders = useWatchProviders('show', tmdbId);

  const showPercent = progress.data?.mediaType === 'show' ? progress.data.percent : null;
  const seasons = episodes.data?.seasons ?? [];

  return (
    <div className="flex flex-col gap-6">
      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t(errorMessageKey(error))} />}
      {!isPending && !isError && data !== undefined && (
        <>
          <ShowDetails show={data.show} tmdbId={tmdbId} isTracked={isTracked} />
          {isTracked && showPercent !== null && <ProgressBar percent={showPercent} />}
          {isTracked && (
            <NextEpisodePanel
              nextEpisode={next.data?.episode ?? null}
              isMarking={watchActions.isBusy}
              onMarkWatched={(episodeId) => watchActions.toggleEpisode(episodeId, true)}
            />
          )}
          {watchActions.preferenceError && <ErrorBanner message={t('errors.generic')} />}
          {seasons.length > 0 && (
            <SeasonsAccordion
              key={`${tmdbId}:${linkedSeason ?? ''}`}
              linkedSeason={linkedSeason}
              seasons={seasons}
              ignoredSeasons={progress.data?.mediaType === 'show' ? progress.data.ignoredSeasons ?? [] : []}
              onSetIgnored={watchActions.setIgnored}
              busy={watchActions.isBusy || (isTracked && progress.isFetching)}
              onToggleEpisodeWatched={watchActions.toggleEpisode}
              onToggleSeasonWatched={watchActions.toggleSeason}
              posterPath={data.show.posterPath}
            />
          )}
          <WhereToWatch
            data={watchProviders.data}
            isPending={watchProviders.isPending}
            isError={watchProviders.isError}
          />
          <CommentSection mediaType="show" tmdbId={tmdbId} />
        </>
      )}
      <footer className="text-xs text-slate-500">{t('media.tmdbAttribution')}</footer>
    </div>
  );
}
