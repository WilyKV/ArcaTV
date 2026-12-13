import { describe, expect, it, jest } from '@jest/globals';

import { DuplicateListNameError } from '../../domain/errors.js';
import { CreateListUseCase } from './create-list.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `POST /api/v1/lists`. `userId` ALWAYS comes from `@CurrentUser()`.
 * `isPublic` is NEVER accepted from the client (deferred to v2 — see
 * packages/shared's `createListSchema`, which has no `isPublic` field at
 * all): a newly created list always has `isPublic: false` at the DB level
 * (its Prisma column default).
 *
 * NOTE: name uniqueness is CASE-INSENSITIVE per user (e.g. "Feel-Good Shows"
 * and "feel-good shows" collide) — see reader's contract below. This
 * requires a Prisma MIGRATION (prisma/schema.prisma's `List` model currently
 * has no such constraint) — either a `citext` column type, or a
 * `@@unique` on a generated `lower(name)` expression index added by hand in
 * a raw-SQL migration (mirrors how the show/movie exclusivity CHECK
 * constraints were hand-added — see prisma/migrations/.../migration.sql).
 * See lists.integration-spec.ts's doc comment for the exact migration this
 * unblocks.
 *
 * Expected contract:
 *
 *   interface ListRecord {
 *     id: string; userId: string; name: string; description: string | null;
 *     createdAt: Date; updatedAt: Date;
 *   }
 *
 *   interface CreateListRepositoryPort {
 *     // Case-insensitive lookup — implemented via `lower(name) = lower($1)`
 *     // (or citext equality) at the DB level, not a JS-side `.toLowerCase()`
 *     // comparison over an unbounded fetch-then-filter.
 *     findByUserAndNameCaseInsensitive(userId: string, name: string): Promise<ListRecord | null>;
 *     create(input: { userId: string; name: string; description?: string }): Promise<ListRecord>;
 *   }
 *
 *   class CreateListUseCase {
 *     constructor(deps: { listRepository: CreateListRepositoryPort });
 *     execute(input: { userId: string; name: string; description?: string }): Promise<ListRecord>;
 *   }
 *
 * Behavior: checks for an existing list (case-insensitive) for this userId
 * FIRST — if found, throws `DuplicateListNameError` (409) and never calls
 * `create`. This is a defense-in-depth check-then-create (a genuine race
 * still relies on the DB's own case-insensitive UNIQUE constraint + a P2002
 * catch at the repository layer — see prisma-lists.repository.spec /
 * lists.integration-spec.ts), NOT the ADR-0010 "idempotent, no error"
 * pattern AddFavoriteUseCase/AddListItemUseCase use: a duplicate list name is
 * a genuine conflict, never silently treated as success.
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

const USER_ID = 'user-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildRecord(overrides: Partial<ListRecord> = {}): ListRecord {
  return {
    id: 'list-1',
    userId: USER_ID,
    name: 'Feel-Good Shows',
    description: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const listRepository = {
    findByUserAndNameCaseInsensitive: jest.fn(
      (_userId: string, _name: string): Promise<ListRecord | null> => Promise.resolve(null),
    ),
    create: jest.fn(
      (input: { userId: string; name: string; description?: string }): Promise<ListRecord> =>
        Promise.resolve(buildRecord({ userId: input.userId, name: input.name, description: input.description ?? null })),
    ),
  };

  return { listRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): CreateListUseCase {
  return new CreateListUseCase(deps);
}

describe('CreateListUseCase', () => {
  it('should create a new list scoped to userId when no name collision exists', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, name: 'Feel-Good Shows' });

    expect(deps.listRepository.findByUserAndNameCaseInsensitive).toHaveBeenCalledWith(USER_ID, 'Feel-Good Shows');
    expect(deps.listRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID, name: 'Feel-Good Shows' }),
    );
    expect(result.name).toBe('Feel-Good Shows');
  });

  it('should pass an optional description through to create', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, name: 'Comfort Watches', description: 'Rewatch when sad' });

    expect(deps.listRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Rewatch when sad' }),
    );
  });

  it('should throw DuplicateListNameError when a list with the SAME name already exists for this user', async () => {
    const deps = createDeps();
    deps.listRepository.findByUserAndNameCaseInsensitive.mockResolvedValue(buildRecord());
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: USER_ID, name: 'Feel-Good Shows' })).rejects.toBeInstanceOf(
      DuplicateListNameError,
    );
    expect(deps.listRepository.create).not.toHaveBeenCalled();
  });

  it('should throw DuplicateListNameError for a name differing only by CASE ("feel-good shows" vs "Feel-Good Shows")', async () => {
    const deps = createDeps();
    deps.listRepository.findByUserAndNameCaseInsensitive.mockResolvedValue(buildRecord({ name: 'Feel-Good Shows' }));
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: USER_ID, name: 'feel-good shows' })).rejects.toBeInstanceOf(
      DuplicateListNameError,
    );
  });

  it('should allow two DIFFERENT users to each have a list with the same name', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: 'user-a', name: 'Shared Name' });
    await useCase.execute({ userId: 'user-b', name: 'Shared Name' });

    expect(deps.listRepository.create).toHaveBeenCalledTimes(2);
  });
});
