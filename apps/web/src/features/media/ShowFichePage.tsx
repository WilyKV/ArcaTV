import { useParams } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ShowAggregate, ShowSeasonAggregate } from '@bingelog/shared';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { PosterImage } from '../../components/ui/PosterImage.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { ApiError } from '../../lib/api/errors.js';
import { useAddTrackedItem } from './hooks/use-add-tracked-item.js';
import { useShow } from './hooks/use-show.js';

function errorMessageKey(error: Error | null): string {
  return error instanceof ApiError && error.code === 'MEDIA_NOT_FOUND' ? 'media.notFound' : 'errors.generic';
}

function yearFromDate(date: string | null): string | null {
  return date === null ? null : date.slice(0, 4);
}

function SeasonList({ seasons }: { readonly seasons: readonly ShowSeasonAggregate[] }): JSX.Element {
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

function ShowDetails({ show, tmdbId }: { readonly show: ShowAggregate['show']; readonly tmdbId: number }): JSX.Element {
  const year = yearFromDate(show.firstAirDate);

  return (
    <header className="flex gap-6">
      <div className="w-48 shrink-0">
        <PosterImage posterPath={show.posterPath} alt={show.title} />
      </div>
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold text-slate-100">{show.title}</h1>
        {year !== null && <span className="text-sm text-slate-400">{year}</span>}
        <p className="text-sm text-slate-300">{show.overview}</p>
        <AddToLibraryButton tmdbId={tmdbId} />
      </div>
    </header>
  );
}

export function ShowFichePage(): JSX.Element {
  const { t } = useTranslation();
  const params = useParams({ strict: false });
  const tmdbId = Number(params.tmdbId);
  const { data, isPending, isError, error } = useShow(tmdbId);

  return (
    <div className="flex flex-col gap-6">
      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t(errorMessageKey(error))} />}
      {!isPending && !isError && data !== undefined && (
        <>
          <ShowDetails show={data.show} tmdbId={tmdbId} />
          <SeasonList seasons={data.seasons} />
        </>
      )}
      <footer className="text-xs text-slate-500">{t('media.tmdbAttribution')}</footer>
    </div>
  );
}
