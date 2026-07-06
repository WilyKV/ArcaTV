import { describe, expect, it, jest } from '@jest/globals';

import { ListNotFoundError } from '../../domain/errors.js';
import { DeleteListUseCase } from './delete-list.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `DELETE /api/v1/lists/:listId` (204 No Content on success).
 *
 * Expected contract:
 *
 *   interface ListRecord {
 *     id: string; userId: string; name: string; description: string | null;
 *     createdAt: Date; updatedAt: Date;
 *   }
 *
 *   interface DeleteListRepositoryPort {
 *     findById(listId: string, userId: string): Promise<ListRecord | null>;
 *     delete(listId: string): Promise<void>;
 *   }
 *
 *   class DeleteListUseCase {
 *     constructor(deps: { listRepository: DeleteListRepositoryPort });
 *     execute(input: { userId: string; listId: string }): Promise<void>;
 *   }
 *
 * CASCADE: `ListItem.list` has `onDelete: Cascade` at the DB level
 * (prisma/schema.prisma) — deleting a `List` row deletes every `ListItem`
 * row that references it automatically. This use-case's `delete()` call
 * does NOT need to (and must NOT) separately delete the list's items itself
 * — see lists.integration-spec.ts's cascade-deletion test, which verifies
 * this at the DB level through `PrismaListsRepository` directly.
 *
 * Ownership / anti-enumeration: "doesn't exist" and "belongs to someone
 * else" both throw `ListNotFoundError` (404), never a 403.
 * ============================================================================
 */

interface ListRecord {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildRecord(overrides: Partial<ListRecord> = {}): ListRecord {
  return {
    id: 'list-1',
    userId: OWNER_ID,
    name: 'Feel-Good Shows',
    description: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const listRepository = {
    findById: jest.fn(
      (_listId: string, _userId: string): Promise<ListRecord | null> => Promise.resolve(buildRecord()),
    ),
    delete: jest.fn((_listId: string): Promise<void> => Promise.resolve(undefined)),
  };

  return { listRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): DeleteListUseCase {
  return new DeleteListUseCase(deps);
}

describe('DeleteListUseCase', () => {
  it('should delete the list when it belongs to the caller', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, listId: 'list-1' });

    expect(deps.listRepository.delete).toHaveBeenCalledWith('list-1');
  });

  it('should throw ListNotFoundError when no such list exists', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, listId: 'missing' })).rejects.toBeInstanceOf(
      ListNotFoundError,
    );
    expect(deps.listRepository.delete).not.toHaveBeenCalled();
  });

  it('should throw ListNotFoundError (never 403) when the list belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(buildRecord({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, listId: 'list-1' })).rejects.toBeInstanceOf(
      ListNotFoundError,
    );
    expect(deps.listRepository.delete).not.toHaveBeenCalled();
  });
});
