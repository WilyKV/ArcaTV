import type { TFunction } from 'i18next';
import { useEffect, useRef, useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ShowEpisodesViewResponse } from '@arcatv/shared';

type Seasons = ShowEpisodesViewResponse['seasons'];
type Season = Seasons[number];
type Episode = Season['episodes'][number];

export interface SeasonsAccordionProps {
  readonly seasons: Seasons;
  readonly linkedSeason?: number | undefined;
  readonly ignoredSeasons?: readonly number[];
  readonly onSetIgnored?: (season: number, ignored: boolean) => void;
  readonly busy?: boolean;
  readonly onToggleEpisodeWatched: (episodeId: string, nextWatched: boolean) => void;
  /** Toggle a whole season: `nextWatched` true marks it watched, false unmarks it. */
  readonly onToggleSeasonWatched: (seasonNumber: number, nextWatched: boolean) => void;
  /** Optional show poster, rendered as a faint backdrop behind each open season's episodes. */
  readonly posterPath?: string | null;
}

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w780';

function seasonLabel(t: TFunction, seasonNumber: number): string {
  return seasonNumber === 0 ? t('media.episodes.specials') : t('media.season', { number: seasonNumber });
}

function episodeCode(seasonNumber: number, episodeNumber: number): string {
  const season = String(seasonNumber).padStart(2, '0');
  const episode = String(episodeNumber).padStart(2, '0');
  return `S${season}E${episode}`;
}

interface SeasonProgressProps {
  readonly watchedCount: number;
  readonly totalCount: number;
}

function SeasonProgress({ watchedCount, totalCount }: SeasonProgressProps): JSX.Element {
  const percent = totalCount === 0 ? 0 : (watchedCount / totalCount) * 100;

  return (
    <div
      role="progressbar"
      aria-valuenow={watchedCount}
      aria-valuemin={0}
      aria-valuemax={totalCount}
      className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-slate-800"
    >
      <div className="h-full rounded-full bg-sky-500" style={{ width: `${percent}%` }} />
    </div>
  );
}

interface EpisodeRowProps {
  readonly seasonNumber: number;
  readonly episode: Episode;
  readonly onToggleWatched: (episodeId: string, nextWatched: boolean) => void;
}

function EpisodeRow({ seasonNumber, episode, onToggleWatched }: EpisodeRowProps): JSX.Element {
  const { t } = useTranslation();
  const title = episode.title ?? t('media.episodes.untitled', { number: episode.episodeNumber });
  const toggleClass = episode.watched
    ? 'border-emerald-500 bg-emerald-500 text-white'
    : 'border-slate-500 bg-slate-900/70 text-transparent hover:border-slate-300';

  return (
    <li className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-slate-800/40">
      <span className="w-9 shrink-0 text-center font-mono text-xs font-semibold text-slate-400">
        {episodeCode(seasonNumber, episode.episodeNumber)}
      </span>
      <span className={`min-w-0 flex-1 truncate text-sm ${episode.watched ? 'text-slate-400' : 'text-slate-100'}`}>
        {title}
      </span>
      <button
        type="button"
        role="checkbox"
        aria-checked={episode.watched}
        aria-label={t('media.episodes.toggleWatched')}
        onClick={() => onToggleWatched(episode.episodeId, !episode.watched)}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors ${toggleClass}`}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </button>
    </li>
  );
}

interface SeasonPanelProps {
  readonly season: Season;
  readonly linked: boolean;
  readonly ignored: boolean;
  readonly onSetIgnored: SeasonsAccordionProps['onSetIgnored'];
  readonly busy: boolean;
  readonly isOpen: boolean;
  readonly posterPath?: string | null | undefined;
  readonly onToggleOpen: () => void;
  readonly onToggleEpisodeWatched: (episodeId: string, nextWatched: boolean) => void;
  readonly onToggleSeasonWatched: (seasonNumber: number, nextWatched: boolean) => void;
}

function SeasonHeader({
  season,
  isOpen,
  onToggleOpen,
  onToggleSeasonWatched,
}: Pick<SeasonPanelProps, 'season' | 'isOpen' | 'onToggleOpen' | 'onToggleSeasonWatched'>): JSX.Element {
  const { t } = useTranslation();
  const isComplete = season.totalCount > 0 && season.watchedCount >= season.totalCount;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggleOpen}
        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-sm font-medium text-slate-100"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <svg
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
            className={`shrink-0 text-slate-500 transition-transform ${isOpen ? 'rotate-90' : ''}`}
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
          <span className="truncate">{seasonLabel(t, season.seasonNumber)}</span>
        </span>
        <span className="shrink-0 text-xs text-slate-400">
          {season.watchedCount}/{season.totalCount}
        </span>
      </button>
      <SeasonProgress watchedCount={season.watchedCount} totalCount={season.totalCount} />
      <button
        type="button"
        aria-label={t('media.episodes.markSeason')}
        aria-pressed={isComplete}
        onClick={() => onToggleSeasonWatched(season.seasonNumber, !isComplete)}
        className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
          isComplete
            ? 'border-emerald-600 bg-emerald-600/10 text-emerald-400'
            : 'border-slate-700 text-slate-200 hover:border-slate-500'
        }`}
      >
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M1.5 12S5 5 12 5s10.5 7 10.5 7S19 19 12 19 1.5 12 1.5 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        <span className="hidden sm:inline">{t('media.episodes.markSeason')}</span>
      </button>
    </div>
  );
}

function SeasonPanel({
  linked,
  ignored,
  onSetIgnored,
  busy,
  season,
  isOpen,
  posterPath,
  onToggleOpen,
  onToggleEpisodeWatched,
  onToggleSeasonWatched,
}: SeasonPanelProps): JSX.Element {
  const { t } = useTranslation();
  const backdrop = posterPath != null ? `${TMDB_IMAGE_BASE}${posterPath}` : null;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (linked) panel.current?.scrollIntoView?.({ block: 'start' });
  }, [linked]);

  return (
    <div id={`season-${season.seasonNumber}`} ref={panel} className="flex scroll-mt-24 flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900/40 p-3">
      <SeasonHeader
        season={season}
        isOpen={isOpen}
        onToggleOpen={onToggleOpen}
        onToggleSeasonWatched={onToggleSeasonWatched}
      />
      {onSetIgnored && (isOpen || ignored) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2">
          <span className="flex-1 text-xs text-slate-400">
            {t(ignored ? 'media.episodes.ignored' : 'media.episodes.ignoreHint')}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => onSetIgnored(season.seasonNumber, !ignored)}
            className="min-h-10 rounded-lg bg-slate-800 px-3 text-sm text-sky-300 hover:bg-slate-700 disabled:opacity-50"
          >
            {t(ignored ? 'media.episodes.restore' : 'media.episodes.ignore')}
          </button>
        </div>
      )}
      {isOpen && (
        <div className="relative overflow-hidden rounded-md">
          {backdrop !== null && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-10"
              style={{ backgroundImage: `url(${backdrop})` }}
            />
          )}
          <ul className="relative flex flex-col gap-0.5 p-1">
            {season.episodes.map((episode) => (
              <EpisodeRow
                key={episode.episodeId}
                seasonNumber={season.seasonNumber}
                episode={episode}
                onToggleWatched={onToggleEpisodeWatched}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Pure presentational accordion of a show's seasons/episodes. Seasons and
 * episodes are rendered in the exact order received via props (no
 * re-sorting — that is the backend's responsibility). Each season's open/
 * closed state is local UI state; watched-toggle and mark-season-watched
 * actions are delegated to the callback props, never mutated here.
 */
export function SeasonsAccordion({
  seasons,
  linkedSeason,
  ignoredSeasons = [],
  onSetIgnored,
  busy = false,
  onToggleEpisodeWatched,
  onToggleSeasonWatched,
  posterPath,
}: SeasonsAccordionProps): JSX.Element {
  const [openSeasons, setOpenSeasons] = useState<ReadonlySet<number>>(() =>
    new Set(linkedSeason === undefined ? [] : [linkedSeason]),
  );

  function toggleOpen(seasonNumber: number): void {
    setOpenSeasons((current) => {
      const next = new Set(current);
      if (next.has(seasonNumber)) {
        next.delete(seasonNumber);
      } else {
        next.add(seasonNumber);
      }
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {seasons.map((season) => (
        <SeasonPanel
          key={season.seasonNumber}
          linked={season.seasonNumber === linkedSeason}
          ignored={ignoredSeasons.includes(season.seasonNumber)}
          onSetIgnored={onSetIgnored}
          busy={busy}
          season={season}
          isOpen={openSeasons.has(season.seasonNumber)}
          posterPath={posterPath}
          onToggleOpen={() => toggleOpen(season.seasonNumber)}
          onToggleEpisodeWatched={onToggleEpisodeWatched}
          onToggleSeasonWatched={onToggleSeasonWatched}
        />
      ))}
    </div>
  );
}
