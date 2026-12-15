/**
 * The application layer's shared shape for a `TrackedItem` row, reused
 * (fully or via `Pick`) by every use-case's own reader/repository port so
 * they agree on field names without each redeclaring the same interface.
 * `showId`/`movieId` are mutually exclusive (exactly one set), mirroring the
 * `TrackedItem` Prisma model's own CHECK constraint.
 *
 * `status` is deliberately typed as a plain `string` here, not `@arcatv/shared`'s
 * `TrackStatus` literal union: this is the internal application-layer record
 * shape flowing through repository ports, not the HTTP wire contract — the
 * `TrackStatus` literal narrowing happens once, at the interface boundary,
 * when `tracking.controller.ts` runs the response through `trackStatusSchema`
 * (the same double-validation pattern catalog's controller already uses).
 */
export interface TrackedItemRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  status: string;
  ignoredSeasons?: number[];
  createdAt: Date;
  updatedAt: Date;
}
