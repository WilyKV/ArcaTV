/**
 * The application layer's shared shape for a `Favorite` row, reused by every
 * use-case's own repository port so they agree on field names without each
 * redeclaring the same interface. `showId`/`movieId` are mutually exclusive
 * (exactly one set), mirroring the `Favorite` Prisma model's own CHECK
 * constraint — see apps/api/src/tracking/application/tracked-item.ts for the
 * identical rationale in the sibling module.
 */
export interface FavoriteRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  createdAt: Date;
  /**
   * Populated by `PrismaFavoritesRepository`'s create() via a Prisma
   * `include` of the show/movie relation, so `FavoritesController` can build
   * `favoriteResponseSchema`'s response WITHOUT a second round-trip. Optional
   * here (not part of the "expected contract" the use-case unit specs mock)
   * so add-favorite.use-case.spec.ts / remove-favorite.use-case.spec.ts's
   * leaner mocked records — which never set these — still satisfy this type.
   */
  title?: string;
  posterPath?: string | null;
}
