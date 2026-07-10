/**
 * T-e2: narrow write port for the import pipeline's movie-rating writes.
 * Deliberately NOT a reuse of `ratings`'s own concrete
 * `PrismaRatingsRepository` — same module-boundary discipline already
 * applied to `ImportFavoriteWriterPort`/`ImportWatchWriterPort` not
 * depending on `tracking`/`ratings`'s concrete classes.
 */
export interface ImportRatingWriterPort {
  upsertMovieRating(userId: string, movieId: string, score: number): Promise<void>;
}

export const IMPORT_RATING_WRITER = Symbol('IMPORT_RATING_WRITER');
