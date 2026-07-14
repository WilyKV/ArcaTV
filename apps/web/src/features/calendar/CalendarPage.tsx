import type { UpcomingEpisode } from '@arcatv/shared';
import { useMemo, useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { buildMonthGrid, toDateStr, weekdayLabels, type CalendarDay } from './build-month-grid.js';
import { formatEpisodeCode } from './format-episode-code.js';
import { useUpcoming } from './hooks/use-upcoming.js';

interface MonthView {
  readonly year: number;
  readonly month: number;
}

function monthLabel(view: MonthView, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(view.year, view.month, 1));
}

function groupEpisodesByDate(episodes: readonly UpcomingEpisode[]): Map<string, UpcomingEpisode[]> {
  const byDate = new Map<string, UpcomingEpisode[]>();
  for (const episode of episodes) {
    const bucket = byDate.get(episode.airDate) ?? [];
    bucket.push(episode);
    byDate.set(episode.airDate, bucket);
  }
  return byDate;
}

function EpisodeChip({ episode }: { readonly episode: UpcomingEpisode }): JSX.Element {
  const code = formatEpisodeCode(episode.seasonNumber, episode.episodeNumber);
  return (
    <a
      href={`/shows/${String(episode.showTmdbId)}`}
      title={`${episode.showTitle} · ${code}${episode.title !== null ? ` · ${episode.title}` : ''}`}
      className="block truncate rounded bg-sky-500/15 px-1.5 py-0.5 text-left text-[11px] leading-tight text-sky-200 hover:bg-sky-500/25"
    >
      <span className="font-medium">{episode.showTitle}</span> <span className="font-mono text-sky-400/80">{code}</span>
      {episode.title !== null && <span className="text-sky-300/70"> · {episode.title}</span>}
    </a>
  );
}

function DayCell({ day, episodes }: { readonly day: CalendarDay; readonly episodes: readonly UpcomingEpisode[] }): JSX.Element {
  return (
    <div
      className={`flex min-h-[76px] flex-col gap-1 border-b border-r border-slate-800 p-1 sm:min-h-[104px] ${
        day.inMonth ? 'bg-slate-950' : 'bg-slate-900/40'
      }`}
    >
      <time
        dateTime={day.dateStr}
        className={`self-end text-xs ${
          day.isToday
            ? 'flex h-5 w-5 items-center justify-center rounded-full bg-sky-500 font-semibold text-white'
            : day.inMonth
              ? 'text-slate-400'
              : 'text-slate-600'
        }`}
      >
        {day.day}
      </time>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {episodes.map((episode) => (
          <EpisodeChip key={episode.episodeId} episode={episode} />
        ))}
      </div>
    </div>
  );
}

/**
 * "À venir" release calendar rendered as a real month grid (Monday-first,
 * 6 weeks). Episodes of the user's tracked shows appear as chips on their air
 * date. Opens on the month of the soonest upcoming episode (or the current
 * month when there is nothing upcoming), with prev/next/today navigation.
 */
export function CalendarPage(): JSX.Element {
  const { t, i18n } = useTranslation();
  const { data, isPending, isError } = useUpcoming();

  const episodes = useMemo(() => data?.episodes ?? [], [data]);
  const byDate = useMemo(() => groupEpisodesByDate(episodes), [episodes]);
  const todayStr = toDateStr(new Date());

  // Default the visible month to where the content is: the soonest upcoming
  // episode's month, falling back to the current month. Explicit navigation
  // (override state) wins.
  const defaultView = useMemo<MonthView>(() => {
    const firstAirDate = episodes[0]?.airDate;
    const anchor = firstAirDate !== undefined ? new Date(`${firstAirDate}T00:00:00`) : new Date();
    return { year: anchor.getFullYear(), month: anchor.getMonth() };
  }, [episodes]);

  const [override, setOverride] = useState<MonthView | null>(null);
  const view = override ?? defaultView;

  const weeks = useMemo(() => buildMonthGrid(view.year, view.month, todayStr), [view, todayStr]);
  const weekdays = useMemo(() => weekdayLabels(i18n.language), [i18n.language]);

  function shiftMonth(delta: number): void {
    setOverride({ year: view.year, month: view.month + delta });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-100">{t('calendar.title')}</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t('calendar.prev')}
            onClick={() => shiftMonth(-1)}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 text-slate-300 hover:border-slate-500"
          >
            ‹
          </button>
          <h2 className="min-w-[9rem] text-center text-sm font-semibold capitalize text-slate-200">
            {monthLabel(view, i18n.language)}
          </h2>
          <button
            type="button"
            aria-label={t('calendar.next')}
            onClick={() => shiftMonth(1)}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 text-slate-300 hover:border-slate-500"
          >
            ›
          </button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              setOverride({ year: now.getFullYear(), month: now.getMonth() });
            }}
            className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-slate-500"
          >
            {t('calendar.today')}
          </button>
        </div>
      </div>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}

      {!isPending && !isError && (
        <>
          {episodes.length === 0 && <p className="text-sm text-slate-400">{t('calendar.empty')}</p>}

          <div className="overflow-hidden rounded-lg border-l border-t border-slate-800">
            <div className="grid grid-cols-7">
              {weekdays.map((label) => (
                <div
                  key={label}
                  className="border-b border-r border-slate-800 bg-slate-900/60 py-1.5 text-center text-xs font-semibold uppercase tracking-wide text-slate-400"
                >
                  {label}
                </div>
              ))}
            </div>
            {weeks.map((week) => (
              <div key={week[0]?.dateStr} className="grid grid-cols-7">
                {week.map((day) => (
                  <DayCell key={day.dateStr} day={day} episodes={byDate.get(day.dateStr) ?? []} />
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
