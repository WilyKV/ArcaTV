import { z } from 'zod';

/**
 * Progress status of a `TrackedItem` (a show or a movie followed by a user).
 * Mirrors the `track_status` Postgres enum defined in apps/api/prisma/schema.prisma.
 *
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — Prisma migration required
 * ============================================================================
 * `PAUSED` is a NEW member added here as part of the `tracking` module's
 * RED-phase test suite (apps/api/src/tracking/**, apps/api/test/tracking-*).
 * `apps/api/prisma/schema.prisma`'s `enum TrackStatus` currently only declares
 * PLANNED/WATCHING/COMPLETED/DROPPED — it does NOT yet have `PAUSED`. Until a
 * new Prisma migration adds it to the Postgres `track_status` enum type (via
 * `pnpm --filter @bingelog/api exec prisma migrate dev --name add_paused_track_status`
 * or equivalent), every tracking test that exercises `TrackStatus.PAUSED`
 * end-to-end against a real Postgres (apps/api/test/tracking-http.e2e-spec.ts,
 * apps/api/test/tracking.integration-spec.ts) will fail at the DB layer even
 * once the application code is written. This is intentional RED-phase
 * scope: the migration is part of the GREEN-phase deliverable, not something
 * this test-writing pass performs (it only touches tests + shared contracts).
 * ============================================================================
 */
export const TrackStatus = {
  PLANNED: 'PLANNED',
  WATCHING: 'WATCHING',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  DROPPED: 'DROPPED',
} as const;

export type TrackStatus = (typeof TrackStatus)[keyof typeof TrackStatus];

export const trackStatusSchema = z.nativeEnum(TrackStatus);
