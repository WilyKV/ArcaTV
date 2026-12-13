import { describe, expect, it } from 'vitest';

import {
  importStatusSchema,
  mediaTypeSchema,
  ratableMediaTypeSchema,
  trackStatusSchema,
  trackedMediaTypeSchema,
} from '../src/enums/index.js';

describe('domain enums (Zod schemas)', () => {
  it('trackStatusSchema accepts every valid member and rejects unknown values', () => {
    expect(trackStatusSchema.safeParse('WATCHING').success).toBe(true);
    expect(trackStatusSchema.safeParse('COMPLETED').success).toBe(true);
    // PAUSED is a valid TrackStatus member (see track-status.enum.spec.ts,
    // which locks in the full 5-member contract: PLANNED, WATCHING, PAUSED,
    // COMPLETED, DROPPED).
    expect(trackStatusSchema.safeParse('PAUSED').success).toBe(true);
    expect(trackStatusSchema.safeParse('ARCHIVED').success).toBe(false);
  });

  it('mediaTypeSchema and trackedMediaTypeSchema only allow SHOW/MOVIE', () => {
    expect(mediaTypeSchema.safeParse('SHOW').success).toBe(true);
    expect(mediaTypeSchema.safeParse('EPISODE').success).toBe(false);
    expect(trackedMediaTypeSchema.safeParse('MOVIE').success).toBe(true);
    expect(trackedMediaTypeSchema.safeParse('SEASON').success).toBe(false);
  });

  it('ratableMediaTypeSchema additionally allows SEASON/EPISODE', () => {
    expect(ratableMediaTypeSchema.safeParse('SEASON').success).toBe(true);
    expect(ratableMediaTypeSchema.safeParse('EPISODE').success).toBe(true);
    expect(ratableMediaTypeSchema.safeParse('BOGUS').success).toBe(false);
  });

  it('importStatusSchema covers the full import lifecycle', () => {
    for (const value of ['PENDING', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED']) {
      expect(importStatusSchema.safeParse(value).success).toBe(true);
    }
    expect(importStatusSchema.safeParse('CANCELLED').success).toBe(false);
  });
});
