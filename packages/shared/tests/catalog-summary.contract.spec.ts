import { describe, expect, it } from 'vitest';

import {
  MAX_CATALOG_SUMMARY_IDS,
  catalogSummaryRequestSchema,
  catalogSummaryResponseSchema,
  movieSummarySchema,
  showSummarySchema,
} from '../src/contracts/catalog.contract.js';

describe('catalogSummaryRequestSchema', () => {
  it('defaults both id lists to empty arrays', () => {
    const parsed = catalogSummaryRequestSchema.parse({});
    expect(parsed).toEqual({ showTmdbIds: [], movieTmdbIds: [] });
  });

  it('accepts positive integer ids for both lists', () => {
    const parsed = catalogSummaryRequestSchema.parse({ showTmdbIds: [1399], movieTmdbIds: [603] });
    expect(parsed.showTmdbIds).toEqual([1399]);
    expect(parsed.movieTmdbIds).toEqual([603]);
  });

  it.each([0, -1, 1.5])('rejects a non-positive/non-integer id %j', (value) => {
    expect(catalogSummaryRequestSchema.safeParse({ showTmdbIds: [value] }).success).toBe(false);
  });

  it(`rejects more than ${String(MAX_CATALOG_SUMMARY_IDS)} ids`, () => {
    const tooMany = Array.from({ length: MAX_CATALOG_SUMMARY_IDS + 1 }, (_unused, i) => i + 1);
    expect(catalogSummaryRequestSchema.safeParse({ showTmdbIds: tooMany }).success).toBe(false);
  });

  it('rejects unknown keys (.strict)', () => {
    expect(catalogSummaryRequestSchema.safeParse({ showTmdbIds: [1], extra: true }).success).toBe(false);
  });
});

describe('showSummarySchema', () => {
  const VALID = {
    tmdbId: 1399,
    title: 'Game of Thrones',
    posterPath: '/poster.jpg',
    episodes: [{ seasonNumber: 1, episodeNumber: 1, title: 'Winter Is Coming', airDate: '2011-04-17', runtimeMinutes: 62 }],
  } as const;

  it('accepts a well-formed show summary', () => {
    expect(showSummarySchema.safeParse(VALID).success).toBe(true);
  });

  it('accepts a null poster and null episode fields', () => {
    const parsed = showSummarySchema.safeParse({
      ...VALID,
      posterPath: null,
      episodes: [{ seasonNumber: 0, episodeNumber: 0, title: null, airDate: null, runtimeMinutes: null }],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects an empty title', () => {
    expect(showSummarySchema.safeParse({ ...VALID, title: '' }).success).toBe(false);
  });
});

describe('movieSummarySchema', () => {
  it('accepts a well-formed movie summary', () => {
    expect(
      movieSummarySchema.safeParse({ tmdbId: 603, title: 'The Matrix', posterPath: null, runtimeMinutes: 136 }).success,
    ).toBe(true);
  });
});

describe('catalogSummaryResponseSchema', () => {
  it('accepts an envelope with both lists', () => {
    const parsed = catalogSummaryResponseSchema.safeParse({
      shows: [{ tmdbId: 1399, title: 'GoT', posterPath: null, episodes: [] }],
      movies: [{ tmdbId: 603, title: 'The Matrix', posterPath: null, runtimeMinutes: 136 }],
    });
    expect(parsed.success).toBe(true);
  });

  it('accepts empty lists', () => {
    expect(catalogSummaryResponseSchema.safeParse({ shows: [], movies: [] }).success).toBe(true);
  });
});
