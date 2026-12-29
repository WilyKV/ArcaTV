import { DuplicateListNameError } from '../../domain/errors.js';
import type { ListRecord } from '../list.js';

/**
 * Backs `POST /api/v1/lists`. `userId` ALWAYS comes from `@CurrentUser()`.
 * `isPublic` is NEVER accepted from the client — a newly created list always
 * has `isPublic: false` at the DB level (its Prisma column default).
 *
 * List name uniqueness is CASE-INSENSITIVE per user. Behavior: checks for an
 * existing list (case-insensitive) for this userId FIRST — if found, throws
 * `DuplicateListNameError` (409) and never calls `create`. This is a
 * defense-in-depth check-then-create (a genuine race still relies on the
 * DB's own case-insensitive UNIQUE index + a P2002 catch at the repository
 * layer), NOT the ADR-0010 "idempotent, no error" pattern
 * AddFavoriteUseCase/AddListItemUseCase use.
 */

export interface CreateListRepositoryPort {
  findByUserAndNameCaseInsensitive(userId: string, name: string): Promise<ListRecord | null>;
  create(input: { userId: string; name: string; description?: string; coverImage?: string }): Promise<ListRecord>;
}

export interface CreateListUseCaseDeps {
  listRepository: CreateListRepositoryPort;
}

export interface CreateListInput {
  userId: string;
  name: string;
  description?: string;
  coverImage?: string;
}

export class CreateListUseCase {
  constructor(private readonly deps: CreateListUseCaseDeps) {}

  async execute(input: CreateListInput): Promise<ListRecord> {
    const existing = await this.deps.listRepository.findByUserAndNameCaseInsensitive(input.userId, input.name);
    if (existing !== null) {
      throw new DuplicateListNameError();
    }
    return this.deps.listRepository.create({
      userId: input.userId,
      name: input.name,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.coverImage !== undefined ? { coverImage: input.coverImage } : {}),
    });
  }
}
