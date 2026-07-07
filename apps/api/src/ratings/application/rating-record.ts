import type { RatingTargetType } from '@bingelog/shared';

/**
 * Shared shape returned by every `RatingsRepositoryPort` method (mirrors
 * apps/api/src/tracking/application/tracked-item.ts). The four `*Id` columns
 * are mutually exclusive (exactly one is non-null) — enforced in the DB by
 * the `ratings_exactly_one_target` CHECK constraint (prisma/migrations/
 * 20260705193119_init/migration.sql).
 *
 * The four `*Tmdb*`/`*Number` fields are OPTIONAL: they are only populated
 * when the repository has the target's wire-level identity readily
 * available (e.g. via a Prisma `include`) — callers that already know the
 * target's identity from their own input (POST /ratings, GET .../by-target)
 * never need them, only `GetRatingUseCase`/`ListRatingsUseCase` (which
 * receive nothing but a bare id) rely on the repository populating them.
 */
export interface RatingRecord {
  id: string;
  userId: string;
  showId: string | null;
  seasonId: string | null;
  episodeId: string | null;
  movieId: string | null;
  score: number;
  comment: string | null;
  createdAt: Date;
  updatedAt: Date;
  tmdbId?: number;
  showTmdbId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
}

/** Derives the wire-level `targetType` from which `*Id` column is set. */
export function ratingTargetTypeOf(
  record: Pick<RatingRecord, 'showId' | 'seasonId' | 'episodeId' | 'movieId'>,
): RatingTargetType {
  if (record.showId !== null) {
    return 'show';
  }
  if (record.seasonId !== null) {
    return 'season';
  }
  if (record.episodeId !== null) {
    return 'episode';
  }
  return 'movie';
}
