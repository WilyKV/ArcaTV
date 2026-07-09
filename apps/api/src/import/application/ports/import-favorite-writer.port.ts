/**
 * Write port for the `import` module's own favorite-show persistence.
 * Deliberately separate from `favorites`'s own repository: that repository's
 * `create` return shape is enriched for `FavoritesController`'s HTTP
 * response (show/movie title/posterPath), a concern the import pipeline has
 * no use for. See `apps/api/test/import-favorite-writer.integration-spec.ts`
 * for the full rationale and the exact contract pinned down by its tests.
 */
export interface ImportFavoriteWriterPort {
  upsertFavoriteShow(userId: string, showId: string): Promise<void>;
}

/**
 * DI token for `ImportFavoriteWriterPort` (an interface, erased at runtime,
 * cannot itself be a NestJS provider token).
 */
export const IMPORT_FAVORITE_WRITER = Symbol('IMPORT_FAVORITE_WRITER');
