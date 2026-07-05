import { z } from 'zod';

/**
 * Progress status of a `TrackedItem` (a show or a movie followed by a user).
 * Mirrors the `track_status` Postgres enum defined in apps/api/prisma/schema.prisma.
 */
export const TrackStatus = {
  PLANNED: 'PLANNED',
  WATCHING: 'WATCHING',
  COMPLETED: 'COMPLETED',
  DROPPED: 'DROPPED',
} as const;

export type TrackStatus = (typeof TrackStatus)[keyof typeof TrackStatus];

export const trackStatusSchema = z.nativeEnum(TrackStatus);
