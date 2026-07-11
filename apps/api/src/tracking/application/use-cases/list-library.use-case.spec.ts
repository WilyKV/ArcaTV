import { describe, expect, it, jest } from '@jest/globals';

import { ListLibraryUseCase } from './list-library.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/tracking/library`. `userId` is threaded straight through
 * to the repository on EVERY call — there is no code path that reads another
 * user's rows (apps/api/test/tracking-isolation.e2e-spec.ts additionally
 * locks this in at the HTTP layer, against a real Postgres).
 *
 * Expected contract:
 *
 *   interface LibraryRow {
 *     trackedItemId: string;
 *     mediaType: 'show' | 'movie';
 *     tmdbId: number;
 *     title: string;
 *     posterPath: string | null;
 *     status: TrackStatus;
 *     // Library overhaul v2 (L3): the persisted user rating, 1..10, or null
 *     // when the user has not rated the item. `toLibraryItem` echoes it onto
 *     // the LibraryItemResult's new required `rating` field verbatim.
 *     rating: number | null;
 *     // null for a movie row (no episode concept); a number (possibly 0) for a show row.
 *     watchedEpisodes: number | null;
 *     totalEpisodes: number | null;
 *     updatedAt: Date;
 *   }
 *
 *   interface ListLibraryReaderPort {
 *     // MUST scope every query by userId, apply every optional filter below,
 *     // and apply a STABLE sort (defaulting to updatedAt DESC, id ASC as a
 *     // tie-breaker) before paginating — this use-case trusts the reader's
 *     // own ordering verbatim, it never re-sorts `items` itself.
 *     //
 *     // Library overhaul v2 (L3): `findPage`'s input widens with `search`,
 *     // `mediaType`, `ratingMin`, `sort` and `order` (see @bingelog/shared's
 *     // libraryQuerySchema, already merged in L2). `status` here is — and
 *     // already was — interpreted as the EFFECTIVE (derived) status, not the
 *     // raw persisted column: e.g. `status: 'COMPLETED'` must match a
 *     // WATCHING show whose watched episodes == its total (see
 *     // derive-effective-status.policy.ts's SQL-parity note). This use-case
 *     // does NOT re-derive or re-check that itself — it forwards `status`
 *     // opaquely and trusts the reader/repository's SQL CASE ladder to filter
 *     // (and, for `sort: 'progress'`/`sort: 'rating'`, to sort) on the
 *     // computed value. The parity between that SQL ladder and
 *     // `deriveEffectiveStatus` is asserted at the repository level, against a
 *     // real Postgres, in tracking.integration-spec.ts — see the "effective
 *     // status filtering parity" describe block there for the exact matrix.
 *     findPage(input: {
 *       userId: string;
 *       status?: TrackStatus;
 *       search?: string;
 *       mediaType?: 'show' | 'movie';
 *       ratingMin?: number;
 *       sort: LibrarySort;
 *       order: 'asc' | 'desc';
 *       page: number;
 *       pageSize: number;
 *     }): Promise<{ items: LibraryRow[]; totalItems: number }>;
 *   }
 *
 *   class ListLibraryUseCase {
 *     constructor(deps: { libraryReader: ListLibraryReaderPort });
 *     execute(input: {
 *       userId: string;
 *       status?: TrackStatus;
 *       // Library overhaul v2 (L3): all four are OPTIONAL on the use-case's
 *       // own input (mirroring how `status` is already optional) — `sort`
 *       // and `order` default respectively to 'updatedAt' and 'desc' INSIDE
 *       // `execute()` itself when omitted, exactly like
 *       // @bingelog/shared's libraryQuerySchema defaults, so the reader
 *       // always receives a fully-resolved, non-optional `sort`/`order`
 *       // pair. (Whether the HTTP layer's Zod parsing has already resolved
 *       // these before they even reach the use-case is irrelevant here —
 *       // `execute()` must be correct standalone, the same way it already
 *       // computes `totalPages` itself rather than trusting a caller to.)
 *       search?: string;
 *       mediaType?: 'show' | 'movie';
 *       ratingMin?: number;
 *       sort?: LibrarySort;
 *       order?: 'asc' | 'desc';
 *       page: number;
 *       pageSize: number;
 *     }): Promise<{
 *       page: number;
 *       pageSize: number;
 *       totalItems: number;
 *       totalPages: number;
 *       items: LibraryItem[]; // packages/shared's LibraryItem, progress already computed
 *     }>;
 *   }
 *
 * Each row's `progress` is derived: a show row's `watchedEpisodes`/
 * `totalEpisodes` are run through the same `calculateShowProgress` policy
 * `GetProgressUseCase` uses (../../domain/progress-policy.ts); a movie row's
 * progress is `{ mediaType: 'movie', status: row.status }` — its
 * `watchedEpisodes`/`totalEpisodes` are ignored entirely.
 *
 * DERIVED effectiveStatus (RED — "Terminé" derived status):
 * `LibraryItemResult` gains an `effectiveStatus: TrackStatus` field, and
 * `toLibraryItem` computes it by calling the pure policy
 * `deriveEffectiveStatus(../../domain/derive-effective-status.policy.ts)`
 * with `{ status: row.status, mediaType: row.mediaType,
 * watchedEpisodes: row.watchedEpisodes ?? 0, totalEpisodes: row.totalEpisodes ?? 0 }`.
 * The persisted `status` is passed through UNCHANGED on the item; only the
 * NEW `effectiveStatus` reflects the derivation (WATCHING <-> COMPLETED). No
 * write ever happens here — this is a pure read-time projection, so a resync
 * that grows `totalEpisodes` flips `effectiveStatus` back to WATCHING on the
 * next call without any status write. See derive-effective-status.policy.spec.ts
 * for the full truth table.
 * ============================================================================
 */

interface LibraryRow {
  trackedItemId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  status: string;
  // NOTE (library overhaul v2, L3): LibraryRow gains `rating: number | null`
  // (persisted user rating 1..10, or null when unrated), which toLibraryItem
  // echoes onto LibraryItemResult's new required `rating` field. Coherent with
  // the documented reader contract above.
  rating: number | null;
  watchedEpisodes: number | null;
  totalEpisodes: number | null;
  updatedAt: Date;
}

const USER_ID = 'user-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function showRow(overrides: Partial<LibraryRow> = {}): LibraryRow {
  return {
    trackedItemId: 'item-show',
    mediaType: 'show',
    tmdbId: 1399,
    title: 'Game of Thrones',
    posterPath: '/poster.jpg',
    status: 'WATCHING',
    rating: null,
    watchedEpisodes: 4,
    totalEpisodes: 73,
    updatedAt: NOW,
    ...overrides,
  };
}

function movieRow(overrides: Partial<LibraryRow> = {}): LibraryRow {
  return {
    trackedItemId: 'item-movie',
    mediaType: 'movie',
    tmdbId: 438631,
    title: 'Dune',
    posterPath: null,
    status: 'COMPLETED',
    rating: null,
    watchedEpisodes: null,
    totalEpisodes: null,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const libraryReader = {
    findPage: jest.fn(
      (_input: {
        userId: string;
        status?: string;
        // Library overhaul v2 (L3): widened to match the reader contract
        // documented at the top of this file — `sort`/`order` are typed as
        // REQUIRED here because `execute()` must have already resolved their
        // defaults before calling the reader.
        search?: string;
        mediaType?: 'show' | 'movie';
        ratingMin?: number;
        sort: 'title' | 'rating' | 'progress' | 'updatedAt' | 'addedAt';
        order: 'asc' | 'desc';
        page: number;
        pageSize: number;
      }): Promise<{ items: LibraryRow[]; totalItems: number }> =>
        Promise.resolve({ items: [showRow(), movieRow()], totalItems: 2 }),
    ),
  };

  return { libraryReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ListLibraryUseCase {
  return new ListLibraryUseCase(deps);
}

describe('ListLibraryUseCase', () => {
  it('should scope the query strictly to the calling userId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
    );
  });

  it('should pass an explicit status filter through to the reader', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, status: 'WATCHING', page: 1, pageSize: 20 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'WATCHING' }),
    );
  });

  it('should omit the status filter when none is supplied', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    const call = deps.libraryReader.findPage.mock.calls[0]?.[0];
    expect(call?.status).toBeUndefined();
  });

  it('should pass page/pageSize through unchanged and echo them on the response envelope', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 2, pageSize: 10 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, pageSize: 10 }),
    );
    expect(result.page).toBe(2);
    expect(result.pageSize).toBe(10);
  });

  it('should compute totalPages from totalItems and pageSize', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({ items: [showRow()], totalItems: 45 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.totalPages).toBe(3);
  });

  it('should return an empty page (totalPages 0) for a user with no tracked items yet', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({ items: [], totalItems: 0 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result).toEqual({ page: 1, pageSize: 20, totalItems: 0, totalPages: 0, items: [] });
  });

  it("should preserve the reader's row order verbatim (stable sort is the reader's responsibility, this use-case never re-sorts)", async () => {
    const deps = createDeps();
    const rows = [showRow({ trackedItemId: 'c' }), showRow({ trackedItemId: 'a' }), showRow({ trackedItemId: 'b' })];
    deps.libraryReader.findPage.mockResolvedValue({ items: rows, totalItems: 3 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items.map((item) => item.trackedItemId)).toEqual(['c', 'a', 'b']);
  });

  it('should compute show progress (watched/total/percent) for a show row', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({
      items: [showRow({ watchedEpisodes: 4, totalEpisodes: 73 })],
      totalItems: 1,
    });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.progress).toEqual({
      mediaType: 'show',
      watchedEpisodes: 4,
      totalEpisodes: 73,
      percent: 5.48,
    });
  });

  it('should report movie progress as status-only, ignoring any watchedEpisodes/totalEpisodes on the row', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({ items: [movieRow({ status: 'DROPPED' })], totalItems: 1 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.progress).toEqual({ mediaType: 'movie', status: 'DROPPED' });
  });

  // ---------------------------------------------------------------------------
  // DERIVED effectiveStatus — the persisted `status` is always echoed
  // untouched; `effectiveStatus` is computed via deriveEffectiveStatus.
  // ---------------------------------------------------------------------------

  it('should derive effectiveStatus COMPLETED for a WATCHING show whose every known episode is watched, while echoing status WATCHING', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({
      items: [showRow({ status: 'WATCHING', watchedEpisodes: 24, totalEpisodes: 24 })],
      totalItems: 1,
    });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.effectiveStatus).toBe('COMPLETED');
    expect(result.items[0]?.status).toBe('WATCHING');
  });

  it('should derive effectiveStatus WATCHING for a COMPLETED show whose total grew past the watched count (resync), while echoing status COMPLETED', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({
      items: [showRow({ status: 'COMPLETED', watchedEpisodes: 24, totalEpisodes: 34 })],
      totalItems: 1,
    });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.effectiveStatus).toBe('WATCHING');
    expect(result.items[0]?.status).toBe('COMPLETED');
  });

  it('should keep a partially-watched WATCHING show as effectiveStatus WATCHING', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({
      items: [showRow({ status: 'WATCHING', watchedEpisodes: 4, totalEpisodes: 73 })],
      totalItems: 1,
    });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.effectiveStatus).toBe('WATCHING');
  });

  it('should report a movie row\'s effectiveStatus as its status verbatim (movies are never derived)', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({ items: [movieRow({ status: 'COMPLETED' })], totalItems: 1 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.effectiveStatus).toBe('COMPLETED');
    expect(result.items[0]?.status).toBe('COMPLETED');
  });

  it('should NOT derive COMPLETED when a WATCHING show\'s total is unknown (0) — effectiveStatus stays the persisted status', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({
      items: [showRow({ status: 'WATCHING', watchedEpisodes: 0, totalEpisodes: 0 })],
      totalItems: 1,
    });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.effectiveStatus).toBe('WATCHING');
  });

  // ---------------------------------------------------------------------------
  // Library overhaul v2 (L3): search / mediaType / ratingMin propagation.
  // ---------------------------------------------------------------------------

  it('should pass an explicit search term through to the reader', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, search: 'thrones', page: 1, pageSize: 20 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ search: 'thrones' }),
    );
  });

  it('should omit the search filter when none is supplied', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    const call = deps.libraryReader.findPage.mock.calls[0]?.[0];
    expect(call?.search).toBeUndefined();
  });

  it('should pass an explicit mediaType filter through to the reader', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, mediaType: 'movie', page: 1, pageSize: 20 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ mediaType: 'movie' }),
    );
  });

  it('should omit the mediaType filter when none is supplied', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    const call = deps.libraryReader.findPage.mock.calls[0]?.[0];
    expect(call?.mediaType).toBeUndefined();
  });

  it('should pass an explicit ratingMin filter through to the reader', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, ratingMin: 7, page: 1, pageSize: 20 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ ratingMin: 7 }),
    );
  });

  it('should omit the ratingMin filter when none is supplied', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    const call = deps.libraryReader.findPage.mock.calls[0]?.[0];
    expect(call?.ratingMin).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // Library overhaul v2 (L3): sort / order — default to updatedAt/desc,
  // otherwise pass the explicit values straight through.
  // ---------------------------------------------------------------------------

  it('should default sort to "updatedAt" and order to "desc" when neither is supplied', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'updatedAt', order: 'desc' }),
    );
  });

  it('should pass an explicit sort and order through to the reader, overriding the defaults', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, sort: 'rating', order: 'asc', page: 1, pageSize: 20 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'rating', order: 'asc' }),
    );
  });

  it('should default only the omitted one of sort/order, keeping the supplied one untouched', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, sort: 'progress', page: 1, pageSize: 20 });

    expect(deps.libraryReader.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'progress', order: 'desc' }),
    );
  });

  // ---------------------------------------------------------------------------
  // Library overhaul v2 (L3): rating passthrough — LibraryRow.rating is
  // echoed verbatim onto LibraryItemResult.rating, including null.
  // ---------------------------------------------------------------------------

  it("should echo a persisted rating onto the item's rating field", async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({ items: [showRow({ rating: 8 })], totalItems: 1 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.rating).toBe(8);
  });

  it('should echo rating as null when the item has not been rated', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({ items: [showRow({ rating: null })], totalItems: 1 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.rating).toBeNull();
  });

  it('should echo a persisted rating for a movie row the same way as for a show row', async () => {
    const deps = createDeps();
    deps.libraryReader.findPage.mockResolvedValue({ items: [movieRow({ rating: 10 })], totalItems: 1 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items[0]?.rating).toBe(10);
  });
});
