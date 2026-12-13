import type { TFunction } from 'i18next';
import type { JSX, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { StatsResponse } from '@arcatv/shared';

import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { BarChart, type BarDatum } from './BarChart.js';
import { formatWatchDuration } from './format-watch-duration.js';
import type { DetailedStats, StatBucket } from './detailed-stats.js';
import { useDetailedStats } from './hooks/use-detailed-stats.js';
import { useStats } from './hooks/use-stats.js';

function StatGroup({ label, value }: { readonly label: string; readonly value: string | number }): JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex flex-col items-center gap-1">
      <span className="text-2xl font-semibold text-slate-100">{value}</span>
      <span className="text-center text-sm text-slate-400">{label}</span>
    </div>
  );
}

function WatchTimeCard({ totalRuntimeMinutes }: { readonly totalRuntimeMinutes: number }): JSX.Element {
  const { t } = useTranslation();
  const duration = formatWatchDuration(totalRuntimeMinutes);
  return (
    <div role="group" aria-label={t('stats.watchTime')} className="flex gap-6 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <StatGroup label={t('stats.months')} value={duration.months} />
      <StatGroup label={t('stats.days')} value={duration.days} />
      <StatGroup label={t('stats.hours')} value={duration.hours} />
    </div>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }): JSX.Element {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="text-lg font-semibold text-slate-100">{title}</h2>
      {children}
    </section>
  );
}

function compactDuration(totalMinutes: number, t: TFunction): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = Math.round(totalMinutes % 60);
  if (hours === 0) return t('stats.minutesShort', { m: minutes });
  return minutes === 0 ? t('stats.hoursShort', { h: hours }) : t('stats.hoursMinutesShort', { h: hours, m: minutes });
}

function monthLabel(key: string, locale: string): string {
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(year ?? 2000, (month ?? 1) - 1, 1));
}

function dayLabel(key: string, locale: string): string {
  const [year, month, day] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }).format(
    new Date(year ?? 2000, (month ?? 1) - 1, day ?? 1),
  );
}

function fullDayLabel(key: string, locale: string): string {
  const [year, month, day] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(year ?? 2000, (month ?? 1) - 1, day ?? 1),
  );
}

function MediaSections({ stats }: { readonly stats: StatsResponse }): JSX.Element {
  const { t } = useTranslation();
  const series = formatWatchDuration(stats.episodesRuntimeMinutes);
  const movies = formatWatchDuration(stats.moviesRuntimeMinutes);

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Section title={t('stats.seriesSection')}>
        <div className="flex flex-wrap gap-6">
          <StatGroup label={t('stats.episodesWatched')} value={stats.watchedEpisodeCount} />
          <StatGroup label={t('stats.showsWatched')} value={stats.watchedShowCount} />
          <StatGroup label={t('stats.timeSpent')} value={`${String(series.days + series.months * 30)}j ${String(series.hours)}h`} />
        </div>
      </Section>
      <Section title={t('stats.moviesSection')}>
        <div className="flex flex-wrap gap-6">
          <StatGroup label={t('stats.moviesWatched')} value={stats.watchedMovieCount} />
          <StatGroup label={t('stats.timeSpent')} value={`${String(movies.days + movies.months * 30)}j ${String(movies.hours)}h`} />
        </div>
      </Section>
    </div>
  );
}

function Marathons({ marathons, locale }: { readonly marathons: readonly StatBucket[]; readonly locale: string }): JSX.Element {
  const { t } = useTranslation();
  if (marathons.length === 0) {
    return <p className="text-sm text-slate-400">{t('stats.noMarathons')}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs uppercase tracking-wide text-slate-500">
            <th className="py-1 pr-4 font-medium">{t('stats.marathonDate')}</th>
            <th className="py-1 pr-4 font-medium">{t('stats.marathonEpisodes')}</th>
            <th className="py-1 font-medium">{t('stats.marathonTime')}</th>
          </tr>
        </thead>
        <tbody>
          {marathons.map((day, index) => (
            <tr key={day.key} className="border-t border-slate-800">
              <td className="py-1.5 pr-4 text-slate-200">
                <span className="mr-2 font-mono text-slate-500">{index + 1}</span>
                {fullDayLabel(day.key, locale)}
              </td>
              <td className="py-1.5 pr-4 font-semibold text-slate-100">{day.episodes}</td>
              <td className="py-1.5 text-slate-300">{compactDuration(day.minutes, t)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DetailedSections({ detailed }: { readonly detailed: DetailedStats }): JSX.Element {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;

  const hoursPerMonth: BarDatum[] = detailed.monthly.map((b) => ({
    key: b.key,
    label: monthLabel(b.key, locale),
    value: Math.round(b.minutes / 60),
    title: compactDuration(b.minutes, t),
  }));
  const episodesPerWeek: BarDatum[] = detailed.weekly.map((b) => ({
    key: b.key,
    label: dayLabel(b.key, locale),
    value: b.episodes,
    title: t('stats.episodesShort', { count: b.episodes }),
  }));

  return (
    <>
      <div className="flex gap-6">
        <StatGroup label={t('stats.thisWeek')} value={detailed.episodesThisWeek} />
        <StatGroup label={t('stats.thisMonth')} value={detailed.episodesThisMonth} />
      </div>
      <Section title={t('stats.hoursPerMonth')}>
        <BarChart data={hoursPerMonth} />
      </Section>
      <Section title={t('stats.episodesPerWeek')}>
        <BarChart data={episodesPerWeek} barClassName="bg-emerald-500" />
      </Section>
      <Section title={t('stats.topMarathons')}>
        <Marathons marathons={detailed.topMarathons} locale={locale} />
      </Section>
    </>
  );
}

export function StatsPage(): JSX.Element {
  const { t } = useTranslation();
  const { data, isPending, isError } = useStats();
  const { data: detailed } = useDetailedStats();

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold text-slate-100">{t('stats.title')}</h1>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {!isPending && !isError && data !== undefined && (
        <div className="flex flex-col gap-6">
          <WatchTimeCard totalRuntimeMinutes={data.totalRuntimeMinutes} />

          <MediaSections stats={data} />

          {detailed != null && <DetailedSections detailed={detailed} />}
        </div>
      )}
    </div>
  );
}
