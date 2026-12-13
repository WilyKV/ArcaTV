/**
 * Client-side ports of the server's pure tracking domain policies, so the
 * local-first strategy derives progress, effective status, the next episode and
 * the seasons view with EXACTLY the same rules the API applies on the cloud
 * path. These are faithful copies of:
 *   - apps/api/src/tracking/domain/next-episode-policy.ts
 *   - apps/api/src/tracking/domain/derive-effective-status.policy.ts
 *   - apps/api/src/tracking/domain/progress-policy.ts
 *   - the season-view assembly in
 *     apps/api/src/tracking/application/use-cases/get-show-episodes-view.use-case.ts
 *
 * They are intentionally duplicated rather than extracted into @arcatv/shared:
 * the server versions live in the API's domain layer and are imported by ~17
 * API files: moving them is a large, risky refactor. Each function here mirrors
 * the server spec case-for-case (see tracking-policies.spec.ts). If the server
 * rules change, both copies and their specs must change together.
 */
import { TrackStatus } from '@arcatv/shared';

// ---------------------------------------------------------------------------
// Next-episode selection (next-episode-policy.ts)
// ---------------------------------------------------------------------------

export interface EpisodeCandidate {
  readonly id: string;
  readonly seasonNumber: number;
  readonly episodeNumber: number;
  readonly airDate: Date | null;
  readonly title?: string | null;
}

export interface SelectNextEpisodeInput {
  readonly episodes: readonly EpisodeCandidate[];
  readonly watchedEpisodeIds: ReadonlySet<string>;
  readonly now: Date;
}

export function compareBroadcastOrder(a: EpisodeCandidate, b: EpisodeCandidate): number {
  return a.seasonNumber !== b.seasonNumber ? a.seasonNumber - b.seasonNumber : a.episodeNumber - b.episodeNumber;
}

function isAvailable(episode: EpisodeCandidate, now: Date): boolean {
  return episode.airDate === null || episode.airDate.getTime() <= now.getTime();
}

export function selectNextEpisode(input: SelectNextEpisodeInput): EpisodeCandidate | null {
  const sorted = [...input.episodes].sort(compareBroadcastOrder);
  for (const episode of sorted) {
    if (input.watchedEpisodeIds.has(episode.id)) continue;
    if (!isAvailable(episode, input.now)) continue;
    return episode;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Effective status (derive-effective-status.policy.ts)
// ---------------------------------------------------------------------------

export interface DeriveEffectiveStatusInput {
  readonly status: TrackStatus;
  readonly mediaType: 'show' | 'movie';
  readonly watchedEpisodes: number;
  readonly totalEpisodes: number;
}

export function deriveEffectiveStatus(input: DeriveEffectiveStatusInput): TrackStatus {
  if (input.mediaType === 'movie') return input.status;
  if (input.totalEpisodes === 0) return input.status;
  if (input.status === TrackStatus.PAUSED || input.status === TrackStatus.DROPPED) return input.status;
  if (input.watchedEpisodes === 0) return TrackStatus.PLANNED;
  if (input.watchedEpisodes >= input.totalEpisodes) return TrackStatus.COMPLETED;
  return TrackStatus.WATCHING;
}

// ---------------------------------------------------------------------------
// Show progress (progress-policy.ts)
// ---------------------------------------------------------------------------

export interface ShowProgressInput {
  readonly watchedEpisodes: number;
  readonly totalEpisodes: number;
}

export interface ShowProgressResult {
  readonly watchedEpisodes: number;
  readonly totalEpisodes: number;
  readonly percent: number;
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateShowProgress(input: ShowProgressInput): ShowProgressResult {
  const { watchedEpisodes, totalEpisodes } = input;
  if (totalEpisodes === 0) {
    return { watchedEpisodes, totalEpisodes, percent: 0 };
  }
  const rawPercent = (watchedEpisodes / totalEpisodes) * 100;
  const percent = Math.min(100, roundToTwoDecimals(rawPercent));
  return { watchedEpisodes, totalEpisodes, percent };
}

// ---------------------------------------------------------------------------
// Seasons view assembly (get-show-episodes-view.use-case.ts)
// ---------------------------------------------------------------------------

export interface ShowEpisodeRow {
  readonly id: string;
  readonly seasonNumber: number;
  readonly episodeNumber: number;
  readonly title: string | null;
  readonly airDate: Date | null;
}

export interface ShowEpisodesViewEpisodeModel {
  readonly episodeId: string;
  readonly episodeNumber: number;
  readonly title: string | null;
  readonly airDate: Date | null;
  readonly watched: boolean;
}

export interface ShowEpisodesViewSeasonModel {
  readonly seasonNumber: number;
  readonly watchedCount: number;
  readonly totalCount: number;
  readonly isComplete: boolean;
  readonly episodes: ShowEpisodesViewEpisodeModel[];
}

export interface ShowEpisodesViewModel {
  readonly seasons: ShowEpisodesViewSeasonModel[];
}

export function toSeasonOrderKey(seasonNumber: number): number {
  // Season 0 (specials) sorts LAST, everything else ascending by number.
  return seasonNumber === 0 ? Number.MAX_SAFE_INTEGER : seasonNumber;
}

function groupEpisodesBySeason(
  rows: readonly ShowEpisodeRow[],
  watchedEpisodeIds: ReadonlySet<string>,
): Map<number, ShowEpisodesViewEpisodeModel[]> {
  const bySeason = new Map<number, ShowEpisodesViewEpisodeModel[]>();
  for (const row of rows) {
    const episodes = bySeason.get(row.seasonNumber) ?? [];
    episodes.push({
      episodeId: row.id,
      episodeNumber: row.episodeNumber,
      title: row.title,
      airDate: row.airDate,
      watched: watchedEpisodeIds.has(row.id),
    });
    bySeason.set(row.seasonNumber, episodes);
  }
  return bySeason;
}

function toSeason(seasonNumber: number, episodes: ShowEpisodesViewEpisodeModel[]): ShowEpisodesViewSeasonModel {
  const sortedEpisodes = [...episodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const watchedCount = sortedEpisodes.filter((episode) => episode.watched).length;
  const totalCount = sortedEpisodes.length;
  return {
    seasonNumber,
    watchedCount,
    totalCount,
    isComplete: watchedCount > 0 && watchedCount === totalCount,
    episodes: sortedEpisodes,
  };
}

export function assembleShowEpisodesView(
  rows: readonly ShowEpisodeRow[],
  watchedEpisodeIds: ReadonlySet<string>,
): ShowEpisodesViewModel {
  const bySeason = groupEpisodesBySeason(rows, watchedEpisodeIds);
  const seasons = [...bySeason.entries()]
    .map(([seasonNumber, episodes]) => toSeason(seasonNumber, episodes))
    .sort((a, b) => toSeasonOrderKey(a.seasonNumber) - toSeasonOrderKey(b.seasonNumber));
  return { seasons };
}
