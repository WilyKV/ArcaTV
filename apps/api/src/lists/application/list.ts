/**
 * The application layer's shared shape for a `List` row, reused by every
 * use-case's own repository port so they agree on field names without each
 * redeclaring the same interface.
 */
export interface ListRecord {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  coverImage?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The application layer's shared shape for a `ListItem` row. The database
 * enforces exactly one of `showId`, `movieId` and `seasonId`.
 */
export interface ListItemRecord {
  id: string;
  listId: string;
  showId: string | null;
  movieId: string | null;
  seasonId?: string | null;
  seasonNumber?: number;
  position: number;
  addedAt: Date;
  /**
   * Populated by `PrismaListsRepository`'s create()/join with the show/
   * movie's title/posterPath, so `ListsController` can build
   * `listItemResponseSchema`'s response WITHOUT a second round-trip. Optional
   * here (not part of the "expected contract" the use-case unit specs mock)
   * so add-list-item.use-case.spec.ts's leaner mocked records — which never
   * set these — still satisfy this type.
   */
  title?: string;
  frenchTitle?: string | null;
  posterPath?: string | null;
}
