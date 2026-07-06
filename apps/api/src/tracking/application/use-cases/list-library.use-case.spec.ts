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
 *     // null for a movie row (no episode concept); a number (possibly 0) for a show row.
 *     watchedEpisodes: number | null;
 *     totalEpisodes: number | null;
 *     updatedAt: Date;
 *   }
 *
 *   interface ListLibraryReaderPort {
 *     // MUST scope every query by userId, apply the optional status filter,
 *     // and apply a STABLE sort (e.g. ORDER BY updated_at DESC, id ASC as a
 *     // tie-breaker) before paginating — this use-case trusts the reader's
 *     // own ordering verbatim, it never re-sorts `items` itself.
 *     findPage(input: {
 *       userId: string;
 *       status?: TrackStatus;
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
 * ============================================================================
 */

interface LibraryRow {
  trackedItemId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  status: string;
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
});
