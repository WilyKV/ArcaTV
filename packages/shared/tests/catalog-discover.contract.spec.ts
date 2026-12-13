import { describe, expect, it } from 'vitest';

import { catalogDiscoverResponseSchema } from '../src/contracts/catalog.contract.js';

describe('catalogDiscoverResponseSchema', () => {
  const hit = {
    tmdbId: 1399,
    title: 'Game of Thrones',
    originalTitle: null,
    year: 2011,
    posterPath: '/poster.jpg',
    mediaType: 'SHOW',
  } as const;

  it('accepts a list of normalized search hits', () => {
    expect(catalogDiscoverResponseSchema.safeParse({ results: [hit] }).success).toBe(true);
  });

  it('accepts an empty list', () => {
    expect(catalogDiscoverResponseSchema.safeParse({ results: [] }).success).toBe(true);
  });

  it('rejects unknown keys (.strict)', () => {
    expect(catalogDiscoverResponseSchema.safeParse({ results: [], page: 1 }).success).toBe(false);
  });
});
