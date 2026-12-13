/**
 * Local-first ratings store: per-user, target-keyed, show/movie scope. Upsert
 * semantics + 404 RATING_NOT_FOUND (as an ApiError) mirror the cloud contract.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/lib/api/errors.js';
import {
  deleteLocalRating,
  findLocalRating,
  getLocalRatingByTarget,
  upsertLocalRating,
} from '../../../src/lib/storage/local/ratings-local-store.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('ratings-local-store', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('rejects getRatingByTarget with a 404 RATING_NOT_FOUND ApiError when unrated', async () => {
    await expect(getLocalRatingByTarget(USER, { targetType: 'show', tmdbId: 1399 })).rejects.toMatchObject({
      status: 404,
      code: 'RATING_NOT_FOUND',
    });
    await expect(getLocalRatingByTarget(USER, { targetType: 'show', tmdbId: 1399 })).rejects.toBeInstanceOf(ApiError);
  });

  it('creates then reads back a rating', async () => {
    const created = await upsertLocalRating(USER, { targetType: 'show', tmdbId: 1399, score: 8 });
    expect(created).toMatchObject({ target: { targetType: 'show', tmdbId: 1399 }, score: 8, comment: null });

    const fetched = await getLocalRatingByTarget(USER, { targetType: 'show', tmdbId: 1399 });
    expect(fetched).toEqual(created);
  });

  it('upserts in place: re-rating the same target keeps id/createdAt and updates score/comment', async () => {
    const first = await upsertLocalRating(USER, { targetType: 'movie', tmdbId: 603, score: 5 });
    const second = await upsertLocalRating(USER, { targetType: 'movie', tmdbId: 603, score: 9, comment: 'great' });
    expect(second.id).toBe(first.id);
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.score).toBe(9);
    expect(second.comment).toBe('great');
    expect(findLocalRating(USER, 'movie', 603)?.score).toBe(9);
  });

  it('distinguishes a show and movie sharing a tmdbId', async () => {
    await upsertLocalRating(USER, { targetType: 'show', tmdbId: 42, score: 7 });
    await upsertLocalRating(USER, { targetType: 'movie', tmdbId: 42, score: 3 });
    expect(findLocalRating(USER, 'show', 42)?.score).toBe(7);
    expect(findLocalRating(USER, 'movie', 42)?.score).toBe(3);
  });

  it('deletes a rating by id', async () => {
    const rating = await upsertLocalRating(USER, { targetType: 'show', tmdbId: 1399, score: 8 });
    await deleteLocalRating(USER, rating.id);
    expect(findLocalRating(USER, 'show', 1399)).toBeNull();
  });
});
