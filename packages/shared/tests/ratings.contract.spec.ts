import { describe, expect, it } from 'vitest';

import {
  DEFAULT_RATINGS_PAGE,
  DEFAULT_RATINGS_PAGE_SIZE,
  MAX_RATINGS_PAGE_SIZE,
  MAX_RATING_COMMENT_LENGTH,
  MAX_RATING_SCORE,
  MIN_RATING_SCORE,
  episodeRatingTargetSchema,
  listRatingsQuerySchema,
  listRatingsResponseSchema,
  movieRatingTargetSchema,
  ratingByTargetQuerySchema,
  ratingCommentSchema,
  ratingIdParamSchema,
  ratingResponseSchema,
  ratingScoreSchema,
  ratingTargetSchema,
  ratingTargetTypeSchema,
  seasonRatingTargetSchema,
  showRatingTargetSchema,
  upsertRatingSchema,
} from '../src/contracts/ratings.contract.js';

const VALID_UUID = '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e';

describe('ratingTargetTypeSchema', () => {
  it.each(['show', 'season', 'episode', 'movie'])('accepts "%s"', (value) => {
    expect(ratingTargetTypeSchema.safeParse(value).success).toBe(true);
  });

  it('rejects the internal upper-case discriminator (SHOW/SEASON/... is a different, DB-level enum)', () => {
    expect(ratingTargetTypeSchema.safeParse('SHOW').success).toBe(false);
  });

  it('rejects an unknown target type', () => {
    expect(ratingTargetTypeSchema.safeParse('actor').success).toBe(false);
  });
});

describe('ratingScoreSchema', () => {
  it.each([1, 5, 10])('accepts the in-bounds integer score %i', (score) => {
    expect(ratingScoreSchema.safeParse(score).success).toBe(true);
  });

  it(`rejects a score below ${MIN_RATING_SCORE}`, () => {
    expect(ratingScoreSchema.safeParse(0).success).toBe(false);
  });

  it(`rejects a score above ${MAX_RATING_SCORE}`, () => {
    expect(ratingScoreSchema.safeParse(11).success).toBe(false);
  });

  it('rejects a non-integer score', () => {
    expect(ratingScoreSchema.safeParse(7.5).success).toBe(false);
  });

  it('rejects a negative score', () => {
    expect(ratingScoreSchema.safeParse(-1).success).toBe(false);
  });
});

describe('ratingCommentSchema', () => {
  it('accepts a short comment', () => {
    expect(ratingCommentSchema.safeParse('Loved it!').success).toBe(true);
  });

  it(`accepts a comment exactly at the ${MAX_RATING_COMMENT_LENGTH}-character ceiling`, () => {
    expect(ratingCommentSchema.safeParse('a'.repeat(MAX_RATING_COMMENT_LENGTH)).success).toBe(true);
  });

  it(`rejects a comment beyond ${MAX_RATING_COMMENT_LENGTH} characters`, () => {
    expect(ratingCommentSchema.safeParse('a'.repeat(MAX_RATING_COMMENT_LENGTH + 1)).success).toBe(false);
  });

  it('rejects an empty-string comment (use `undefined`/omit the field instead)', () => {
    expect(ratingCommentSchema.safeParse('').success).toBe(false);
  });
});

describe('ratingTargetSchema (discriminated by targetType)', () => {
  it('accepts a well-formed show target', () => {
    expect(showRatingTargetSchema.safeParse({ targetType: 'show', tmdbId: 1399 }).success).toBe(true);
  });

  it('accepts a well-formed movie target', () => {
    expect(movieRatingTargetSchema.safeParse({ targetType: 'movie', tmdbId: 438631 }).success).toBe(true);
  });

  it('accepts a well-formed season target (identified by showTmdbId + seasonNumber)', () => {
    expect(
      seasonRatingTargetSchema.safeParse({ targetType: 'season', showTmdbId: 1399, seasonNumber: 1 }).success,
    ).toBe(true);
  });

  it('accepts a well-formed episode target (identified by showTmdbId + seasonNumber + episodeNumber)', () => {
    expect(
      episodeRatingTargetSchema.safeParse({
        targetType: 'episode',
        showTmdbId: 1399,
        seasonNumber: 1,
        episodeNumber: 1,
      }).success,
    ).toBe(true);
  });

  it('accepts season 0 (specials)', () => {
    expect(
      seasonRatingTargetSchema.safeParse({ targetType: 'season', showTmdbId: 1399, seasonNumber: 0 }).success,
    ).toBe(true);
  });

  it('rejects a negative seasonNumber', () => {
    expect(
      seasonRatingTargetSchema.safeParse({ targetType: 'season', showTmdbId: 1399, seasonNumber: -1 }).success,
    ).toBe(false);
  });

  it('rejects a show target missing tmdbId', () => {
    expect(showRatingTargetSchema.safeParse({ targetType: 'show' }).success).toBe(false);
  });

  it('rejects a season target carrying a stray tmdbId instead of showTmdbId (branches must not mix)', () => {
    expect(ratingTargetSchema.safeParse({ targetType: 'season', tmdbId: 1399, seasonNumber: 1 }).success).toBe(false);
  });

  it('rejects an episode target missing episodeNumber', () => {
    expect(
      episodeRatingTargetSchema.safeParse({ targetType: 'episode', showTmdbId: 1399, seasonNumber: 1 }).success,
    ).toBe(false);
  });

  it('rejects an unknown targetType discriminator', () => {
    expect(ratingTargetSchema.safeParse({ targetType: 'actor', tmdbId: 1399 }).success).toBe(false);
  });

  it('rejects an extra field on any branch (.strict())', () => {
    expect(ratingTargetSchema.safeParse({ targetType: 'show', tmdbId: 1399, extra: 1 }).success).toBe(false);
  });
});

describe('upsertRatingSchema', () => {
  it('accepts a well-formed show rating with a comment', () => {
    const result = upsertRatingSchema.safeParse({
      targetType: 'show',
      tmdbId: 1399,
      score: 9,
      comment: 'Best show ever.',
    });
    expect(result.success).toBe(true);
  });

  it('accepts a well-formed movie rating without a comment (comment is optional)', () => {
    const result = upsertRatingSchema.safeParse({ targetType: 'movie', tmdbId: 438631, score: 7 });
    expect(result.success).toBe(true);
  });

  it('accepts a well-formed season rating', () => {
    const result = upsertRatingSchema.safeParse({
      targetType: 'season',
      showTmdbId: 1399,
      seasonNumber: 1,
      score: 8,
    });
    expect(result.success).toBe(true);
  });

  it('accepts a well-formed episode rating', () => {
    const result = upsertRatingSchema.safeParse({
      targetType: 'episode',
      showTmdbId: 1399,
      seasonNumber: 1,
      episodeNumber: 1,
      score: 10,
      comment: 'Perfect pilot.',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a missing score', () => {
    expect(upsertRatingSchema.safeParse({ targetType: 'show', tmdbId: 1399 }).success).toBe(false);
  });

  it('rejects a score of 0 (out of the 1-10 range)', () => {
    expect(upsertRatingSchema.safeParse({ targetType: 'show', tmdbId: 1399, score: 0 }).success).toBe(false);
  });

  it('rejects a score of 11 (out of the 1-10 range)', () => {
    expect(upsertRatingSchema.safeParse({ targetType: 'movie', tmdbId: 1, score: 11 }).success).toBe(false);
  });

  it('rejects a comment beyond the 2000-character bound', () => {
    expect(
      upsertRatingSchema.safeParse({
        targetType: 'show',
        tmdbId: 1399,
        score: 5,
        comment: 'a'.repeat(MAX_RATING_COMMENT_LENGTH + 1),
      }).success,
    ).toBe(false);
  });

  it('rejects a missing targetType', () => {
    expect(upsertRatingSchema.safeParse({ tmdbId: 1399, score: 5 }).success).toBe(false);
  });

  it('rejects mixing a season\'s identity fields onto a show target (branches never blend)', () => {
    expect(
      upsertRatingSchema.safeParse({ targetType: 'show', tmdbId: 1399, seasonNumber: 1, score: 5 }).success,
    ).toBe(false);
  });

  it('rejects a stray userId field — userId is NEVER accepted from the client (IDOR guard)', () => {
    expect(
      upsertRatingSchema.safeParse({ targetType: 'show', tmdbId: 1399, score: 5, userId: 'someone-elses-id' })
        .success,
    ).toBe(false);
  });

  it('rejects an unexpected extra field (.strict())', () => {
    expect(
      upsertRatingSchema.safeParse({ targetType: 'movie', tmdbId: 1, score: 5, locale: 'fr-FR' }).success,
    ).toBe(false);
  });
});

describe('ratingResponseSchema', () => {
  const VALID = {
    id: VALID_UUID,
    target: { targetType: 'show' as const, tmdbId: 1399 },
    score: 9,
    comment: null,
    createdAt: '2026-07-06T12:00:00.000Z',
    updatedAt: '2026-07-06T12:00:00.000Z',
  };

  it('accepts a well-formed rating response with a null comment', () => {
    expect(ratingResponseSchema.safeParse(VALID).success).toBe(true);
  });

  it('accepts a well-formed rating response with a comment', () => {
    expect(ratingResponseSchema.safeParse({ ...VALID, comment: 'Great!' }).success).toBe(true);
  });

  it('accepts an episode-target rating response', () => {
    expect(
      ratingResponseSchema.safeParse({
        ...VALID,
        target: { targetType: 'episode', showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 },
      }).success,
    ).toBe(true);
  });

  it('rejects a non-uuid id', () => {
    expect(ratingResponseSchema.safeParse({ ...VALID, id: 'not-a-uuid' }).success).toBe(false);
  });

  it('rejects an unexpected extra field (.strict()), e.g. a leaked userId', () => {
    expect(ratingResponseSchema.safeParse({ ...VALID, userId: 'leak' }).success).toBe(false);
  });

  it('rejects a score outside the 1-10 range', () => {
    expect(ratingResponseSchema.safeParse({ ...VALID, score: 0 }).success).toBe(false);
  });
});

describe('ratingIdParamSchema', () => {
  it('accepts a well-formed uuid path param', () => {
    expect(ratingIdParamSchema.safeParse({ ratingId: VALID_UUID }).success).toBe(true);
  });

  it('rejects a non-uuid path param', () => {
    expect(ratingIdParamSchema.safeParse({ ratingId: '123' }).success).toBe(false);
  });

  it('rejects an unexpected extra path param (.strict())', () => {
    expect(ratingIdParamSchema.safeParse({ ratingId: VALID_UUID, extra: '1' }).success).toBe(false);
  });
});

describe('ratingByTargetQuerySchema', () => {
  it('coerces raw query-string tmdbId to a number for a show target', () => {
    const result = ratingByTargetQuerySchema.safeParse({ targetType: 'show', tmdbId: '1399' });
    expect(result.success).toBe(true);
    if (!result.success) throw new Error('expected a successful parse');
    if (result.data.targetType !== 'show') throw new Error('expected a show target');
    expect(result.data.tmdbId).toBe(1399);
  });

  it('coerces raw query-string showTmdbId/seasonNumber/episodeNumber for an episode target', () => {
    const result = ratingByTargetQuerySchema.safeParse({
      targetType: 'episode',
      showTmdbId: '1399',
      seasonNumber: '1',
      episodeNumber: '2',
    });
    expect(result.success).toBe(true);
    expect(result.success && result.data).toMatchObject({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 2 });
  });

  it('rejects a missing targetType', () => {
    expect(ratingByTargetQuerySchema.safeParse({ tmdbId: '1399' }).success).toBe(false);
  });

  it('rejects a season query missing seasonNumber', () => {
    expect(ratingByTargetQuerySchema.safeParse({ targetType: 'season', showTmdbId: '1399' }).success).toBe(false);
  });

  it('rejects a stray userId in the query (.strict(), IDOR guard)', () => {
    expect(
      ratingByTargetQuerySchema.safeParse({ targetType: 'show', tmdbId: '1399', userId: 'someone-else' }).success,
    ).toBe(false);
  });
});

describe('listRatingsQuerySchema', () => {
  it(`defaults page to ${DEFAULT_RATINGS_PAGE} and pageSize to ${DEFAULT_RATINGS_PAGE_SIZE} when omitted`, () => {
    const result = listRatingsQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({
      page: DEFAULT_RATINGS_PAGE,
      pageSize: DEFAULT_RATINGS_PAGE_SIZE,
    });
  });

  it('accepts an explicit targetType filter', () => {
    const result = listRatingsQuerySchema.safeParse({ targetType: 'episode' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.targetType).toBe('episode');
  });

  it('rejects an unknown targetType filter', () => {
    expect(listRatingsQuerySchema.safeParse({ targetType: 'actor' }).success).toBe(false);
  });

  it('coerces raw query-string page/pageSize to numbers', () => {
    const result = listRatingsQuerySchema.safeParse({ page: '2', pageSize: '10' });
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({ page: 2, pageSize: 10 });
  });

  it.each([0, -1, 1.5, 'abc'])('rejects a page of %j', (page) => {
    expect(listRatingsQuerySchema.safeParse({ page }).success).toBe(false);
  });

  it(`accepts a pageSize exactly at the ceiling (${MAX_RATINGS_PAGE_SIZE})`, () => {
    expect(listRatingsQuerySchema.safeParse({ pageSize: MAX_RATINGS_PAGE_SIZE }).success).toBe(true);
  });

  it(`rejects a pageSize beyond the ceiling of ${MAX_RATINGS_PAGE_SIZE}`, () => {
    expect(listRatingsQuerySchema.safeParse({ pageSize: MAX_RATINGS_PAGE_SIZE + 1 }).success).toBe(false);
  });

  it('rejects a stray userId in the query (.strict(), IDOR guard)', () => {
    expect(listRatingsQuerySchema.safeParse({ userId: 'someone-elses-id' }).success).toBe(false);
  });

  it('rejects an unexpected extra query param (.strict())', () => {
    expect(listRatingsQuerySchema.safeParse({ sort: 'score' }).success).toBe(false);
  });
});

describe('listRatingsResponseSchema', () => {
  const ITEM = {
    id: VALID_UUID,
    target: { targetType: 'show' as const, tmdbId: 1399 },
    score: 9,
    comment: null,
    createdAt: '2026-07-06T12:00:00.000Z',
    updatedAt: '2026-07-06T12:00:00.000Z',
  };

  it('accepts a well-formed, paginated ratings response mixing all four target types', () => {
    const result = listRatingsResponseSchema.safeParse({
      page: 1,
      pageSize: 20,
      totalItems: 2,
      totalPages: 1,
      items: [
        ITEM,
        {
          ...ITEM,
          target: { targetType: 'episode', showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 },
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('accepts an empty ratings list (no ratings yet)', () => {
    expect(
      listRatingsResponseSchema.safeParse({ page: 1, pageSize: 20, totalItems: 0, totalPages: 0, items: [] }).success,
    ).toBe(true);
  });

  it('rejects an unexpected extra top-level field on the envelope (.strict())', () => {
    expect(
      listRatingsResponseSchema.safeParse({
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 0,
        items: [],
        sort: 'score',
      }).success,
    ).toBe(false);
  });
});
