import { assertOwnedTrackedItem } from '../assert-owned-tracked-item.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `GET /api/v1/tracking/items/:trackedItemId/episodes` — tranche 2bis
 * of the "fiche série épisodes enrichie" epic (Option B). Unlike
 * `GetWatchedEpisodesUseCase` (a flat array of watched episode ids), this
 * use-case ASSEMBLES the full seasons/episodes tree pre-merged with watch
 * status, sorted with season 0 ("Épisodes spéciaux") last. A MOVIE
 * TrackedItem has no episodes: returns `{ seasons: [] }` immediately,
 * without ever calling `episodesReader`/`watchReader`.
 */

export interface GetShowEpisodesViewTrackedItemReaderPort {
  findById(
    trackedItemId: string,
    userId: string,
  ): Promise<Pick<TrackedItemRecord, 'id' | 'userId' | 'showId' | 'movieId'> | null>;
}

export interface ShowEpisodeRow {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  airDate: Date | null;
}

export interface GetShowEpisodesViewEpisodesReaderPort {
  findEpisodesByShow(showId: string): Promise<ShowEpisodeRow[]>;
}

export interface GetShowEpisodesViewWatchReaderPort {
  findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
}

export interface GetShowEpisodesViewUseCaseDeps {
  trackedItemReader: GetShowEpisodesViewTrackedItemReaderPort;
  episodesReader: GetShowEpisodesViewEpisodesReaderPort;
  watchReader: GetShowEpisodesViewWatchReaderPort;
}

export interface GetShowEpisodesViewInput {
  userId: string;
  trackedItemId: string;
}

export interface ShowEpisodesViewEpisode {
  episodeId: string;
  episodeNumber: number;
  title: string | null;
  airDate: Date | null;
  watched: boolean;
}

export interface ShowEpisodesViewSeason {
  seasonNumber: number;
  watchedCount: number;
  totalCount: number;
  isComplete: boolean;
  episodes: ShowEpisodesViewEpisode[];
}

export interface ShowEpisodesView {
  seasons: ShowEpisodesViewSeason[];
}

export function toSeasonOrderKey(seasonNumber: number): number {
  // Season 0 (specials) sorts LAST, everything else ascending by number.
  return seasonNumber === 0 ? Number.MAX_SAFE_INTEGER : seasonNumber;
}

export function groupEpisodesBySeason(
  rows: ShowEpisodeRow[],
  watchedEpisodeIds: ReadonlySet<string>,
): Map<number, ShowEpisodesViewEpisode[]> {
  const bySeason = new Map<number, ShowEpisodesViewEpisode[]>();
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

export function toSeason(seasonNumber: number, episodes: ShowEpisodesViewEpisode[]): ShowEpisodesViewSeason {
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

/** Shared assembler: rows + watched ids → the sorted seasons view. */
export function assembleShowEpisodesView(
  rows: ShowEpisodeRow[],
  watchedEpisodeIds: ReadonlySet<string>,
): ShowEpisodesView {
  const bySeason = groupEpisodesBySeason(rows, watchedEpisodeIds);
  const seasons = [...bySeason.entries()]
    .map(([seasonNumber, episodes]) => toSeason(seasonNumber, episodes))
    .sort((a, b) => toSeasonOrderKey(a.seasonNumber) - toSeasonOrderKey(b.seasonNumber));
  return { seasons };
}

export class GetShowEpisodesViewUseCase {
  constructor(private readonly deps: GetShowEpisodesViewUseCaseDeps) {}

  async execute(input: GetShowEpisodesViewInput): Promise<ShowEpisodesView> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId, input.userId);
    assertOwnedTrackedItem(record, input.userId);
    if (record.showId === null) {
      return { seasons: [] };
    }
    const [rows, watchedEpisodeIds] = await Promise.all([
      this.deps.episodesReader.findEpisodesByShow(record.showId),
      this.deps.watchReader.findWatchedEpisodeIds(input.userId, record.showId),
    ]);
    const bySeason = groupEpisodesBySeason(rows, watchedEpisodeIds);
    const seasons = [...bySeason.entries()]
      .map(([seasonNumber, episodes]) => toSeason(seasonNumber, episodes))
      .sort((a, b) => toSeasonOrderKey(a.seasonNumber) - toSeasonOrderKey(b.seasonNumber));
    return { seasons };
  }
}
