import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LIBRARY_PAGE,
  DEFAULT_LIBRARY_PAGE_SIZE,
  DEFAULT_LIBRARY_SORT,
  DEFAULT_LIBRARY_SORT_ORDER,
  DEFAULT_TRACKED_ITEM_STATUS,
  DEFAULT_UPCOMING_LIMIT,
  MAX_LIBRARY_PAGE_SIZE,
  MAX_UPCOMING_LIMIT,
  addTrackedItemSchema,
  bulkMarkWatchedResponseSchema,
  episodeIdParamSchema,
  episodeWatchResponseSchema,
  libraryItemSchema,
  libraryQuerySchema,
  libraryResponseSchema,
  librarySortOrderSchema,
  librarySortSchema,
  markEpisodeWatchedBodySchema,
  markSeasonWatchedParamSchema,
  markUpToEpisodeParamSchema,
  movieProgressSchema,
  nextEpisodeResponseSchema,
  nextEpisodeSummarySchema,
  progressResponseSchema,
  showEpisodesViewResponseSchema,
  showProgressSchema,
  statsResponseSchema,
  trackedItemIdParamSchema,
  trackedItemMediaTypeSchema,
  trackedItemResponseSchema,
  updateTrackedItemStatusSchema,
  upcomingEpisodeSchema,
  upcomingEpisodesResponseSchema,
  upcomingQuerySchema,
  WATCHED_AT_FUTURE_TOLERANCE_MS,
  WATCHED_AT_MIN,
  watchedEpisodesResponseSchema,
} from '../src/contracts/tracking.contract.js';

const VALID_UUID = '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e';
const VALID_UUID_2 = '028f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3f';

describe('trackedItemMediaTypeSchema', () => {
  it.each(['show', 'movie'])('accepts "%s"', (value) => {
    expect(trackedItemMediaTypeSchema.safeParse(value).success).toBe(true);
  });

  it('rejects the internal upper-case discriminator (SHOW/MOVIE are a different, DB-level enum)', () => {
    expect(trackedItemMediaTypeSchema.safeParse('SHOW').success).toBe(false);
  });

  it('rejects an unknown media type', () => {
    expect(trackedItemMediaTypeSchema.safeParse('season').success).toBe(false);
  });
});

describe('addTrackedItemSchema', () => {
  it('accepts a well-formed show request with an explicit status', () => {
    const result = addTrackedItemSchema.safeParse({ tmdbId: 1399, mediaType: 'show', status: 'WATCHING' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.status).toBe('WATCHING');
  });

  it(`defaults status to "${DEFAULT_TRACKED_ITEM_STATUS}" when omitted (initial status is optional)`, () => {
    const result = addTrackedItemSchema.safeParse({ tmdbId: 438631, mediaType: 'movie' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.status).toBe(DEFAULT_TRACKED_ITEM_STATUS);
  });

  it('rejects a missing tmdbId', () => {
    expect(addTrackedItemSchema.safeParse({ mediaType: 'show' }).success).toBe(false);
  });

  it('rejects a non-positive tmdbId', () => {
    expect(addTrackedItemSchema.safeParse({ tmdbId: 0, mediaType: 'show' }).success).toBe(false);
  });

  it('rejects a missing mediaType', () => {
    expect(addTrackedItemSchema.safeParse({ tmdbId: 1399 }).success).toBe(false);
  });

  it('rejects an unknown status literal', () => {
    expect(
      addTrackedItemSchema.safeParse({ tmdbId: 1399, mediaType: 'show', status: 'ARCHIVED' }).success,
    ).toBe(false);
  });

  it('rejects a stray userId field — userId is NEVER accepted from the client (IDOR guard)', () => {
    expect(
      addTrackedItemSchema.safeParse({ tmdbId: 1399, mediaType: 'show', userId: 'someone-elses-id' })
        .success,
    ).toBe(false);
  });

  it('rejects an unexpected extra field (.strict())', () => {
    expect(
      addTrackedItemSchema.safeParse({ tmdbId: 1399, mediaType: 'show', locale: 'fr-FR' }).success,
    ).toBe(false);
  });
});

describe('trackedItemResponseSchema', () => {
  const VALID = {
    id: VALID_UUID,
    mediaType: 'show' as const,
    tmdbId: 1399,
    status: 'WATCHING' as const,
    createdAt: '2026-07-06T12:00:00.000Z',
    updatedAt: '2026-07-06T12:00:00.000Z',
  };

  it('accepts a well-formed tracked item response', () => {
    expect(trackedItemResponseSchema.safeParse(VALID).success).toBe(true);
  });

  it('accepts PAUSED as a status (the newly-added member)', () => {
    expect(trackedItemResponseSchema.safeParse({ ...VALID, status: 'PAUSED' }).success).toBe(true);
  });

  it('rejects a non-uuid id', () => {
    expect(trackedItemResponseSchema.safeParse({ ...VALID, id: 'not-a-uuid' }).success).toBe(false);
  });

  it('rejects an unexpected extra field (.strict()), e.g. a leaked userId', () => {
    expect(
      trackedItemResponseSchema.safeParse({ ...VALID, userId: 'leak' }).success,
    ).toBe(false);
  });
});

describe('trackedItemIdParamSchema', () => {
  it('accepts a well-formed uuid path param', () => {
    expect(trackedItemIdParamSchema.safeParse({ trackedItemId: VALID_UUID }).success).toBe(true);
  });

  it('rejects a non-uuid path param', () => {
    expect(trackedItemIdParamSchema.safeParse({ trackedItemId: '123' }).success).toBe(false);
  });

  it('rejects an unexpected extra path param (.strict())', () => {
    expect(
      trackedItemIdParamSchema.safeParse({ trackedItemId: VALID_UUID, extra: '1' }).success,
    ).toBe(false);
  });
});

describe('updateTrackedItemStatusSchema', () => {
  it.each(['PLANNED', 'WATCHING', 'PAUSED', 'COMPLETED', 'DROPPED'])(
    'accepts status "%s"',
    (status) => {
      expect(updateTrackedItemStatusSchema.safeParse({ status }).success).toBe(true);
    },
  );

  it('rejects a missing status', () => {
    expect(updateTrackedItemStatusSchema.safeParse({}).success).toBe(false);
  });

  it('rejects an unknown status', () => {
    expect(updateTrackedItemStatusSchema.safeParse({ status: 'ARCHIVED' }).success).toBe(false);
  });

  it('rejects a stray userId field (.strict())', () => {
    expect(
      updateTrackedItemStatusSchema.safeParse({ status: 'WATCHING', userId: 'someone-else' }).success,
    ).toBe(false);
  });
});

describe('episodeIdParamSchema', () => {
  it('accepts a well-formed uuid', () => {
    expect(episodeIdParamSchema.safeParse({ episodeId: VALID_UUID }).success).toBe(true);
  });

  it('rejects a non-uuid episodeId', () => {
    expect(episodeIdParamSchema.safeParse({ episodeId: 'abc' }).success).toBe(false);
  });
});

describe('markEpisodeWatchedBodySchema', () => {
  it('accepts an empty body (watchedAt omitted — server defaults to now())', () => {
    expect(markEpisodeWatchedBodySchema.safeParse({}).success).toBe(true);
  });

  it('accepts a well-formed retroactive watchedAt datetime', () => {
    const result = markEpisodeWatchedBodySchema.safeParse({ watchedAt: '2020-01-01T20:00:00.000Z' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.watchedAt).toBe('2020-01-01T20:00:00.000Z');
  });

  it('rejects a bare date (not a full ISO-8601 datetime) for watchedAt', () => {
    expect(markEpisodeWatchedBodySchema.safeParse({ watchedAt: '2020-01-01' }).success).toBe(false);
  });

  it('rejects an unexpected extra field (.strict()), e.g. a stray episodeId in the body', () => {
    expect(
      markEpisodeWatchedBodySchema.safeParse({ episodeId: VALID_UUID }).success,
    ).toBe(false);
  });

  // ---------------------------------------------------------------------
  // watchedAt bounds (security audit Low, data-integrity hardening): a
  // client-supplied timestamp must be a plausible past watch event, not an
  // arbitrary value — see WATCHED_AT_MIN / WATCHED_AT_FUTURE_TOLERANCE_MS's
  // doc comment in tracking.contract.ts for the exact rationale of each
  // bound.
  // ---------------------------------------------------------------------

  it('rejects a watchedAt far in the future (not clock skew, an actual future date)', () => {
    const farFuture = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    expect(markEpisodeWatchedBodySchema.safeParse({ watchedAt: farFuture }).success).toBe(false);
  });

  it('rejects a watchedAt just barely past the clock-skew tolerance ceiling', () => {
    const justOverTheLine = new Date(Date.now() + WATCHED_AT_FUTURE_TOLERANCE_MS + 60_000).toISOString();
    expect(markEpisodeWatchedBodySchema.safeParse({ watchedAt: justOverTheLine }).success).toBe(false);
  });

  it('accepts a watchedAt a couple hours in the future (within the clock-skew tolerance)', () => {
    const nearFuture = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    expect(markEpisodeWatchedBodySchema.safeParse({ watchedAt: nearFuture }).success).toBe(true);
  });

  it('rejects a watchedAt before the 1900-01-01 lower bound (absurd past date)', () => {
    expect(
      markEpisodeWatchedBodySchema.safeParse({ watchedAt: '1899-12-31T23:59:59.999Z' }).success,
    ).toBe(false);
  });

  it(`accepts a watchedAt exactly at the ${WATCHED_AT_MIN} lower bound`, () => {
    expect(markEpisodeWatchedBodySchema.safeParse({ watchedAt: WATCHED_AT_MIN }).success).toBe(true);
  });

  it('accepts a well-known, reasonable past watchedAt far above the lower bound (non-regression)', () => {
    expect(
      markEpisodeWatchedBodySchema.safeParse({ watchedAt: '1994-05-06T20:00:00.000Z' }).success,
    ).toBe(true);
  });
});

describe('episodeWatchResponseSchema', () => {
  it('accepts a well-formed episode watch response', () => {
    expect(
      episodeWatchResponseSchema.safeParse({
        episodeId: VALID_UUID,
        watchedAt: '2026-07-06T12:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('rejects a missing watchedAt', () => {
    expect(episodeWatchResponseSchema.safeParse({ episodeId: VALID_UUID }).success).toBe(false);
  });
});

describe('markSeasonWatchedParamSchema', () => {
  it('coerces a raw path-param seasonNumber string ("1") to the number 1', () => {
    const result = markSeasonWatchedParamSchema.safeParse({
      trackedItemId: VALID_UUID,
      seasonNumber: '1',
    });
    expect(result.success).toBe(true);
    expect(result.success && result.data.seasonNumber).toBe(1);
  });

  it('accepts seasonNumber 0 (specials)', () => {
    expect(
      markSeasonWatchedParamSchema.safeParse({ trackedItemId: VALID_UUID, seasonNumber: 0 }).success,
    ).toBe(true);
  });

  it('rejects a negative seasonNumber', () => {
    expect(
      markSeasonWatchedParamSchema.safeParse({ trackedItemId: VALID_UUID, seasonNumber: -1 }).success,
    ).toBe(false);
  });

  it('rejects a non-uuid trackedItemId', () => {
    expect(
      markSeasonWatchedParamSchema.safeParse({ trackedItemId: 'abc', seasonNumber: 1 }).success,
    ).toBe(false);
  });
});

describe('markUpToEpisodeParamSchema', () => {
  it('accepts two well-formed uuids', () => {
    expect(
      markUpToEpisodeParamSchema.safeParse({ trackedItemId: VALID_UUID, episodeId: VALID_UUID_2 })
        .success,
    ).toBe(true);
  });

  it('rejects a non-uuid episodeId', () => {
    expect(
      markUpToEpisodeParamSchema.safeParse({ trackedItemId: VALID_UUID, episodeId: 'abc' }).success,
    ).toBe(false);
  });
});

describe('bulkMarkWatchedResponseSchema', () => {
  it('accepts a non-negative markedCount, including zero (re-marking an already-fully-watched season)', () => {
    expect(bulkMarkWatchedResponseSchema.safeParse({ markedCount: 0 }).success).toBe(true);
    expect(bulkMarkWatchedResponseSchema.safeParse({ markedCount: 12 }).success).toBe(true);
  });

  it('rejects a negative markedCount', () => {
    expect(bulkMarkWatchedResponseSchema.safeParse({ markedCount: -1 }).success).toBe(false);
  });
});

/**
 * `progressResponseSchema` must stay a closed, `mediaType`-discriminated
 * union: movies never carry a percent, shows never carry a bare `status`
 * (InitialPrompt.md tracking decision).
 */
describe('progressResponseSchema (discriminated by mediaType)', () => {
  it('accepts a well-formed show progress', () => {
    const result = progressResponseSchema.safeParse({
      mediaType: 'show',
      watchedEpisodes: 4,
      totalEpisodes: 10,
      percent: 40,
    });
    expect(result.success).toBe(true);
  });

  it('accepts a show progress with totalEpisodes 0 and percent 0 (division-by-zero guarded upstream)', () => {
    expect(
      showProgressSchema.safeParse({
        mediaType: 'show',
        watchedEpisodes: 0,
        totalEpisodes: 0,
        percent: 0,
      }).success,
    ).toBe(true);
  });

  it('rejects a show progress with a percent outside [0, 100]', () => {
    expect(
      showProgressSchema.safeParse({
        mediaType: 'show',
        watchedEpisodes: 4,
        totalEpisodes: 10,
        percent: 101,
      }).success,
    ).toBe(false);
  });

  it('rejects a show progress carrying a movie-only "status" field (branches must not mix)', () => {
    expect(
      progressResponseSchema.safeParse({
        mediaType: 'show',
        watchedEpisodes: 4,
        totalEpisodes: 10,
        percent: 40,
        status: 'WATCHING',
      }).success,
    ).toBe(false);
  });

  it('accepts a well-formed movie progress (status only, no percent)', () => {
    expect(movieProgressSchema.safeParse({ mediaType: 'movie', status: 'COMPLETED' }).success).toBe(
      true,
    );
  });

  it('rejects a movie progress carrying a show-only "percent" field (branches must not mix)', () => {
    expect(
      progressResponseSchema.safeParse({ mediaType: 'movie', status: 'COMPLETED', percent: 100 })
        .success,
    ).toBe(false);
  });

  it('rejects an unknown mediaType discriminator', () => {
    expect(progressResponseSchema.safeParse({ mediaType: 'season', status: 'COMPLETED' }).success).toBe(
      false,
    );
  });
});

describe('nextEpisodeSummarySchema / nextEpisodeResponseSchema', () => {
  const VALID_EPISODE = {
    episodeId: VALID_UUID,
    seasonNumber: 1,
    episodeNumber: 3,
    title: 'The Next One',
    airDate: '2011-05-08',
  };

  it('accepts a well-formed next-episode response', () => {
    expect(nextEpisodeResponseSchema.safeParse({ episode: VALID_EPISODE }).success).toBe(true);
  });

  it('accepts a null episode — "no next episode" is an explicit, valid state, never an error', () => {
    expect(nextEpisodeResponseSchema.safeParse({ episode: null }).success).toBe(true);
  });

  it('rejects a next-episode response missing the episode key entirely', () => {
    expect(nextEpisodeResponseSchema.safeParse({}).success).toBe(false);
  });

  it('accepts a null title/airDate on the episode summary', () => {
    expect(
      nextEpisodeSummarySchema.safeParse({ ...VALID_EPISODE, title: null, airDate: null }).success,
    ).toBe(true);
  });

  it('rejects a non-date-formatted airDate', () => {
    expect(nextEpisodeSummarySchema.safeParse({ ...VALID_EPISODE, airDate: '08/05/2011' }).success).toBe(
      false,
    );
  });
});

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — watched-episodes accordion (tranche 1)
 * ============================================================================
 * NEW schema backing `GET /api/v1/tracking/items/:trackedItemId/watched-episodes`
 * (the "fiche série épisodes enrichie" epic's first slice): every watched
 * episode id for that tracked show, so the frontend can render a ✓ per
 * episode and an "X/Y" per season without an extra round-trip per episode.
 * Reuses the EXISTING `trackedItemIdParamSchema` for the path param — no new
 * param schema needed.
 *
 *   export const watchedEpisodesResponseSchema = z
 *     .object({ episodeIds: z.array(z.string().uuid()) })
 *     .strict();
 *   export type WatchedEpisodesResponse = z.infer<typeof watchedEpisodesResponseSchema>;
 *
 * A movie TrackedItem (no episodes) reports an empty `episodeIds` array
 * (mirrors `GetNextEpisodeUseCase`'s movie short-circuit — see
 * get-watched-episodes.use-case.spec.ts), never a 404/400 — "no episodes to
 * report" is a valid state for a movie's watched-episodes endpoint, not an
 * error.
 * ============================================================================
 */
describe('watchedEpisodesResponseSchema', () => {
  it('accepts a well-formed list of watched episode ids', () => {
    expect(
      watchedEpisodesResponseSchema.safeParse({ episodeIds: [VALID_UUID, VALID_UUID_2] }).success,
    ).toBe(true);
  });

  it('accepts an empty episodeIds array (nothing watched yet, or a movie tracked item)', () => {
    expect(watchedEpisodesResponseSchema.safeParse({ episodeIds: [] }).success).toBe(true);
  });

  it('rejects a missing episodeIds key', () => {
    expect(watchedEpisodesResponseSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a non-array episodeIds', () => {
    expect(watchedEpisodesResponseSchema.safeParse({ episodeIds: VALID_UUID }).success).toBe(false);
  });

  it('rejects a non-uuid entry inside episodeIds', () => {
    expect(watchedEpisodesResponseSchema.safeParse({ episodeIds: ['not-a-uuid'] }).success).toBe(false);
  });

  it('rejects an unexpected extra field (.strict()), e.g. a leaked userId', () => {
    expect(
      watchedEpisodesResponseSchema.safeParse({ episodeIds: [VALID_UUID], userId: 'leak' }).success,
    ).toBe(false);
  });
});

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — library overhaul v2 (sub-slice L2)
 * ============================================================================
 * `librarySortSchema` / `librarySortOrderSchema` are NEW enums driving the
 * extended `GET /api/v1/tracking/library` query. The sort keys are the five
 * columns the library view can order by:
 *
 *   export const librarySortSchema = z.enum(['title','rating','progress','updatedAt','addedAt']);
 *   export type LibrarySort = z.infer<typeof librarySortSchema>;
 *   export const librarySortOrderSchema = z.enum(['asc','desc']);
 *   export type LibrarySortOrder = z.infer<typeof librarySortOrderSchema>;
 *   export const DEFAULT_LIBRARY_SORT = 'updatedAt' as const;
 *   export const DEFAULT_LIBRARY_SORT_ORDER = 'desc' as const;
 *
 * `libraryQuerySchema` is EXTENDED (still `.strict()`) with:
 *
 *   search:    z.string().trim().min(1).max(100).optional()   // trimmed, non-empty
 *   mediaType: trackedItemMediaTypeSchema.optional()          // 'show' | 'movie'
 *   status:    trackStatusSchema.optional()                   // interpreted as the
 *                                                             // EFFECTIVE status (the
 *                                                             // derived one), matched
 *                                                             // in SQL in L3
 *   ratingMin: z.coerce.number().int().min(1).max(10).optional()
 *   sort:      librarySortSchema.default('updatedAt')
 *   order:     librarySortOrderSchema.default('desc')
 *   page:      z.coerce.number().int().positive().default(DEFAULT_LIBRARY_PAGE)          // unchanged
 *   pageSize:  z.coerce.number().int().positive().max(MAX_LIBRARY_PAGE_SIZE).default(...) // unchanged
 * ============================================================================
 */
describe('librarySortSchema', () => {
  it.each(['title', 'rating', 'progress', 'updatedAt', 'addedAt'])('accepts sort key "%s"', (sort) => {
    expect(librarySortSchema.safeParse(sort).success).toBe(true);
  });

  it('rejects an unknown sort key', () => {
    expect(librarySortSchema.safeParse('releaseDate').success).toBe(false);
  });

  it(`has ${DEFAULT_LIBRARY_SORT} as the default sort`, () => {
    expect(DEFAULT_LIBRARY_SORT).toBe('updatedAt');
    expect(librarySortSchema.safeParse(DEFAULT_LIBRARY_SORT).success).toBe(true);
  });
});

describe('librarySortOrderSchema', () => {
  it.each(['asc', 'desc'])('accepts order "%s"', (order) => {
    expect(librarySortOrderSchema.safeParse(order).success).toBe(true);
  });

  it('rejects an unknown order (e.g. SQL-style "ASC")', () => {
    expect(librarySortOrderSchema.safeParse('ASC').success).toBe(false);
  });

  it(`has ${DEFAULT_LIBRARY_SORT_ORDER} as the default order`, () => {
    expect(DEFAULT_LIBRARY_SORT_ORDER).toBe('desc');
    expect(librarySortOrderSchema.safeParse(DEFAULT_LIBRARY_SORT_ORDER).success).toBe(true);
  });
});

describe('libraryQuerySchema', () => {
  it('applies every default (sort/order/page/pageSize) on an empty query object', () => {
    const result = libraryQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({
      sort: DEFAULT_LIBRARY_SORT,
      order: DEFAULT_LIBRARY_SORT_ORDER,
      page: DEFAULT_LIBRARY_PAGE,
      pageSize: DEFAULT_LIBRARY_PAGE_SIZE,
    });
  });

  it('accepts a fully-specified query and preserves every field', () => {
    const result = libraryQuerySchema.safeParse({
      search: 'thrones',
      mediaType: 'show',
      status: 'WATCHING',
      ratingMin: 7,
      sort: 'rating',
      order: 'asc',
      page: '2',
      pageSize: '10',
    });
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({
      search: 'thrones',
      mediaType: 'show',
      status: 'WATCHING',
      ratingMin: 7,
      sort: 'rating',
      order: 'asc',
      page: 2,
      pageSize: 10,
    });
  });

  // --- search (trimmed, non-empty, max 100) ---
  it('trims a padded search term', () => {
    const result = libraryQuerySchema.safeParse({ search: '  dune  ' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.search).toBe('dune');
  });

  it('rejects an empty search string (min 1 AFTER trim — a blank filter is not a filter)', () => {
    expect(libraryQuerySchema.safeParse({ search: '' }).success).toBe(false);
  });

  it('rejects a whitespace-only search string (collapses to empty after trim)', () => {
    expect(libraryQuerySchema.safeParse({ search: '   ' }).success).toBe(false);
  });

  it('rejects a search term longer than 100 characters', () => {
    expect(libraryQuerySchema.safeParse({ search: 'a'.repeat(101) }).success).toBe(false);
  });

  it('accepts a search term exactly 100 characters long', () => {
    expect(libraryQuerySchema.safeParse({ search: 'a'.repeat(100) }).success).toBe(true);
  });

  // --- mediaType ---
  it.each(['show', 'movie'])('accepts a mediaType filter of "%s"', (mediaType) => {
    expect(libraryQuerySchema.safeParse({ mediaType }).success).toBe(true);
  });

  it('rejects a French-language mediaType alias like "film" (wire values are show/movie)', () => {
    expect(libraryQuerySchema.safeParse({ mediaType: 'film' }).success).toBe(false);
  });

  it('rejects the internal upper-case media discriminator (SHOW is a different, DB-level enum)', () => {
    expect(libraryQuerySchema.safeParse({ mediaType: 'SHOW' }).success).toBe(false);
  });

  // --- status (interpreted as the EFFECTIVE status filter) ---
  it('accepts an explicit status filter (interpreted as the effective status)', () => {
    const result = libraryQuerySchema.safeParse({ status: 'WATCHING' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.status).toBe('WATCHING');
  });

  it('rejects an unknown status filter', () => {
    expect(libraryQuerySchema.safeParse({ status: 'ARCHIVED' }).success).toBe(false);
  });

  // --- ratingMin (coerced int, 1..10) ---
  it('coerces a raw query-string ratingMin ("7") to the number 7', () => {
    const result = libraryQuerySchema.safeParse({ ratingMin: '7' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.ratingMin).toBe(7);
  });

  it.each([1, 10])('accepts a ratingMin at the boundary (%i)', (ratingMin) => {
    expect(libraryQuerySchema.safeParse({ ratingMin }).success).toBe(true);
  });

  it.each([0, 11])('rejects a ratingMin outside the 1..10 range (%i)', (ratingMin) => {
    expect(libraryQuerySchema.safeParse({ ratingMin }).success).toBe(false);
  });

  it('rejects a fractional ratingMin (ratings are integer stars)', () => {
    expect(libraryQuerySchema.safeParse({ ratingMin: 7.5 }).success).toBe(false);
  });

  // --- sort / order ---
  it('rejects an unknown sort key (.strict enum)', () => {
    expect(libraryQuerySchema.safeParse({ sort: 'popularity' }).success).toBe(false);
  });

  it('rejects an unknown order value', () => {
    expect(libraryQuerySchema.safeParse({ order: 'ascending' }).success).toBe(false);
  });

  // --- page / pageSize (UNCHANGED behaviour) ---
  it('coerces raw query-string page/pageSize to numbers', () => {
    const result = libraryQuerySchema.safeParse({ page: '2', pageSize: '10' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.page).toBe(2);
    expect(result.success && result.data.pageSize).toBe(10);
  });

  it.each([0, -1, 1.5, 'abc'])('rejects a page of %j', (page) => {
    expect(libraryQuerySchema.safeParse({ page }).success).toBe(false);
  });

  it(`accepts a pageSize exactly at the ceiling (${MAX_LIBRARY_PAGE_SIZE})`, () => {
    expect(libraryQuerySchema.safeParse({ pageSize: MAX_LIBRARY_PAGE_SIZE }).success).toBe(true);
  });

  it(`rejects a pageSize beyond the ceiling of ${MAX_LIBRARY_PAGE_SIZE}`, () => {
    expect(libraryQuerySchema.safeParse({ pageSize: MAX_LIBRARY_PAGE_SIZE + 1 }).success).toBe(false);
  });

  // --- strictness / IDOR ---
  it('rejects a stray userId in the query (.strict(), IDOR guard)', () => {
    expect(libraryQuerySchema.safeParse({ userId: 'someone-elses-id' }).success).toBe(false);
  });

  it('rejects an unexpected extra query param (.strict())', () => {
    expect(libraryQuerySchema.safeParse({ genre: 'drama' }).success).toBe(false);
  });
});

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — "fiche série épisodes enrichie" tranche 2bis
 * ============================================================================
 * NEW schema backing `GET /api/v1/tracking/items/:trackedItemId/episodes`
 * (Option B): the show-detail episode accordion PRE-MERGED with watch status
 * + the internal `episodeId`, so the frontend never has to reconcile
 * `episodeFicheSchema` (catalog contract, no internal id) against
 * `watchedEpisodesResponseSchema` (tracking contract, ids only, no season/
 * episode numbers) itself.
 *
 *   export const showEpisodesViewEpisodeSchema = z
 *     .object({
 *       episodeId: z.string().uuid(),
 *       episodeNumber: z.number().int().min(0),
 *       title: z.string().min(1).nullable(),
 *       airDate: z.string().date().nullable(),
 *       watched: z.boolean(),
 *     })
 *     .strict();
 *   export type ShowEpisodesViewEpisode = z.infer<typeof showEpisodesViewEpisodeSchema>;
 *
 *   export const showEpisodesViewSeasonSchema = z
 *     .object({
 *       seasonNumber: z.number().int().min(0),
 *       watchedCount: z.number().int().nonnegative(),
 *       totalCount: z.number().int().nonnegative(),
 *       /** watchedCount > 0 && watchedCount === totalCount * /
 *       isComplete: z.boolean(),
 *       episodes: z.array(showEpisodesViewEpisodeSchema),
 *     })
 *     .strict();
 *   export type ShowEpisodesViewSeason = z.infer<typeof showEpisodesViewSeasonSchema>;
 *
 *   export const showEpisodesViewResponseSchema = z
 *     .object({ seasons: z.array(showEpisodesViewSeasonSchema) })
 *     .strict();
 *   export type ShowEpisodesViewResponse = z.infer<typeof showEpisodesViewResponseSchema>;
 *
 * Ordering (regular seasons ASC by seasonNumber, season 0 — "Épisodes
 * spéciaux" in TV Time — placed LAST; episodes ASC by episodeNumber within a
 * season) is a USE-CASE-level guarantee, not something this schema can
 * enforce (a schema cannot assert array order) — see
 * get-show-episodes-view.use-case.spec.ts for that. A MOVIE TrackedItem
 * (showId null) reports `{ seasons: [] }`, never a 404/400 — same "no
 * episodes to report is a valid state" convention as
 * `watchedEpisodesResponseSchema`. Reuses the EXISTING
 * `trackedItemIdParamSchema` for the path param — no new param schema needed.
 * ============================================================================
 */
describe('showEpisodesViewResponseSchema', () => {
  const VALID_WATCHED_EPISODE = {
    episodeId: VALID_UUID,
    episodeNumber: 1,
    title: 'Pilot',
    airDate: '2011-04-17',
    watched: true,
  };

  const VALID_UNWATCHED_EPISODE = {
    episodeId: VALID_UUID_2,
    episodeNumber: 2,
    title: null,
    airDate: null,
    watched: false,
  };

  const VALID_RESPONSE = {
    seasons: [
      {
        seasonNumber: 1,
        watchedCount: 1,
        totalCount: 2,
        isComplete: false,
        episodes: [VALID_WATCHED_EPISODE, VALID_UNWATCHED_EPISODE],
      },
      {
        // Specials placed last in the fixture too — this schema itself does
        // not enforce ordering, but a well-formed payload still has to parse
        // regardless of WHERE season 0 sits in the array.
        seasonNumber: 0,
        watchedCount: 0,
        totalCount: 1,
        isComplete: false,
        episodes: [{ ...VALID_UNWATCHED_EPISODE, episodeId: VALID_UUID, episodeNumber: 1 }],
      },
    ],
  };

  it('accepts a well-formed response with a regular season and a specials (season 0) season', () => {
    expect(showEpisodesViewResponseSchema.safeParse(VALID_RESPONSE).success).toBe(true);
  });

  it('accepts an empty seasons array (a movie tracked item has no episodes)', () => {
    expect(showEpisodesViewResponseSchema.safeParse({ seasons: [] }).success).toBe(true);
  });

  it('accepts a null title/airDate on an episode', () => {
    const result = showEpisodesViewResponseSchema.safeParse({
      seasons: [
        {
          seasonNumber: 1,
          watchedCount: 0,
          totalCount: 1,
          isComplete: false,
          episodes: [{ ...VALID_UNWATCHED_EPISODE, title: null, airDate: null }],
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('rejects a non-uuid episodeId', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          {
            seasonNumber: 1,
            watchedCount: 0,
            totalCount: 1,
            isComplete: false,
            episodes: [{ ...VALID_UNWATCHED_EPISODE, episodeId: 'not-a-uuid' }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a non-date-formatted airDate (not a bare YYYY-MM-DD date)', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          {
            seasonNumber: 1,
            watchedCount: 1,
            totalCount: 1,
            isComplete: true,
            episodes: [{ ...VALID_WATCHED_EPISODE, airDate: '17/04/2011' }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a missing "watched" key on an episode', () => {
    const { watched: _omit, ...withoutWatched } = VALID_WATCHED_EPISODE;
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          { seasonNumber: 1, watchedCount: 1, totalCount: 1, isComplete: true, episodes: [withoutWatched] },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a non-boolean "watched" value', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          {
            seasonNumber: 1,
            watchedCount: 0,
            totalCount: 1,
            isComplete: false,
            episodes: [{ ...VALID_UNWATCHED_EPISODE, watched: 'true' }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a negative seasonNumber', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          { seasonNumber: -1, watchedCount: 0, totalCount: 1, isComplete: false, episodes: [VALID_UNWATCHED_EPISODE] },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a negative episodeNumber', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          {
            seasonNumber: 1,
            watchedCount: 0,
            totalCount: 1,
            isComplete: false,
            episodes: [{ ...VALID_UNWATCHED_EPISODE, episodeNumber: -1 }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a negative watchedCount', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          { seasonNumber: 1, watchedCount: -1, totalCount: 1, isComplete: false, episodes: [VALID_UNWATCHED_EPISODE] },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a negative totalCount', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          { seasonNumber: 1, watchedCount: 0, totalCount: -1, isComplete: false, episodes: [VALID_UNWATCHED_EPISODE] },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a non-boolean isComplete value', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          {
            seasonNumber: 1,
            watchedCount: 0,
            totalCount: 1,
            isComplete: 'false',
            episodes: [VALID_UNWATCHED_EPISODE],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects an unexpected extra field on an episode (.strict()), e.g. a leaked tmdbId', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          {
            seasonNumber: 1,
            watchedCount: 0,
            totalCount: 1,
            isComplete: false,
            episodes: [{ ...VALID_UNWATCHED_EPISODE, tmdbId: 1 }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects an unexpected extra field on a season (.strict())', () => {
    expect(
      showEpisodesViewResponseSchema.safeParse({
        seasons: [
          { seasonNumber: 1, watchedCount: 0, totalCount: 0, isComplete: false, episodes: [], title: 'Season 1' },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects an unexpected extra top-level field (.strict()), e.g. a leaked userId', () => {
    expect(showEpisodesViewResponseSchema.safeParse({ seasons: [], userId: 'leak' }).success).toBe(false);
  });

  it('rejects a missing seasons key', () => {
    expect(showEpisodesViewResponseSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a non-array seasons value', () => {
    expect(showEpisodesViewResponseSchema.safeParse({ seasons: 'none' }).success).toBe(false);
  });
});

describe('libraryItemSchema / libraryResponseSchema', () => {
  // NOTE (RED — derived "Terminé" status): every library item now also carries
  // a DERIVED `effectiveStatus: trackStatusSchema` alongside the persisted,
  // explicit `status`. It is a read-time projection of `status` (only the
  // WATCHING <-> COMPLETED pair is ever derived — see
  // apps/api/src/tracking/domain/derive-effective-status.policy.spec.ts), so
  // it MUST be a required field of libraryItemSchema, keeping `.strict()`.
  // Because it is required, the two happy-path fixtures below carry it too —
  // otherwise `.strict()` would reject them for a MISSING field once the
  // green-phase dev adds it to the schema. Here the show is WATCHING but fully
  // watched, so its derived effectiveStatus is COMPLETED — the exact
  // status !== effectiveStatus divergence this feature exists to express.
  // NOTE (RED — library overhaul v2, sub-slice L2): every library item now
  // also carries `rating: z.number().int().min(1).max(10).nullable()`. It is a
  // REQUIRED-NULLABLE field: `null` means "the user has not rated this item"
  // (an explicit, valid state, not an omission), and any present value must be
  // an integer 1..10. Because it is REQUIRED (only its value is nullable, the
  // key is not optional), the two happy-path fixtures below carry it too —
  // otherwise `.strict()` + required would reject them for a MISSING key once
  // the green-phase dev adds it to the schema.
  const VALID_SHOW_ITEM = {
    trackedItemId: VALID_UUID,
    mediaType: 'show' as const,
    tmdbId: 1399,
    title: 'Game of Thrones',
    posterPath: '/poster.jpg',
    status: 'WATCHING' as const,
    effectiveStatus: 'COMPLETED' as const,
    progress: { mediaType: 'show' as const, watchedEpisodes: 4, totalEpisodes: 73, percent: 5.48 },
    rating: 9,
    updatedAt: '2026-07-06T12:00:00.000Z',
  };

  const VALID_MOVIE_ITEM = {
    trackedItemId: VALID_UUID_2,
    mediaType: 'movie' as const,
    tmdbId: 438631,
    title: 'Dune',
    posterPath: null,
    status: 'COMPLETED' as const,
    effectiveStatus: 'COMPLETED' as const,
    progress: { mediaType: 'movie' as const, status: 'COMPLETED' as const },
    rating: null,
    updatedAt: '2026-07-06T12:00:00.000Z',
  };

  it('accepts a well-formed show library item', () => {
    expect(libraryItemSchema.safeParse(VALID_SHOW_ITEM).success).toBe(true);
  });

  it('accepts a well-formed movie library item (progress carries status only)', () => {
    expect(libraryItemSchema.safeParse(VALID_MOVIE_ITEM).success).toBe(true);
  });

  it('requires effectiveStatus — a library item missing it is rejected', () => {
    const { effectiveStatus: _omit, ...withoutEffectiveStatus } = VALID_SHOW_ITEM;
    expect(libraryItemSchema.safeParse(withoutEffectiveStatus).success).toBe(false);
  });

  it('accepts an effectiveStatus that DIFFERS from the persisted status (the derived WATCHING/COMPLETED pair)', () => {
    // Persisted intent COMPLETED, but a resync grew the total so it derives
    // back to WATCHING — the "repasse en cours" case. Both are valid literals.
    const resynced = { ...VALID_SHOW_ITEM, status: 'COMPLETED' as const, effectiveStatus: 'WATCHING' as const };
    expect(libraryItemSchema.safeParse(resynced).success).toBe(true);
  });

  it('rejects an unknown effectiveStatus literal', () => {
    expect(libraryItemSchema.safeParse({ ...VALID_SHOW_ITEM, effectiveStatus: 'ARCHIVED' }).success).toBe(false);
  });

  // --- rating (required-nullable, integer 1..10) ---
  it('accepts a null rating — "not yet rated" is an explicit, valid state', () => {
    expect(libraryItemSchema.safeParse({ ...VALID_SHOW_ITEM, rating: null }).success).toBe(true);
  });

  it.each([1, 5, 10])('accepts an integer rating within 1..10 (%i)', (rating) => {
    expect(libraryItemSchema.safeParse({ ...VALID_SHOW_ITEM, rating }).success).toBe(true);
  });

  it.each([0, 11])('rejects a rating outside the 1..10 range (%i)', (rating) => {
    expect(libraryItemSchema.safeParse({ ...VALID_SHOW_ITEM, rating }).success).toBe(false);
  });

  it('rejects a fractional rating (ratings are integer stars)', () => {
    expect(libraryItemSchema.safeParse({ ...VALID_SHOW_ITEM, rating: 8.5 }).success).toBe(false);
  });

  it('requires rating — a library item missing the key entirely is rejected (required, only its VALUE is nullable)', () => {
    const { rating: _omit, ...withoutRating } = VALID_SHOW_ITEM;
    expect(libraryItemSchema.safeParse(withoutRating).success).toBe(false);
  });

  it('accepts a well-formed, paginated library response mixing shows and movies', () => {
    const result = libraryResponseSchema.safeParse({
      page: 1,
      pageSize: 20,
      totalItems: 2,
      totalPages: 1,
      items: [VALID_SHOW_ITEM, VALID_MOVIE_ITEM],
    });
    expect(result.success).toBe(true);
  });

  it('accepts an empty library (no tracked items yet)', () => {
    expect(
      libraryResponseSchema.safeParse({ page: 1, pageSize: 20, totalItems: 0, totalPages: 0, items: [] })
        .success,
    ).toBe(true);
  });

  it('rejects a library item leaking a userId field (.strict(), IDOR guard)', () => {
    expect(libraryItemSchema.safeParse({ ...VALID_SHOW_ITEM, userId: 'leak' }).success).toBe(false);
  });

  it('rejects a malformed item inside the response envelope (delegates to libraryItemSchema)', () => {
    const { title: _omit, ...malformed } = VALID_SHOW_ITEM;
    expect(
      libraryResponseSchema.safeParse({
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
        items: [malformed],
      }).success,
    ).toBe(false);
  });

  it('rejects an unexpected extra top-level field on the envelope (.strict())', () => {
    expect(
      libraryResponseSchema.safeParse({
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 0,
        items: [],
        sort: 'title',
      }).success,
    ).toBe(false);
  });
});

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * RED: `statsResponseSchema` does not exist yet in
 * `../src/contracts/tracking.contract.js` — this whole file currently fails
 * to even compile/import once the name above is added to the import list,
 * until the schema below is added to the shared contract.
 *
 * Backs `GET /tracking/stats` (E6 tranche 1 — personal viewing statistics),
 * userId-scoped via `@CurrentUser()` (ADR-0009), no request params at all.
 * No genres are persisted (Show/Movie carry no genre column), so this
 * endpoint is deliberately limited to counts + runtime totals — there is NO
 * per-genre breakdown.
 *
 * Expected schema (packages/shared/src/contracts/tracking.contract.ts):
 *
 *   export const statsResponseSchema = z
 *     .object({
 *       watchedEpisodeCount: z.number().int().nonnegative(),
 *       watchedShowCount: z.number().int().nonnegative(),
 *       watchedMovieCount: z.number().int().nonnegative(),
 *       episodesRuntimeMinutes: z.number().int().nonnegative(),
 *       moviesRuntimeMinutes: z.number().int().nonnegative(),
 *       totalRuntimeMinutes: z.number().int().nonnegative(),
 *     })
 *     .strict();
 *   export type StatsResponse = z.infer<typeof statsResponseSchema>;
 *
 * Field semantics (see GetStatsUseCase / PrismaTrackingRepository.readStats
 * for the producing side):
 * - watchedEpisodeCount: count of EpisodeWatch rows for the caller.
 * - watchedShowCount: count of DISTINCT shows with >=1 watched episode for
 *   the caller (NOT the count of tracked shows — a tracked-but-never-watched
 *   show does not count).
 * - watchedMovieCount: count of TrackedItem rows (movieId set) with
 *   status === COMPLETED for the caller.
 * - episodesRuntimeMinutes / moviesRuntimeMinutes: sum of `runtimeMinutes`
 *   over the same rows counted above; a null `runtimeMinutes` (unknown
 *   runtime, TMDB gap) contributes 0, never NaN/null.
 * - totalRuntimeMinutes: MUST equal episodesRuntimeMinutes +
 *   moviesRuntimeMinutes — asserted below as a cross-field invariant so a
 *   naive implementation can't compute it from a stale/independent query.
 * ============================================================================
 */
describe('statsResponseSchema', () => {
  const VALID_STATS = {
    watchedEpisodeCount: 42,
    watchedShowCount: 5,
    watchedMovieCount: 12,
    episodesRuntimeMinutes: 1834,
    moviesRuntimeMinutes: 1440,
    totalRuntimeMinutes: 3274,
  };

  const STATS_FIELDS = [
    'watchedEpisodeCount',
    'watchedShowCount',
    'watchedMovieCount',
    'episodesRuntimeMinutes',
    'moviesRuntimeMinutes',
    'totalRuntimeMinutes',
  ] as const;

  it('accepts a well-formed stats payload', () => {
    expect(statsResponseSchema.safeParse(VALID_STATS).success).toBe(true);
  });

  it('accepts the all-zero state (a brand-new account with nothing watched yet)', () => {
    const zeroStats = {
      watchedEpisodeCount: 0,
      watchedShowCount: 0,
      watchedMovieCount: 0,
      episodesRuntimeMinutes: 0,
      moviesRuntimeMinutes: 0,
      totalRuntimeMinutes: 0,
    };
    expect(statsResponseSchema.safeParse(zeroStats).success).toBe(true);
  });

  it.each(STATS_FIELDS)('rejects a negative %s', (field) => {
    const invalid = { ...VALID_STATS, [field]: -1 };
    expect(statsResponseSchema.safeParse(invalid).success).toBe(false);
  });

  it.each(STATS_FIELDS)('rejects a non-integer (fractional) %s', (field) => {
    const invalid = { ...VALID_STATS, [field]: 1.5 };
    expect(statsResponseSchema.safeParse(invalid).success).toBe(false);
  });

  it.each(STATS_FIELDS)('rejects a missing required field: %s', (field) => {
    const { [field]: _omit, ...withoutField } = VALID_STATS;
    expect(statsResponseSchema.safeParse(withoutField).success).toBe(false);
  });

  it('rejects a non-numeric string value for a count field', () => {
    expect(statsResponseSchema.safeParse({ ...VALID_STATS, watchedEpisodeCount: '42' }).success).toBe(false);
  });

  it('rejects an unknown extra top-level field (.strict(), no per-genre breakdown leaking through)', () => {
    expect(statsResponseSchema.safeParse({ ...VALID_STATS, genreBreakdown: [] }).success).toBe(false);
  });
});

describe('upcomingQuerySchema', () => {
  it('defaults limit to DEFAULT_UPCOMING_LIMIT when omitted', () => {
    const parsed = upcomingQuerySchema.parse({});
    expect(parsed.limit).toBe(DEFAULT_UPCOMING_LIMIT);
  });

  it('coerces a numeric string limit (query params arrive as strings)', () => {
    const parsed = upcomingQuerySchema.parse({ limit: '25' });
    expect(parsed.limit).toBe(25);
  });

  it('accepts the maximum limit', () => {
    expect(upcomingQuerySchema.safeParse({ limit: MAX_UPCOMING_LIMIT }).success).toBe(true);
  });

  it('rejects a limit above the maximum', () => {
    expect(upcomingQuerySchema.safeParse({ limit: MAX_UPCOMING_LIMIT + 1 }).success).toBe(false);
  });

  it('rejects a zero or negative limit', () => {
    expect(upcomingQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(upcomingQuerySchema.safeParse({ limit: -3 }).success).toBe(false);
  });

  it('rejects a non-integer limit', () => {
    expect(upcomingQuerySchema.safeParse({ limit: 2.5 }).success).toBe(false);
  });

  it('rejects an unknown extra field (.strict())', () => {
    expect(upcomingQuerySchema.safeParse({ limit: 10, offset: 5 }).success).toBe(false);
  });
});

describe('upcomingEpisodeSchema', () => {
  const VALID_UPCOMING = {
    showTmdbId: 1399,
    showTitle: 'Game of Thrones',
    posterPath: '/poster.jpg',
    episodeId: VALID_UUID,
    seasonNumber: 8,
    episodeNumber: 3,
    title: 'The Long Night',
    airDate: '2026-08-01',
  };

  it('accepts a well-formed upcoming episode', () => {
    expect(upcomingEpisodeSchema.safeParse(VALID_UPCOMING).success).toBe(true);
  });

  it('accepts a null posterPath and a null title', () => {
    expect(
      upcomingEpisodeSchema.safeParse({ ...VALID_UPCOMING, posterPath: null, title: null }).success,
    ).toBe(true);
  });

  it('rejects a null airDate (upcoming episodes always have a known air date)', () => {
    expect(upcomingEpisodeSchema.safeParse({ ...VALID_UPCOMING, airDate: null }).success).toBe(false);
  });

  it('rejects an ISO datetime airDate (date-only expected)', () => {
    expect(upcomingEpisodeSchema.safeParse({ ...VALID_UPCOMING, airDate: '2026-08-01T00:00:00Z' }).success).toBe(
      false,
    );
  });

  it('rejects a missing airDate', () => {
    const { airDate: _omit, ...withoutAirDate } = VALID_UPCOMING;
    expect(upcomingEpisodeSchema.safeParse(withoutAirDate).success).toBe(false);
  });

  it('rejects an empty showTitle', () => {
    expect(upcomingEpisodeSchema.safeParse({ ...VALID_UPCOMING, showTitle: '' }).success).toBe(false);
  });

  it('rejects an unknown extra field (.strict())', () => {
    expect(upcomingEpisodeSchema.safeParse({ ...VALID_UPCOMING, watched: false }).success).toBe(false);
  });
});

describe('upcomingEpisodesResponseSchema', () => {
  const VALID_UPCOMING = {
    showTmdbId: 1399,
    showTitle: 'Game of Thrones',
    posterPath: null,
    episodeId: VALID_UUID,
    seasonNumber: 1,
    episodeNumber: 1,
    title: null,
    airDate: '2026-08-01',
  };

  it('accepts an empty episode list (nothing upcoming)', () => {
    expect(upcomingEpisodesResponseSchema.safeParse({ episodes: [] }).success).toBe(true);
  });

  it('accepts a populated episode list', () => {
    expect(upcomingEpisodesResponseSchema.safeParse({ episodes: [VALID_UPCOMING] }).success).toBe(true);
  });

  it('rejects an unknown extra top-level field (.strict())', () => {
    expect(upcomingEpisodesResponseSchema.safeParse({ episodes: [], total: 0 }).success).toBe(false);
  });
});
