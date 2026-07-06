import type { TrackStatus } from '@bingelog/shared';

/**
 * The application layer's shared shape for a `TrackedItem` row, reused
 * (fully or via `Pick`) by every use-case's own reader/repository port so
 * they agree on field names without each redeclaring the same interface.
 * `showId`/`movieId` are mutually exclusive (exactly one set), mirroring the
 * `TrackedItem` Prisma model's own CHECK constraint.
 */
export interface TrackedItemRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  status: TrackStatus;
  createdAt: Date;
  updatedAt: Date;
}
