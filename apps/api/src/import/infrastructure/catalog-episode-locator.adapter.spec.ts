import { describe, expect, it, jest } from '@jest/globals';

import type { CatalogTargetLocatorPort } from '../../catalog/application/ports/catalog-target-locator.port.js';
import { EPISODE_LOCATOR } from '../application/ports/episode-locator.port.js';
import { CatalogEpisodeLocatorAdapter } from './catalog-episode-locator.adapter.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-c3 (episode locator ACL)
 * ============================================================================
 * `EpisodeLocatorPort` is a thin Anti-Corruption Layer boundary, same spirit
 * as `apps/api/src/import/application/ports/series-resolver.port.ts`'s own
 * doc comment ("Turns a TV Time [id] into an internal id without ever
 * leaking catalog-specific types downstream"). The difference from
 * `SeriesResolverPort`: this one has NO business logic of its own (no
 * MatchResult/GetOrSyncShowResult translation) — it is a pure signature
 * narrowing + return-shape mapping over the READ-ONLY
 * `CatalogTargetLocatorPort` (apps/api/src/catalog/application/ports/
 * catalog-target-locator.port.ts), which already returns `{ id: string } |
 * null` (confirmed by reading that file directly — not from memory). So the
 * adapter class is intentionally tiny, unlike `ResolveSeriesUseCase`.
 *
 * Two files to create:
 *
 *   // apps/api/src/import/application/ports/episode-locator.port.ts
 *   export interface EpisodeLocatorPort {
 *     findEpisodeId(showTmdbId: number, seasonNumber: number, episodeNumber: number): Promise<string | null>;
 *   }
 *   export const EPISODE_LOCATOR = Symbol('EPISODE_LOCATOR');
 *
 *   // apps/api/src/import/infrastructure/catalog-episode-locator.adapter.ts
 *   import type { CatalogTargetLocatorPort } from '../../catalog/application/ports/catalog-target-locator.port.js';
 *   import type { EpisodeLocatorPort } from '../application/ports/episode-locator.port.js';
 *
 *   export class CatalogEpisodeLocatorAdapter implements EpisodeLocatorPort {
 *     constructor(private readonly catalogTargetLocator: CatalogTargetLocatorPort) {}
 *
 *     async findEpisodeId(showTmdbId: number, seasonNumber: number, episodeNumber: number): Promise<string | null> {
 *       const found = await this.catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode(
 *         showTmdbId,
 *         seasonNumber,
 *         episodeNumber,
 *       );
 *       return found?.id ?? null;
 *     }
 *   }
 *
 * WHY THIS FILE LIVES IN `infrastructure/`, not `application/use-cases/`:
 * unlike `ResolveSeriesUseCase` (which the codebase currently places under
 * `application/use-cases/` despite ALSO being an ACL — see that file's own
 * situation, noted by the T-c3 research pass as "not currently wired into
 * ImportModule"), this adapter carries no use-case-shaped business rule to
 * unit-test as a use-case (no branching, no orchestration) — it exists
 * solely to talk to another module's port, which is exactly what
 * `infrastructure/` already holds for this module (`PrismaImportRepository`,
 * `ZipArchiveReader`, `Sha256FileHasher`). Placing it in `infrastructure/`
 * also means `ImportModule` can wire `{ provide: EPISODE_LOCATOR, useFactory:
 * (catalogTargetLocator) => new CatalogEpisodeLocatorAdapter(catalogTargetLocator),
 * inject: [CATALOG_TARGET_LOCATOR] }` the same way `CatalogModule` wires
 * `PrismaCatalogCacheRepository` as `CATALOG_TARGET_LOCATOR` via
 * `useExisting` — a DI-boundary concern, not a domain-logic one. If the
 * Green-phase developer disagrees and prefers `application/use-cases/` for
 * consistency with `ResolveSeriesUseCase`, the import path in this spec
 * (`./catalog-episode-locator.adapter.js`) is the ONLY thing that would need
 * to change — the class's own behavior contract below stays identical either
 * way, so PICK ONE consistently but don't feel blocked by this recommendation.
 *
 * Behavior pinned down by this spec:
 *   - Delegates to `catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode`
 *     with the EXACT SAME three arguments, in the EXACT SAME order, called
 *     exactly once.
 *   - `{ id: string }` -> returns that `id` string, unwrapped.
 *   - `null` -> returns `null` (not `undefined`, not throwing).
 *   - This adapter is the ONLY file in the `import` module allowed to import
 *     a type from `catalog/application/ports/catalog-target-locator.port.ts`
 *     — every other `import`-module file must depend on `EpisodeLocatorPort`
 *     alone (mirrors `SeriesResolverPort`'s own "only file... allowed to
 *     import catalog types" rule).
 * ============================================================================
 */

describe('CatalogEpisodeLocatorAdapter', () => {
  function createCatalogTargetLocatorMock(): jest.Mocked<CatalogTargetLocatorPort> {
    return {
      findShowByTmdbId: jest.fn(),
      findMovieByTmdbId: jest.fn(),
      findSeasonByShowTmdbAndNumber: jest.fn(),
      findEpisodeByShowTmdbSeasonEpisode: jest.fn(),
    };
  }

  describe('findEpisodeId', () => {
    it('delegates to catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode with the exact same arguments, in order', async () => {
      const catalogTargetLocator = createCatalogTargetLocatorMock();
      catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode.mockResolvedValue({ id: 'episode-uuid-1' });
      const adapter = new CatalogEpisodeLocatorAdapter(catalogTargetLocator);

      await adapter.findEpisodeId(1396, 2, 5);

      expect(catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode).toHaveBeenCalledWith(1396, 2, 5);
      expect(catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode).toHaveBeenCalledTimes(1);
    });

    it('unwraps { id } into a bare string when the catalog locator finds a match', async () => {
      const catalogTargetLocator = createCatalogTargetLocatorMock();
      catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode.mockResolvedValue({ id: 'episode-uuid-42' });
      const adapter = new CatalogEpisodeLocatorAdapter(catalogTargetLocator);

      const result = await adapter.findEpisodeId(1396, 1, 1);

      expect(result).toBe('episode-uuid-42');
    });

    it('returns null (not undefined, not a thrown error) when the catalog locator finds no match', async () => {
      const catalogTargetLocator = createCatalogTargetLocatorMock();
      catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode.mockResolvedValue(null);
      const adapter = new CatalogEpisodeLocatorAdapter(catalogTargetLocator);

      const result = await adapter.findEpisodeId(999999, 1, 1);

      expect(result).toBeNull();
    });

    it('propagates a rejection from the catalog locator rather than swallowing it', async () => {
      const catalogTargetLocator = createCatalogTargetLocatorMock();
      const failure = new Error('catalog cache lookup failed');
      catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode.mockRejectedValue(failure);
      const adapter = new CatalogEpisodeLocatorAdapter(catalogTargetLocator);

      await expect(adapter.findEpisodeId(1396, 2, 5)).rejects.toThrow('catalog cache lookup failed');
    });

    it('never calls any OTHER CatalogTargetLocatorPort method (findShowByTmdbId, findMovieByTmdbId, findSeasonByShowTmdbAndNumber)', async () => {
      const catalogTargetLocator = createCatalogTargetLocatorMock();
      catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode.mockResolvedValue({ id: 'episode-uuid-1' });
      const adapter = new CatalogEpisodeLocatorAdapter(catalogTargetLocator);

      await adapter.findEpisodeId(1396, 2, 5);

      expect(catalogTargetLocator.findShowByTmdbId).not.toHaveBeenCalled();
      expect(catalogTargetLocator.findMovieByTmdbId).not.toHaveBeenCalled();
      expect(catalogTargetLocator.findSeasonByShowTmdbAndNumber).not.toHaveBeenCalled();
    });
  });

  describe('DI token', () => {
    it('EPISODE_LOCATOR is a defined, unique symbol', () => {
      expect(typeof EPISODE_LOCATOR).toBe('symbol');
      expect(EPISODE_LOCATOR).toBe(EPISODE_LOCATOR);
      expect(EPISODE_LOCATOR.toString()).toBe('Symbol(EPISODE_LOCATOR)');
    });
  });
});
