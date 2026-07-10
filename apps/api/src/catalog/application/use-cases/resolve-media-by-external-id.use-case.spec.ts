import { describe, expect, it, jest } from '@jest/globals';

import { AmbiguousMatchError, MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import { ResolveMediaByExternalIdUseCase } from './resolve-media-by-external-id.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — MatchedResult gains `mediaType`
 * (prerequisite of import tranche T-e, "list-item resolver")
 * ============================================================================
 * `ResolveMediaByExternalIdUseCase` already knows the `mediaType` of every
 * `matched` result it produces — `CachedMediaRecord.mediaType` on a cache hit
 * (see `cached.mediaType` in `execute()`), `upserted.mediaType` on a cache
 * miss (the `upsertByTmdbId` return value already carries it) — but currently
 * discards it before returning `{ status: 'matched', tmdbId, entityId }`.
 * This file's `matched` assertions below now REQUIRE that field (RED until
 * production catches up). The exact points to touch in production:
 *
 *   1. `apps/api/src/catalog/application/match-result.ts` — add
 *      `mediaType: CatalogMediaType` to `MatchedResult` (required, not
 *      optional).
 *   2. `apps/api/src/catalog/application/use-cases/resolve-media-by-external-id.use-case.ts`
 *      — populate it in BOTH branches of `execute()`:
 *        - cache-hit branch: `return { status: 'matched', tmdbId: cached.tmdbId, entityId: cached.entityId, mediaType: cached.mediaType };`
 *        - cache-miss/provider branch: `return { status: 'matched', tmdbId: upserted.tmdbId, entityId: upserted.entityId, mediaType: upserted.mediaType };`
 *   3. `apps/api/src/catalog/application/use-cases/resolve-media-by-title.use-case.ts`
 *      — same gap, same fix: `execute()`'s `matched` return currently reads
 *      `return { status: 'matched', tmdbId: upserted.tmdbId, entityId: upserted.entityId };`
 *      and must become `return { status: 'matched', tmdbId: upserted.tmdbId, entityId: upserted.entityId, mediaType: upserted.mediaType };`
 *      (`upserted.mediaType`, from `ResolveByTitleCacheRepositoryPort.upsertByTmdbId`'s
 *      return value, mirrors `decision.candidate.mediaType`/`query.mediaType`
 *      — see `resolve-media-by-title.use-case.spec.ts`'s updated assertions).
 *   4. `resolve-media-by-external-id.wiring.spec.ts` (real `TmdbHttpClient` +
 *      real `CatalogMatchCacheAdapter`) asserts the same full shape and has
 *      been updated in this same RED change — no extra action needed there
 *      beyond what this batch already covers.
 *   5. `resolve-series.use-case.ts` / `resolve-movie.use-case.ts` (import
 *      module) only ever read `match.tmdbId`/`match.status` off `MatchResult`
 *      — this additive field does NOT require any change on their side. Their
 *      specs' local `matched()` helpers were updated in this same RED change
 *      purely to keep constructing a structurally valid `MatchResult` object
 *      literal (TypeScript would otherwise reject the literal as missing the
 *      now-required `mediaType` property) — not because the use-case itself
 *      needs to change.
 *
 * Pure use-case unit test with mocked ports — no network, no Prisma
 * (InitialPrompt.md §5 "Résolution des métadonnées": "faire correspondre
 * chaque entrée (IDs TVDB/IMDB...) aux identifiants TMDB internes"). This
 * file documents the expected contract for the (not-yet-written) production
 * code:
 *
 *   type CatalogMediaType = 'SHOW' | 'MOVIE';
 *
 *   interface ExternalIdQuery { tvdbId?: number; imdbId?: string }
 *
 *   interface CachedMediaRecord { entityId: string; tmdbId: number; mediaType: CatalogMediaType }
 *
 *   interface ResolveByExternalIdCacheRepositoryPort {
 *     findByExternalId(query: ExternalIdQuery): Promise<CachedMediaRecord | null>;
 *     upsertByTmdbId(input: {
 *       tmdbId: number;
 *       mediaType: CatalogMediaType;
 *       data: unknown; // ShowFiche | MovieFiche, from @bingelog/shared
 *     }): Promise<CachedMediaRecord>;
 *   }
 *
 *   interface ResolveByExternalIdTmdbProviderPort {
 *     // Resolves with the matched entity's data, or *throws*:
 *     //   MediaNotFoundError    — nothing matches this external id
 *     //   AmbiguousMatchError   — several plausible candidates, no clear winner
 *     //   TmdbUnavailableError  — transient/permanent provider failure (retryable flag)
 *     findByExternalId(query: ExternalIdQuery): Promise<{
 *       mediaType: CatalogMediaType;
 *       data: unknown;
 *     }>;
 *   }
 *
 *   class ResolveMediaByExternalIdUseCase {
 *     constructor(deps: {
 *       cacheRepository: ResolveByExternalIdCacheRepositoryPort;
 *       tmdbProvider: ResolveByExternalIdTmdbProviderPort;
 *     });
 *     execute(query: ExternalIdQuery): Promise<MatchResult>; // MatchResult from @bingelog/shared
 *   }
 *
 * IMPORTANT — the real shape of `found.data` (bug B1):
 * In production, `tmdbProvider` is `TmdbHttpClient` (apps/api/src/catalog/
 * infrastructure/tmdb-http-client.ts). Its `findByExternalId` does NOT
 * return a flat `{ tmdbId, title, ... }` payload for a SHOW — it returns
 * the *nested* `ShowDetails` shape it also uses for `getShowDetails`:
 * `{ mediaType: 'SHOW', data: { show: { tmdbId, title, ... }, seasons: [...] } }`.
 * Only the MOVIE branch is flat: `{ mediaType: 'MOVIE', data: { tmdbId, title, ... } }`.
 * A mock that hands the use-case a flat shape for a SHOW is UNFAITHFUL to
 * the real provider and hides the fact that this use-case's private
 * `extractTmdbId(data)` (and catalog-match-cache.adapter.ts's `extractTitle`)
 * only ever read `data.tmdbId`/`data.title` at the top level — see the
 * "cache miss — provider finds a match" tests below.
 */

interface CachedMediaRecord {
  entityId: string;
  tmdbId: number;
  mediaType: 'SHOW' | 'MOVIE';
}

function createDeps(cached: CachedMediaRecord | null) {
  const cacheRepository = {
    findByExternalId: jest.fn(
      (_query: { tvdbId?: number; imdbId?: string }): Promise<CachedMediaRecord | null> =>
        Promise.resolve(cached),
    ),
    upsertByTmdbId: jest.fn(
      (input: {
        tmdbId: number;
        mediaType: 'SHOW' | 'MOVIE';
        data: unknown;
      }): Promise<CachedMediaRecord> =>
        Promise.resolve({ entityId: 'entity-1', tmdbId: input.tmdbId, mediaType: input.mediaType }),
    ),
  };
  const tmdbProvider = {
    // Default mock is the REAL TmdbHttpClient shape for a SHOW: nested
    // under `data.show`, never a flat `{ tmdbId, title }` (see the file-level
    // "IMPORTANT" doc comment above re: bug B1). Tests that don't care about
    // this default (cache-hit tests, where the provider is never called)
    // are unaffected; tests that DO care override it explicitly below.
    findByExternalId: jest.fn(
      (_query: {
        tvdbId?: number;
        imdbId?: string;
      }): Promise<{ mediaType: 'SHOW' | 'MOVIE'; data: unknown }> =>
        Promise.resolve({
          mediaType: 'SHOW',
          data: { show: { tmdbId: 999, title: 'Provider Show' }, seasons: [] },
        }),
    ),
  };

  return { cacheRepository, tmdbProvider };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ResolveMediaByExternalIdUseCase {
  return new ResolveMediaByExternalIdUseCase(deps);
}

describe('ResolveMediaByExternalIdUseCase', () => {
  describe('cache hit', () => {
    it('should return a matched result straight from the cache without querying the provider', async () => {
      const deps = createDeps({ entityId: 'entity-cached', tmdbId: 1399, mediaType: 'SHOW' });
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(result).toEqual({
        status: 'matched',
        tmdbId: 1399,
        entityId: 'entity-cached',
        mediaType: 'SHOW',
      });
      expect(deps.tmdbProvider.findByExternalId).not.toHaveBeenCalled();
    });

    it('should never call upsertByTmdbId on a cache hit (nothing changed, nothing to write)', async () => {
      const deps = createDeps({ entityId: 'entity-cached', tmdbId: 1399, mediaType: 'SHOW' });
      const useCase = createUseCase(deps);

      await useCase.execute({ imdbId: 'tt0944947' });

      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('cache miss — provider finds a match', () => {
    describe('for a SHOW (real TmdbHttpClient shape: tmdbId/title nested under data.show)', () => {
      it('should query the provider and upsert the result into the cache, returning matched with the tmdbId taken from data.show.tmdbId', async () => {
        /**
         * NOTE FOR GREEN-PHASE DEVELOPER (bug B1):
         * This is the RED test that exposes B1. Previously this exact test
         * mocked the provider with a FLAT shape (`{ tmdbId: 999, title: ... }`)
         * for a SHOW, which `TmdbHttpClient.findByExternalId` never actually
         * produces — it hid the bug. The mock below now mirrors the real
         * client's nested output (`{ mediaType: 'SHOW', data: { show: {...},
         * seasons: [...] } }`, see tmdb-http-client.ts's `findByExternalId` /
         * `getShowDetails`).
         *
         * Expected fix: `resolve-media-by-external-id.use-case.ts`'s private
         * `extractTmdbId(data)` must branch on `mediaType` (or otherwise
         * read `data.show.tmdbId` for a SHOW and `data.tmdbId` for a MOVIE)
         * instead of unconditionally reading `data.tmdbId` at the top level.
         * Until fixed, `extractTmdbId` throws a plain
         * `Error('TMDB provider payload is missing a numeric tmdbId.')` for
         * every SHOW resolved by external id, which is not one of
         * MediaNotFoundError/AmbiguousMatchError/TmdbUnavailableError, so
         * `toProviderFailureResult` rethrows it and `execute()` rejects
         * instead of resolving a `matched` MatchResult — this test fails
         * (red) until that is fixed.
         */
        const deps = createDeps(null);
        deps.tmdbProvider.findByExternalId.mockResolvedValue({
          mediaType: 'SHOW',
          data: { show: { tmdbId: 1399, title: 'Game of Thrones' }, seasons: [] },
        });
        deps.cacheRepository.upsertByTmdbId.mockResolvedValue({
          entityId: 'entity-new',
          tmdbId: 1399,
          mediaType: 'SHOW',
        });
        const useCase = createUseCase(deps);

        const result = await useCase.execute({ tvdbId: 121361 });

        expect(deps.tmdbProvider.findByExternalId).toHaveBeenCalledWith({ tvdbId: 121361 });
        expect(deps.cacheRepository.upsertByTmdbId).toHaveBeenCalledWith(
          expect.objectContaining({ tmdbId: 1399, mediaType: 'SHOW' }),
        );
        expect(result).toEqual({
          status: 'matched',
          tmdbId: 1399,
          entityId: 'entity-new',
          mediaType: 'SHOW',
        });
      });
    });

    describe('for a MOVIE (real TmdbHttpClient shape: flat data.tmdbId/data.title — contrast/control case)', () => {
      it('should query the provider and upsert the result into the cache, returning matched with the new entityId', async () => {
        // Control case: the MOVIE branch of TmdbHttpClient.findByExternalId
        // IS flat, so this mock is already faithful and this test should
        // stay green both before and after the B1 fix — it exists to prove
        // the fix does not regress the (already-correct) MOVIE path.
        const deps = createDeps(null);
        deps.tmdbProvider.findByExternalId.mockResolvedValue({
          mediaType: 'MOVIE',
          data: { tmdbId: 438631, title: 'Dune' },
        });
        deps.cacheRepository.upsertByTmdbId.mockResolvedValue({
          entityId: 'entity-new',
          tmdbId: 438631,
          mediaType: 'MOVIE',
        });
        const useCase = createUseCase(deps);

        const result = await useCase.execute({ imdbId: 'tt1160419' });

        expect(deps.tmdbProvider.findByExternalId).toHaveBeenCalledWith({ imdbId: 'tt1160419' });
        expect(deps.cacheRepository.upsertByTmdbId).toHaveBeenCalledWith(
          expect.objectContaining({ tmdbId: 438631, mediaType: 'MOVIE' }),
        );
        expect(result).toEqual({
          status: 'matched',
          tmdbId: 438631,
          entityId: 'entity-new',
          mediaType: 'MOVIE',
        });
      });
    });
  });

  describe('cache miss — provider finds nothing', () => {
    it('should return not_found and must never call upsertByTmdbId', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new MediaNotFoundError());
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 99999999 });

      expect(result).toEqual({ status: 'not_found' });
      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('cache miss — provider finds several plausible candidates', () => {
    it('should return ambiguous with the candidate list, and must never call upsertByTmdbId', async () => {
      const deps = createDeps(null);
      const candidates = [
        {
          tmdbId: 1,
          title: 'A Star Is Born',
          originalTitle: null,
          year: 1976,
          posterPath: null,
          mediaType: 'MOVIE' as const,
          score: 0.7,
        },
        {
          tmdbId: 2,
          title: 'A Star Is Born',
          originalTitle: null,
          year: 2018,
          posterPath: null,
          mediaType: 'MOVIE' as const,
          score: 0.7,
        },
      ];
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new AmbiguousMatchError(candidates));
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ imdbId: 'tt0075860' });

      expect(result).toEqual({ status: 'ambiguous', candidates });
      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('cache miss — transient provider error', () => {
    it('should return provider_error(retryable=true) for a transient failure, never treating it as not_found', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(result).toEqual({ status: 'provider_error', retryable: true });
    });

    it('should return provider_error(retryable=false) for a non-retryable failure', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new TmdbUnavailableError(false));
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(result).toEqual({ status: 'provider_error', retryable: false });
    });

    it('should never call upsertByTmdbId when the provider errors out', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      await useCase.execute({ tvdbId: 121361 });

      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('input handling', () => {
    it('should query the cache repository with exactly the external id(s) provided', async () => {
      const deps = createDeps({ entityId: 'entity-cached', tmdbId: 1, mediaType: 'MOVIE' });
      const useCase = createUseCase(deps);

      await useCase.execute({ tvdbId: 1, imdbId: 'tt0000001' });

      expect(deps.cacheRepository.findByExternalId).toHaveBeenCalledWith({
        tvdbId: 1,
        imdbId: 'tt0000001',
      });
    });
  });
});
