import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { formatEpisodeCode } from './format-episode-code.js';
import { groupByAirDate } from './group-by-air-date.js';
import { useUpcoming } from './hooks/use-upcoming.js';

/**
 * Formats a `YYYY-MM-DD` air date as a full, locale-aware calendar heading.
 * The date is parsed at LOCAL midnight (`T00:00:00`) so the rendered calendar
 * day never shifts by a time-zone offset — the wire value is a pure calendar
 * date with no time-of-day.
 */
function formatDateHeading(airDate: string, language: string): string {
  const date = new Date(`${airDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return airDate;
  }
  return new Intl.DateTimeFormat(language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/**
 * "À venir" (E4) release calendar: the upcoming episodes of the user's tracked
 * shows, grouped by air date (soonest first). Mirrors StatsPage's
 * pending/error/data states; each show title links to its fiche.
 */
export function CalendarPage(): JSX.Element {
  const { t, i18n } = useTranslation();
  const { data, isPending, isError } = useUpcoming();

  const groups = data !== undefined ? groupByAirDate(data.episodes) : [];

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold text-slate-100">{t('calendar.title')}</h1>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}

      {!isPending && !isError && data !== undefined && groups.length === 0 && (
        <p className="text-sm text-slate-400">{t('calendar.empty')}</p>
      )}

      {!isPending && !isError && groups.length > 0 && (
        <ol className="flex flex-col gap-6">
          {groups.map((group) => (
            <li key={group.airDate} className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-sky-400">
                <time dateTime={group.airDate}>{formatDateHeading(group.airDate, i18n.language)}</time>
              </h2>
              <ul className="flex flex-col gap-2">
                {group.episodes.map((episode) => (
                  <li
                    key={episode.episodeId}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border border-slate-800 px-4 py-3"
                  >
                    <a
                      href={`/shows/${String(episode.showTmdbId)}`}
                      className="font-medium text-slate-100 hover:text-white"
                    >
                      {episode.showTitle}
                    </a>
                    <span className="text-xs font-mono text-slate-400">
                      {formatEpisodeCode(episode.seasonNumber, episode.episodeNumber)}
                    </span>
                    {episode.title !== null && <span className="text-sm text-slate-300">{episode.title}</span>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
