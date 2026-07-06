import { describe, expect, it, jest } from '@jest/globals';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/ratings`. Mirrors
 * apps/api/src/tracking/application/use-cases/list-library.use-case.ts's
 * pagination shape trait for trait: `userId` is threaded straight through to
 * the repository on EVERY call — there is no code path that reads another
 * user's rows. `ratingReader.findPage` owns scoping, the optional
 * `targetType` filter, and a STABLE sort (updatedAt DESC — see
 * `ratings.contract.ts`'s doc comment for why `updatedAt` stands in for a
 * "ratedAt" column the Rating model doesn't have); this use-case trusts its
 * ordering verbatim and never re-sorts `items` itself.
 *
 * Expected contract (apps/api/src/ratings/application/use-cases/list-ratings.use-case.ts):
 *
 *   interface RatingRow { id: string; targetType: RatingTargetType; ...; updatedAt: Date }
 *
 *   interface ListRatingsReaderPort {
 *     findPage(input: {
 *       userId: string;
 *       targetType?: RatingTargetType;
 *       page: number;
 *       pageSize: number;
 *     }): Promise<{ items: RatingRow[]; totalItems: number }>;
 *   }
 *
 *   class ListRatingsUseCase {
 *     constructor(deps: { ratingReader: ListRatingsReaderPort });
 *     execute(input: {
 *       userId: string;
 *       targetType?: RatingTargetType;
 *       page: number;
 *       pageSize: number;
 *     }): Promise<{ page: number; pageSize: number; totalItems: number; totalPages: number; items: RatingRow[] }>;
 *   }
 * ============================================================================
 */

import { ListRatingsUseCase } from './list-ratings.use-case.js';

interface RatingRow {
  id: string;
  targetType: 'show' | 'season' | 'episode' | 'movie';
  score: number;
  comment: string | null;
  updatedAt: Date;
}

const USER_ID = 'user-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function row(overrides: Partial<RatingRow> = {}): RatingRow {
  return { id: 'rating-1', targetType: 'show', score: 8, comment: null, updatedAt: NOW, ...overrides };
}

function createDeps() {
  const ratingReader = {
    findPage: jest.fn(
      (_input: { userId: string; targetType?: string; page: number; pageSize: number }): Promise<{
        items: RatingRow[];
        totalItems: number;
      }> => Promise.resolve({ items: [row()], totalItems: 1 }),
    ),
  };

  return { ratingReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ListRatingsUseCase {
  return new ListRatingsUseCase(deps);
}

describe('ListRatingsUseCase', () => {
  it('should scope the query strictly to the calling userId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(deps.ratingReader.findPage).toHaveBeenCalledWith(expect.objectContaining({ userId: USER_ID }));
  });

  it('should pass an explicit targetType filter through to the reader', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, targetType: 'episode', page: 1, pageSize: 20 });

    expect(deps.ratingReader.findPage).toHaveBeenCalledWith(expect.objectContaining({ targetType: 'episode' }));
  });

  it('should omit the targetType filter when none is supplied', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    const call = deps.ratingReader.findPage.mock.calls[0]?.[0];
    expect(call?.targetType).toBeUndefined();
  });

  it('should pass page/pageSize through unchanged and echo them on the response envelope', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 2, pageSize: 10 });

    expect(deps.ratingReader.findPage).toHaveBeenCalledWith(expect.objectContaining({ page: 2, pageSize: 10 }));
    expect(result.page).toBe(2);
    expect(result.pageSize).toBe(10);
  });

  it('should compute totalPages from totalItems and pageSize', async () => {
    const deps = createDeps();
    deps.ratingReader.findPage.mockResolvedValue({ items: [row()], totalItems: 45 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.totalPages).toBe(3);
  });

  it('should return an empty page (totalPages 0) for a user with no ratings yet', async () => {
    const deps = createDeps();
    deps.ratingReader.findPage.mockResolvedValue({ items: [], totalItems: 0 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result).toEqual({ page: 1, pageSize: 20, totalItems: 0, totalPages: 0, items: [] });
  });

  it("should preserve the reader's row order verbatim (stable sort is the reader's responsibility, never re-sorted here)", async () => {
    const deps = createDeps();
    const rows = [row({ id: 'c' }), row({ id: 'a' }), row({ id: 'b' })];
    deps.ratingReader.findPage.mockResolvedValue({ items: rows, totalItems: 3 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items.map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('should return ratings mixing all four target types unchanged', async () => {
    const deps = createDeps();
    const rows = [row({ id: 'r-show', targetType: 'show' }), row({ id: 'r-episode', targetType: 'episode' })];
    deps.ratingReader.findPage.mockResolvedValue({ items: rows, totalItems: 2 });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, page: 1, pageSize: 20 });

    expect(result.items.map((item) => item.targetType)).toEqual(['show', 'episode']);
  });
});
