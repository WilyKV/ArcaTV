import { describe, expect, it, jest } from '@jest/globals';

import { ListListsUseCase } from './list-lists.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/lists` — a SUMMARY view (id/name/description/itemCount),
 * NOT each list's items (that's `GetListUseCase`'s job, one list at a time).
 *
 * Expected contract:
 *
 *   interface ListSummaryRow {
 *     listId: string;
 *     name: string;
 *     description: string | null;
 *     itemCount: number;
 *     createdAt: Date;
 *     updatedAt: Date;
 *   }
 *
 *   interface ListListsReaderPort {
 *     // Scoped by userId, ordered createdAt DESC. `itemCount` MUST be
 *     // computed WITHOUT an N+1 query per list (e.g. a single grouped
 *     // COUNT, or Prisma's `_count` relation aggregate) — see
 *     // prisma-lists.repository.spec.ts's "no N+1" assertion, mirroring
 *     // PrismaTrackingRepository.findLibraryPage's own no-N+1 guarantee.
 *     findAllForUser(userId: string): Promise<ListSummaryRow[]>;
 *   }
 *
 *   class ListListsUseCase {
 *     constructor(deps: { listsReader: ListListsReaderPort });
 *     execute(input: { userId: string }): Promise<{ items: ListSummary[] }>; // packages/shared's ListResponse[]
 *   }
 * ============================================================================
 */

interface ListSummaryRow {
  listId: string;
  name: string;
  description: string | null;
  itemCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const USER_ID = 'user-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function summaryRow(overrides: Partial<ListSummaryRow> = {}): ListSummaryRow {
  return {
    listId: 'list-1',
    name: 'Feel-Good Shows',
    description: null,
    itemCount: 3,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const listsReader = {
    findAllForUser: jest.fn((_userId: string): Promise<ListSummaryRow[]> => Promise.resolve([summaryRow()])),
  };

  return { listsReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ListListsUseCase {
  return new ListListsUseCase(deps);
}

describe('ListListsUseCase', () => {
  it('should scope the query strictly to the calling userId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID });

    expect(deps.listsReader.findAllForUser).toHaveBeenCalledWith(USER_ID);
  });

  it('should return an empty list for a user with no lists yet', async () => {
    const deps = createDeps();
    deps.listsReader.findAllForUser.mockResolvedValue([]);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result).toEqual({ items: [] });
  });

  it("should preserve the reader's row order verbatim (this use-case never re-sorts)", async () => {
    const deps = createDeps();
    const rows = [summaryRow({ listId: 'c' }), summaryRow({ listId: 'a' }), summaryRow({ listId: 'b' })];
    deps.listsReader.findAllForUser.mockResolvedValue(rows);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result.items.map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('should map itemCount through untouched (0 for an empty list)', async () => {
    const deps = createDeps();
    deps.listsReader.findAllForUser.mockResolvedValue([summaryRow({ itemCount: 0 })]);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result.items[0]?.itemCount).toBe(0);
  });

  it('should map a null description through untouched', async () => {
    const deps = createDeps();
    deps.listsReader.findAllForUser.mockResolvedValue([summaryRow({ description: null })]);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result.items[0]?.description).toBeNull();
  });
});
