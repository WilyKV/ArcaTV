/**
 * Backs `GET /api/v1/favorites`. `userId` is threaded straight through to the
 * repository on EVERY call — there is no code path that reads another user's
 * rows.
 *
 * Deliberately UNPAGINATED (contrast with tracking's `ListLibraryUseCase` /
 * lists' `GetListUseCase`): favorites is the "simple" module — a bounded,
 * small-cardinality personal set, not a paginated feed.
 */

export interface FavoriteRow {
  favoriteId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  createdAt: Date;
}

export interface ListFavoritesReaderPort {
  /**
   * MUST scope by userId AND apply a stable `ORDER BY created_at DESC, id
   * ASC` sort itself — this use-case trusts the reader's own ordering
   * verbatim, it never re-sorts `items` itself.
   */
  findAll(userId: string): Promise<FavoriteRow[]>;
}

export interface ListFavoritesUseCaseDeps {
  favoritesReader: ListFavoritesReaderPort;
}

export interface ListFavoritesInput {
  userId: string;
}

export interface FavoriteItemResult {
  id: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  createdAt: Date;
}

export interface ListFavoritesResult {
  items: FavoriteItemResult[];
}

function toFavoriteItem(row: FavoriteRow): FavoriteItemResult {
  return {
    id: row.favoriteId,
    mediaType: row.mediaType,
    tmdbId: row.tmdbId,
    title: row.title,
    posterPath: row.posterPath,
    createdAt: row.createdAt,
  };
}

export class ListFavoritesUseCase {
  constructor(private readonly deps: ListFavoritesUseCaseDeps) {}

  async execute(input: ListFavoritesInput): Promise<ListFavoritesResult> {
    const rows = await this.deps.favoritesReader.findAll(input.userId);
    return { items: rows.map((row) => toFavoriteItem(row)) };
  }
}
