import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { formatWatchDuration } from './format-watch-duration.js';
import { useStats } from './hooks/use-stats.js';

function StatGroup({ label, value }: { readonly label: string; readonly value: number }): JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex flex-col items-center gap-1">
      <span className="text-2xl font-semibold text-slate-100">{value}</span>
      <span className="text-sm text-slate-400">{label}</span>
    </div>
  );
}

function WatchTimeCard({ totalRuntimeMinutes }: { readonly totalRuntimeMinutes: number }): JSX.Element {
  const { t } = useTranslation();
  const duration = formatWatchDuration(totalRuntimeMinutes);

  return (
    <div role="group" aria-label={t('stats.watchTime')} className="flex gap-6">
      <StatGroup label={t('stats.months')} value={duration.months} />
      <StatGroup label={t('stats.days')} value={duration.days} />
      <StatGroup label={t('stats.hours')} value={duration.hours} />
    </div>
  );
}

export function StatsPage(): JSX.Element {
  const { t } = useTranslation();
  const { data, isPending, isError } = useStats();

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold text-slate-100">{t('stats.title')}</h1>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {!isPending && !isError && data !== undefined && (
        <div className="flex flex-col gap-6">
          <WatchTimeCard totalRuntimeMinutes={data.totalRuntimeMinutes} />
          <div className="flex gap-6">
            <StatGroup label={t('stats.episodesWatched')} value={data.watchedEpisodeCount} />
            <StatGroup label={t('stats.showsWatched')} value={data.watchedShowCount} />
            <StatGroup label={t('stats.moviesWatched')} value={data.watchedMovieCount} />
          </div>
        </div>
      )}
    </div>
  );
}
