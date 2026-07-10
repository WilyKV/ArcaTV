/**
 * Write port for the `import` module's own list persistence. Deliberately
 * separate from `lists`'s own repository/use-case: `CreateListUseCase` does
 * a (userId, name) case-insensitive pre-check and throws
 * `DuplicateListNameError` on collision — correct for an interactive
 * "Create list" HTTP endpoint, but wrong for an idempotent, re-runnable
 * import pass, which must REUSE the existing list, never throw. See
 * `apps/api/test/import-list-writer.integration-spec.ts` for the full
 * rationale and the exact contract pinned down by its tests.
 */
export interface ImportListWriterPort {
  findOrCreateListByName(userId: string, name: string): Promise<{ listId: string }>;
  upsertShowListItem(listId: string, showId: string): Promise<void>;
  upsertMovieListItem(listId: string, movieId: string): Promise<void>;
}

/**
 * DI token for `ImportListWriterPort` (an interface, erased at runtime,
 * cannot itself be a NestJS provider token).
 */
export const IMPORT_LIST_WRITER = Symbol('IMPORT_LIST_WRITER');
