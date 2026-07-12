import type { TFunction } from 'i18next';
import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ShowEpisodesViewResponse } from '@bingelog/shared';

type Seasons = ShowEpisodesViewResponse['seasons'];
type Season = Seasons[number];
type Episode = Season['episodes'][number];

export interface SeasonsAccordionProps {
  readonly seasons: Seasons;
  readonly onToggleEpisodeWatched: (episodeId: string, nextWatched: boolean) => void;
  readonly onMarkSeasonWatched: (seasonNumber: number) => void;
}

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
  const watchedClass = episode.watched ? 'border-sky-500 bg-sky-500' : 'border-slate-600 bg-slate-900';

  return (
    <li className="flex items-center gap-3 py-1">
      <button
        type="button"
        role="checkbox"
        aria-checked={episode.watched}
        aria-label={t('media.episodes.toggleWatched')}
        onClick={() => onToggleWatched(episode.episodeId, !episode.watched)}
        className={`h-4 w-4 shrink-0 rounded border ${watchedClass}`}
      />
      <span className="font-mono text-xs text-slate-400">{episodeCode(seasonNumber, episode.episodeNumber)}</span>
      <span className="text-sm text-slate-200">{title}</span>
    </li>
  );
}

interface SeasonPanelProps {
  readonly season: Season;
  readonly isOpen: boolean;
  readonly onToggleOpen: () => void;
  readonly onToggleEpisodeWatched: (episodeId: string, nextWatched: boolean) => void;
  readonly onMarkSeasonWatched: (seasonNumber: number) => void;
}

function SeasonHeader({
  season,
  isOpen,
  onToggleOpen,
  onMarkSeasonWatched,
}: Omit<SeasonPanelProps, 'onToggleEpisodeWatched'>): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggleOpen}
        className="flex flex-1 items-center justify-between text-left text-sm font-medium text-slate-100"
      >
        <span>{seasonLabel(t, season.seasonNumber)}</span>
        <span className="text-xs text-slate-400">
          {season.watchedCount}/{season.totalCount}
        </span>
      </button>
      <SeasonProgress watchedCount={season.watchedCount} totalCount={season.totalCount} />
      <button
        type="button"
        onClick={() => onMarkSeasonWatched(season.seasonNumber)}
        className="shrink-0 rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:border-slate-500"
      >
        {t('media.episodes.markSeason')}
      </button>
    </div>
  );
}

function SeasonPanel({
  season,
  isOpen,
  onToggleOpen,
  onToggleEpisodeWatched,
  onMarkSeasonWatched,
}: SeasonPanelProps): JSX.Element {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-slate-800 bg-slate-900/40 p-3">
      <SeasonHeader
        season={season}
        isOpen={isOpen}
        onToggleOpen={onToggleOpen}
        onMarkSeasonWatched={onMarkSeasonWatched}
      />
      {isOpen && (
        <ul className="flex flex-col divide-y divide-slate-800">
          {season.episodes.map((episode) => (
            <EpisodeRow
              key={episode.episodeId}
              seasonNumber={season.seasonNumber}
              episode={episode}
              onToggleWatched={onToggleEpisodeWatched}
            />
          ))}
        </ul>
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
  onToggleEpisodeWatched,
  onMarkSeasonWatched,
}: SeasonsAccordionProps): JSX.Element {
  const [openSeasons, setOpenSeasons] = useState<ReadonlySet<number>>(new Set());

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
          season={season}
          isOpen={openSeasons.has(season.seasonNumber)}
          onToggleOpen={() => toggleOpen(season.seasonNumber)}
          onToggleEpisodeWatched={onToggleEpisodeWatched}
          onMarkSeasonWatched={onMarkSeasonWatched}
        />
      ))}
    </div>
  );
}
