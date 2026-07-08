import { describe, expect, it } from 'vitest';

import { accountExportSchema } from '../src/contracts/account-export.contract.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * This whole file is RED until `packages/shared/src/contracts/account-export.contract.ts`
 * exists and is re-exported from `packages/shared/src/contracts/index.ts`
 * (`export * from './account-export.contract.js';`, mirroring every sibling
 * contract file). It defines the wire shape of GET /api/v1/auth/me/export
 * (Module D / RGPD — right to data portability), reusing existing
 * sub-schemas rather than redeclaring them:
 *
 *   - `trackedItemMediaTypeSchema`, `trackStatusSchema` (tracking.contract.ts)
 *   - `favoriteMediaTypeSchema` (favorites.contract.ts)
 *   - `listItemMediaTypeSchema` (lists.contract.ts)
 *   - `ratingTargetSchema`, `ratingScoreSchema` (ratings.contract.ts)
 *   - `tmdbIdSchema` (catalog.contract.ts)
 *   - `emailSchema`, `displayNameSchema` (auth.contract.ts)
 *
 * Expected shape (`.strict()` at every object level, same convention as every
 * other contract in this package — an unexpected extra field must be
 * rejected rather than silently ignored):
 *
 *   {
 *     exportedAt: string (ISO datetime),
 *     account: { id: uuid, email, displayName, createdAt } (.strict()),
 *     trackedItems: Array<{ mediaType, tmdbId, status, createdAt, updatedAt }> (.strict() items),
 *     watchedEpisodes: Array<{ showTmdbId, seasonNumber, episodeNumber, watchedAt }> (.strict() items),
 *     ratings: Array<{ target: RatingTarget, score, comment: string|null, createdAt }> (.strict() items),
 *     favorites: Array<{ mediaType, tmdbId, createdAt }> (.strict() items),
 *     lists: Array<{ name, description: string|null, createdAt, items: Array<{ mediaType, tmdbId, position }> (.strict() items) }> (.strict() items),
 *   }
 * ============================================================================
 */

const VALID_UUID = '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e';

function buildValidExport(): unknown {
  return {
    exportedAt: '2026-07-08T12:00:00.000Z',
    account: {
      id: VALID_UUID,
      email: 'jane@bingelog.test',
      displayName: 'Jane Doe',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    trackedItems: [
      {
        mediaType: 'show',
        tmdbId: 1399,
        status: 'WATCHING',
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-03T00:00:00.000Z',
      },
    ],
    watchedEpisodes: [
      {
        showTmdbId: 1399,
        seasonNumber: 1,
        episodeNumber: 1,
        watchedAt: '2026-01-04T00:00:00.000Z',
      },
    ],
    ratings: [
      {
        target: { targetType: 'show', tmdbId: 1399 },
        score: 9,
        comment: 'Great show',
        createdAt: '2026-01-05T00:00:00.000Z',
      },
    ],
    favorites: [
      {
        mediaType: 'movie',
        tmdbId: 438631,
        createdAt: '2026-01-06T00:00:00.000Z',
      },
    ],
    lists: [
      {
        name: 'Weekend Binges',
        description: 'For lazy Sundays',
        createdAt: '2026-01-07T00:00:00.000Z',
        items: [{ mediaType: 'show', tmdbId: 1399, position: 0 }],
      },
    ],
  };
}

describe('accountExportSchema', () => {
  it('accepts a well-formed, fully populated export', () => {
    const result = accountExportSchema.safeParse(buildValidExport());
    expect(result.success).toBe(true);
  });

  it('accepts an export with every collection empty (brand-new account, nothing tracked/rated/favorited/listed yet)', () => {
    const empty = {
      ...(buildValidExport() as Record<string, unknown>),
      trackedItems: [],
      watchedEpisodes: [],
      ratings: [],
      favorites: [],
      lists: [],
    };

    const result = accountExportSchema.safeParse(empty);
    expect(result.success).toBe(true);
  });

  it('rejects an unknown top-level key (.strict())', () => {
    const withExtra = { ...(buildValidExport() as Record<string, unknown>), extra: 'nope' };

    expect(accountExportSchema.safeParse(withExtra).success).toBe(false);
  });

  it('rejects a missing exportedAt', () => {
    const { exportedAt: _exportedAt, ...withoutExportedAt } = buildValidExport() as Record<string, unknown>;

    expect(accountExportSchema.safeParse(withoutExportedAt).success).toBe(false);
  });

  it('rejects an exportedAt that is not a full ISO datetime (a bare date)', () => {
    const invalid = { ...(buildValidExport() as Record<string, unknown>), exportedAt: '2026-07-08' };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects an invalid account.email', () => {
    const valid = buildValidExport() as { account: Record<string, unknown> };
    const invalid = { ...valid, account: { ...valid.account, email: 'not-an-email' } };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a non-uuid account.id', () => {
    const valid = buildValidExport() as { account: Record<string, unknown> };
    const invalid = { ...valid, account: { ...valid.account, id: 'not-a-uuid' } };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects an unexpected extra field on account (.strict())', () => {
    const valid = buildValidExport() as { account: Record<string, unknown> };
    const invalid = { ...valid, account: { ...valid.account, passwordHash: 'leak' } };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a trackedItems entry with an invalid mediaType', () => {
    const valid = buildValidExport() as { trackedItems: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      trackedItems: [{ ...valid.trackedItems[0], mediaType: 'album' }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a trackedItems entry with an unknown status literal', () => {
    const valid = buildValidExport() as { trackedItems: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      trackedItems: [{ ...valid.trackedItems[0], status: 'ARCHIVED' }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a trackedItems entry carrying an extra field (.strict())', () => {
    const valid = buildValidExport() as { trackedItems: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      trackedItems: [{ ...valid.trackedItems[0], userId: 'leak' }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a watchedEpisodes entry with a negative seasonNumber', () => {
    const valid = buildValidExport() as { watchedEpisodes: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      watchedEpisodes: [{ ...valid.watchedEpisodes[0], seasonNumber: -1 }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a watchedEpisodes entry with a negative episodeNumber', () => {
    const valid = buildValidExport() as { watchedEpisodes: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      watchedEpisodes: [{ ...valid.watchedEpisodes[0], episodeNumber: -1 }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('accepts a season-0 (specials) watchedEpisodes entry', () => {
    const valid = buildValidExport() as { watchedEpisodes: Array<Record<string, unknown>> };
    const withSpecials = {
      ...valid,
      watchedEpisodes: [{ ...valid.watchedEpisodes[0], seasonNumber: 0 }],
    };

    expect(accountExportSchema.safeParse(withSpecials).success).toBe(true);
  });

  it('rejects a ratings entry with a score outside the 1-10 range', () => {
    const valid = buildValidExport() as { ratings: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      ratings: [{ ...valid.ratings[0], score: 11 }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a ratings entry with an unknown target.targetType', () => {
    const valid = buildValidExport() as { ratings: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      ratings: [{ ...valid.ratings[0], target: { targetType: 'actor', tmdbId: 1 } }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('accepts a ratings entry with a null comment', () => {
    const valid = buildValidExport() as { ratings: Array<Record<string, unknown>> };
    const withNullComment = {
      ...valid,
      ratings: [{ ...valid.ratings[0], comment: null }],
    };

    expect(accountExportSchema.safeParse(withNullComment).success).toBe(true);
  });

  it('rejects a ratings entry missing the comment field entirely (must be present, nullable rather than optional)', () => {
    const valid = buildValidExport() as { ratings: Array<Record<string, unknown>> };
    const firstRating = valid.ratings[0];
    if (firstRating === undefined) throw new Error('fixture invariant: ratings[0] must exist');
    const { comment: _comment, ...ratingWithoutComment } = firstRating;
    const invalid = { ...valid, ratings: [ratingWithoutComment] };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a favorites entry with an invalid mediaType', () => {
    const valid = buildValidExport() as { favorites: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      favorites: [{ ...valid.favorites[0], mediaType: 'album' }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('accepts a lists entry with a null description', () => {
    const valid = buildValidExport() as { lists: Array<Record<string, unknown>> };
    const withNullDescription = {
      ...valid,
      lists: [{ ...valid.lists[0], description: null }],
    };

    expect(accountExportSchema.safeParse(withNullDescription).success).toBe(true);
  });

  it('accepts a lists entry with an empty items array', () => {
    const valid = buildValidExport() as { lists: Array<Record<string, unknown>> };
    const withNoItems = {
      ...valid,
      lists: [{ ...valid.lists[0], items: [] }],
    };

    expect(accountExportSchema.safeParse(withNoItems).success).toBe(true);
  });

  it('rejects a lists item entry with a negative position', () => {
    const valid = buildValidExport() as { lists: Array<{ items: Array<Record<string, unknown>> } & Record<string, unknown>> };
    const firstList = valid.lists[0];
    if (firstList === undefined) throw new Error('fixture invariant: lists[0] must exist');
    const firstItem = firstList.items[0];
    if (firstItem === undefined) throw new Error('fixture invariant: lists[0].items[0] must exist');
    const invalid = {
      ...valid,
      lists: [{ ...firstList, items: [{ ...firstItem, position: -1 }] }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a lists item entry with an unexpected extra field (.strict())', () => {
    const valid = buildValidExport() as { lists: Array<{ items: Array<Record<string, unknown>> } & Record<string, unknown>> };
    const firstList = valid.lists[0];
    if (firstList === undefined) throw new Error('fixture invariant: lists[0] must exist');
    const firstItem = firstList.items[0];
    if (firstItem === undefined) throw new Error('fixture invariant: lists[0].items[0] must exist');
    const invalid = {
      ...valid,
      lists: [{ ...firstList, items: [{ ...firstItem, addedBy: 'leak' }] }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects a lists entry with an unexpected extra field (.strict())', () => {
    const valid = buildValidExport() as { lists: Array<Record<string, unknown>> };
    const invalid = {
      ...valid,
      lists: [{ ...valid.lists[0], userId: 'leak' }],
    };

    expect(accountExportSchema.safeParse(invalid).success).toBe(false);
  });
});
