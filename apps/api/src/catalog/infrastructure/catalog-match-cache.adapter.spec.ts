import { describe, expect, it, jest } from '@jest/globals';

import { CatalogMatchCacheAdapter } from './catalog-match-cache.adapter.js';
import type { PrismaCatalogCacheRepository } from './prisma-catalog-cache.repository.js';

/**
 * Unit test for `CatalogMatchCacheAdapter` — no spec file previously existed
 * for it at all (a coverage gap that let bug B1's adapter-side half go
 * unnoticed). Only the Prisma repository is mocked (plain jest.fn methods,
 * cast via `as unknown as PrismaCatalogCacheRepository` — same pattern used
 * by apps/api/test/*.integration-spec.ts for `PrismaService`); the adapter
 * itself is exercised for real.
 */

function buildAdapter(
  overrides: Partial<{
    findShowByTvdbId: jest.Mock;
    findShowByImdbId: jest.Mock;
    findMovieByImdbId: jest.Mock;
    upsertShow: jest.Mock;
    upsertMovie: jest.Mock;
  }> = {},
) {
  const repository = {
    findShowByTvdbId: overrides.findShowByTvdbId ?? jest.fn(() => Promise.resolve(null)),
    findShowByImdbId: overrides.findShowByImdbId ?? jest.fn(() => Promise.resolve(null)),
    findMovieByImdbId: overrides.findMovieByImdbId ?? jest.fn(() => Promise.resolve(null)),
    upsertShow:
      overrides.upsertShow ??
      jest.fn((input: { tmdbId: number; title: string }) =>
        Promise.resolve({
          id: 'entity-show-1',
          tmdbId: input.tmdbId,
          tvdbId: null,
          imdbId: null,
          title: input.title,
          metadataSyncedAt: new Date(),
        }),
      ),
    upsertMovie:
      overrides.upsertMovie ??
      jest.fn((input: { tmdbId: number; title: string }) =>
        Promise.resolve({ id: 'entity-movie-1', tmdbId: input.tmdbId, imdbId: null, title: input.title }),
      ),
  } as unknown as PrismaCatalogCacheRepository;

  return { adapter: new CatalogMatchCacheAdapter(repository), repository };
}

describe('CatalogMatchCacheAdapter', () => {
  describe('upsertByTmdbId', () => {
    it('should extract the title from data.title for a MOVIE (flat provider shape — control case)', async () => {
      const { adapter, repository } = buildAdapter();

      await adapter.upsertByTmdbId({
        tmdbId: 438631,
        mediaType: 'MOVIE',
        data: { tmdbId: 438631, title: 'Dune' },
      });

      expect(repository.upsertMovie).toHaveBeenCalledWith(
        expect.objectContaining({ tmdbId: 438631, title: 'Dune' }),
      );
    });

    it('should extract the title from data.show.title for a SHOW (real TmdbHttpClient nested provider shape), never silently default to "Unknown title"', async () => {
      /**
       * NOTE FOR GREEN-PHASE DEVELOPER (bug B1, adapter half):
       * `TmdbHttpClient.findByExternalId`'s SHOW branch produces
       * `{ mediaType: 'SHOW', data: { show: { tmdbId, title, ... }, seasons: [...] } }`
       * (see tmdb-http-client.ts's `findByExternalId` / `getShowDetails`).
       * This adapter's private `extractTitle(data)` only ever reads
       * `data.title` at the top level — for a SHOW that key does not exist
       * there, so it silently falls back to the literal string
       * 'Unknown title' instead of reading `data.show.title` (or throwing,
       * as `resolve-media-by-external-id.use-case.ts`'s analogous
       * `extractTmdbId` does). Fix `extractTitle` to branch on `mediaType`
       * and unwrap `data.show` for SHOW / read `data` directly for MOVIE.
       * Until fixed, this test fails: `repository.upsertShow` is called
       * with `title: 'Unknown title'` instead of the real show title.
       */
      const { adapter, repository } = buildAdapter();

      await adapter.upsertByTmdbId({
        tmdbId: 1399,
        mediaType: 'SHOW',
        data: { show: { tmdbId: 1399, title: 'Game of Thrones' }, seasons: [] },
      });

      expect(repository.upsertShow).toHaveBeenCalledWith(
        expect.objectContaining({ tmdbId: 1399, title: 'Game of Thrones' }),
      );
    });
  });

  describe('findByExternalId', () => {
    it('should return a SHOW match when findShowByTvdbId resolves a row', async () => {
      const { adapter } = buildAdapter({
        findShowByTvdbId: jest.fn(() =>
          Promise.resolve({
            id: 'show-1',
            tmdbId: 1399,
            tvdbId: 121361,
            imdbId: null,
            title: 'Game of Thrones',
            metadataSyncedAt: null,
          }),
        ),
      });

      const result = await adapter.findByExternalId({ tvdbId: 121361 });

      expect(result).toEqual({ entityId: 'show-1', tmdbId: 1399, mediaType: 'SHOW' });
    });

    it('should return null (cache miss) when nothing matches', async () => {
      const { adapter } = buildAdapter();

      const result = await adapter.findByExternalId({ imdbId: 'tt1160419' });

      expect(result).toBeNull();
    });
  });
});
