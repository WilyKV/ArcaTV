import { describe, expect, it, jest } from '@jest/globals';

import { TrackedItemNotFoundError } from '../../domain/errors.js';
import { GetShowEpisodesViewUseCase } from './get-show-episodes-view.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/tracking/items/:trackedItemId/episodes` — tranche 2bis of
 * the "fiche série épisodes enrichie" epic (Option B, validated). Unlike
 * `GetWatchedEpisodesUseCase` (get-watched-episodes.use-case.ts, which only
 * returns a flat array of watched episode ids), this use-case ASSEMBLES the
 * full seasons/episodes tree PRE-MERGED with watch status: it resolves the
 * blocker where `episodeFicheSchema` (catalog contract) has no internal
 * `episodeId` for the frontend to check/uncheck against.
 *
 * Expected contract:
 *
 *   interface TrackedItemRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null;
 *   }
 *
 *   interface GetShowEpisodesViewTrackedItemReaderPort {
 *     findById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null>;
 *   }
 *
 *   interface ShowEpisodeRow {
 *     id: string;
 *     seasonNumber: number;
 *     episodeNumber: number;
 *     title: string | null;
 *     airDate: Date | null;
 *   }
 *
 *   interface GetShowEpisodesViewEpisodesReaderPort {
 *     findEpisodesByShow(showId: string): Promise<ShowEpisodeRow[]>;
 *   }
 *
 *   interface GetShowEpisodesViewWatchReaderPort {
 *     findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
 *   }
 *
 *   interface ShowEpisodesViewEpisode {
 *     episodeId: string;
 *     episodeNumber: number;
 *     title: string | null;
 *     airDate: Date | null;
 *     watched: boolean;
 *   }
 *
 *   interface ShowEpisodesViewSeason {
 *     seasonNumber: number;
 *     watchedCount: number;
 *     totalCount: number;
 *     isComplete: boolean; // watchedCount > 0 && watchedCount === totalCount
 *     episodes: ShowEpisodesViewEpisode[];
 *   }
 *
 *   interface ShowEpisodesView { seasons: ShowEpisodesViewSeason[]; }
 *
 *   class GetShowEpisodesViewUseCase {
 *     constructor(deps: {
 *       trackedItemReader: GetShowEpisodesViewTrackedItemReaderPort;
 *       episodesReader: GetShowEpisodesViewEpisodesReaderPort;
 *       watchReader: GetShowEpisodesViewWatchReaderPort;
 *     });
 *     execute(input: { userId: string; trackedItemId: string }): Promise<ShowEpisodesView>;
 *   }
 *
 * `episodesReader.findEpisodesByShow` is a NEW port. The EXISTING
 * `PrismaTrackingRepository.findEpisodesByShowId` (already used by
 * GetNextEpisodeUseCase/MarkUpToEpisodeUseCase) returns the right raw rows,
 * but ordered `[{ season: 'asc' }, { episodeNumber: 'asc' }]` — that order is
 * WRONG for this feature (it would put season 0 FIRST, not last). This
 * use-case's OWN assembly step must impose its own final ordering — regular
 * seasons ASC by seasonNumber, season 0 ("Épisodes spéciaux" in TV Time)
 * LAST, episodes ASC by episodeNumber within a season — regardless of
 * whatever order the reader hands back. The tests below deliberately feed the
 * reader rows in scrambled order (see `buildEpisodeRows`) so a naive
 * implementation that just echoes the reader's rows back would fail. The
 * green-phase dev may wire `findEpisodesByShow` straight onto the EXISTING
 * `findEpisodesByShowId` repository method in tracking.module.ts (same rows,
 * re-sorted here) — no new repository method is strictly required, though one
 * may be added if preferred.
 *
 * A MOVIE TrackedItem (showId null) returns `{ seasons: [] }` immediately,
 * WITHOUT ever calling `episodesReader.findEpisodesByShow` or
 * `watchReader.findWatchedEpisodeIds` — mirrors
 * `GetWatchedEpisodesUseCase`/`GetProgressUseCase`'s movie short-circuit.
 * ============================================================================
 */

interface TrackedItemRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
}

interface ShowEpisodeRow {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  airDate: Date | null;
}

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-other';
const SHOW_ID = 'show-1';

function buildShowItem(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return { id: 'tracked-item-1', userId: USER_ID, showId: SHOW_ID, movieId: null, ...overrides };
}

function buildMovieItem(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return { id: 'tracked-item-movie', userId: USER_ID, showId: null, movieId: 'movie-1', ...overrides };
}

/**
 * Deliberately returned OUT of the expected final order — specials (season 0)
 * listed FIRST, season 2 before season 1, episode 2 before episode 1 within
 * season 2 — so a test asserting the final order catches an implementation
 * that merely forwards the reader's own row order instead of re-sorting.
 */
function buildEpisodeRows(): ShowEpisodeRow[] {
  return [
    { id: 'ep-special-1', seasonNumber: 0, episodeNumber: 1, title: 'Making Of', airDate: new Date('2020-01-01') },
    { id: 'ep-s2-2', seasonNumber: 2, episodeNumber: 2, title: 'S2E2', airDate: new Date('2020-03-02') },
    { id: 'ep-s1-1', seasonNumber: 1, episodeNumber: 1, title: 'S1E1', airDate: new Date('2020-02-01') },
    { id: 'ep-s2-1', seasonNumber: 2, episodeNumber: 1, title: 'S2E1', airDate: new Date('2020-03-01') },
    { id: 'ep-s1-2', seasonNumber: 1, episodeNumber: 2, title: 'S1E2', airDate: null },
  ];
}

function createDeps() {
  const trackedItemReader = {
    findById: jest.fn(
      (_trackedItemId: string, _userId: string): Promise<TrackedItemRecord | null> =>
        Promise.resolve(buildShowItem()),
    ),
  };
  const episodesReader = {
    findEpisodesByShow: jest.fn(
      (_showId: string): Promise<ShowEpisodeRow[]> => Promise.resolve(buildEpisodeRows()),
    ),
  };
  // Watched: S1E1, S2E1, S2E2 — season 1 partially watched (1/2), season 2
  // fully watched (2/2), specials untouched (0/1).
  const watchReader = {
    findWatchedEpisodeIds: jest.fn(
      (_userId: string, _showId: string): Promise<ReadonlySet<string>> =>
        Promise.resolve(new Set(['ep-s1-1', 'ep-s2-1', 'ep-s2-2'])),
    ),
  };

  return { trackedItemReader, episodesReader, watchReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetShowEpisodesViewUseCase {
  return new GetShowEpisodesViewUseCase(deps);
}

describe('GetShowEpisodesViewUseCase', () => {
  describe('a show', () => {
    it('should call the episodes reader and the watch reader with the resolved showId/userId', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      expect(deps.episodesReader.findEpisodesByShow).toHaveBeenCalledWith(SHOW_ID);
      expect(deps.watchReader.findWatchedEpisodeIds).toHaveBeenCalledWith(USER_ID, SHOW_ID);
    });

    it('should order regular seasons ascending by seasonNumber, with season 0 (specials) placed last', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      expect(result.seasons.map((season) => season.seasonNumber)).toEqual([1, 2, 0]);
    });

    it('should order episodes within a season ascending by episodeNumber', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      const season2 = result.seasons.find((season) => season.seasonNumber === 2);
      expect(season2?.episodes.map((episode) => episode.episodeNumber)).toEqual([1, 2]);
    });

    it('should merge each episode with its episodeId, title, airDate and watched flag from the two readers', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      const season1 = result.seasons.find((season) => season.seasonNumber === 1);
      expect(season1?.episodes).toEqual([
        { episodeId: 'ep-s1-1', episodeNumber: 1, title: 'S1E1', airDate: new Date('2020-02-01'), watched: true },
        { episodeId: 'ep-s1-2', episodeNumber: 2, title: 'S1E2', airDate: null, watched: false },
      ]);
    });

    it('should compute watchedCount/totalCount/isComplete=true for a fully-watched season', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      const season2 = result.seasons.find((season) => season.seasonNumber === 2);
      expect(season2).toMatchObject({ watchedCount: 2, totalCount: 2, isComplete: true });
    });

    it('should compute watchedCount/totalCount/isComplete=false for a partially-watched season', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      const season1 = result.seasons.find((season) => season.seasonNumber === 1);
      expect(season1).toMatchObject({ watchedCount: 1, totalCount: 2, isComplete: false });
    });

    it('should compute isComplete=false (never true) for a season with zero watched episodes', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      const specials = result.seasons.find((season) => season.seasonNumber === 0);
      expect(specials).toMatchObject({ watchedCount: 0, totalCount: 1, isComplete: false });
    });

    it('should return watchedCount 0 and isComplete false for every season when nothing has been watched yet', async () => {
      const deps = createDeps();
      deps.watchReader.findWatchedEpisodeIds.mockResolvedValue(new Set());
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      expect(result.seasons.every((season) => season.watchedCount === 0 && !season.isComplete)).toBe(true);
      expect(result.seasons.flatMap((season) => season.episodes).every((episode) => !episode.watched)).toBe(true);
    });
  });

  describe('a movie', () => {
    it('should return an empty seasons array without ever calling the episodes reader or the watch reader', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(buildMovieItem());
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-movie' });

      expect(result).toEqual({ seasons: [] });
      expect(deps.episodesReader.findEpisodesByShow).not.toHaveBeenCalled();
      expect(deps.watchReader.findWatchedEpisodeIds).not.toHaveBeenCalled();
    });
  });

  describe('ownership', () => {
    it('should throw TrackedItemNotFoundError when no such tracked item exists, without calling either reader', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(useCase.execute({ userId: USER_ID, trackedItemId: 'missing' })).rejects.toBeInstanceOf(
        TrackedItemNotFoundError,
      );
      expect(deps.episodesReader.findEpisodesByShow).not.toHaveBeenCalled();
      expect(deps.watchReader.findWatchedEpisodeIds).not.toHaveBeenCalled();
    });

    it('should throw TrackedItemNotFoundError (never 403) when the tracked item belongs to a different user', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(buildShowItem({ userId: OTHER_USER_ID }));
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' }),
      ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
      expect(deps.episodesReader.findEpisodesByShow).not.toHaveBeenCalled();
      expect(deps.watchReader.findWatchedEpisodeIds).not.toHaveBeenCalled();
    });
  });
});
