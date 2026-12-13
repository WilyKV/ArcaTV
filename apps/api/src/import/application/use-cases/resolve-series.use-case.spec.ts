import { describe, expect, it, jest } from '@jest/globals';

import type { MatchResult } from '../../../catalog/application/match-result.js';
import type { GetOrSyncShowResult } from '../../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import { SERIES_RESOLVER } from '../ports/series-resolver.port.js';
import { ResolveSeriesUseCase } from './resolve-series.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-c2 — "Résolveur de série")
 * ============================================================================
 * Pure use-case unit test with mocked dependencies — no network, no Prisma,
 * no ImportJob/ImportRecord involved at all. T-c2 is the FIRST brick of
 * tranche T-c (series resolution) and is deliberately isolated: it only
 * turns a TV Time `showTvdbId` into an internal `showId`, by chaining TWO
 * already-existing catalog use-cases:
 *   - ResolveMediaByExternalIdUseCase (catalog/application/use-cases/
 *     resolve-media-by-external-id.use-case.ts) — `execute({ tvdbId })` →
 *     `MatchResult` (`{status:'matched',tmdbId,entityId}` |
 *     `{status:'ambiguous',candidates}` | `{status:'not_found'}` |
 *     `{status:'provider_error',retryable}`).
 *   - GetOrSyncShowUseCase (catalog/application/use-cases/
 *     get-or-sync-show.use-case.ts) — `execute(tmdbId)` → `GetOrSyncShowResult`
 *     (`{status:'synced',showId}` | `{status:'not_found'}` |
 *     `{status:'provider_error',retryable}`).
 * Both were verified against their actual source in this tranche (do not
 * trust memory — field/variant names above are copy-checked against the
 * real files as of this spec's writing).
 *
 * ----------------------------------------------------------------------------
 * 1) THE PORT (Anti-Corruption Layer) — brand-new file, NOT yet created:
 * ----------------------------------------------------------------------------
 *
 *   // apps/api/src/import/application/ports/series-resolver.port.ts
 *   export type SeriesResolution =
 *     | { outcome: 'resolved'; showId: string; showTmdbId: number }
 *     | { outcome: 'unresolved'; reason: string }
 *     | { outcome: 'transient'; reason: string };
 *
 *   export interface SeriesResolverPort {
 *     resolveByTvdbId(tvdbId: number): Promise<SeriesResolution>;
 *   }
 *
 *   export const SERIES_RESOLVER = Symbol('SERIES_RESOLVER');
 *
 * This file must NEVER import anything from `catalog/` — no `MatchResult`,
 * no `GetOrSyncShowResult`. It is the ACL boundary: every future import
 * use-case that resolves a series (T-c3+) depends on `SeriesResolverPort`
 * (via the `SERIES_RESOLVER` token) and only ever sees `SeriesResolution`.
 *
 * ----------------------------------------------------------------------------
 * 2) THE ADAPTER/USE-CASE — brand-new file, NOT yet created:
 * ----------------------------------------------------------------------------
 *
 *   // apps/api/src/import/application/use-cases/resolve-series.use-case.ts
 *   import type { MatchResult } from '../../../catalog/application/match-result.js';
 *   import type { GetOrSyncShowResult } from
 *     '../../../catalog/application/use-cases/get-or-sync-show.use-case.js';
 *   import type { SeriesResolution, SeriesResolverPort } from '../ports/series-resolver.port.js';
 *
 *   // Local, STRUCTURAL dependency interfaces — deliberately NOT the
 *   // concrete `ResolveMediaByExternalIdUseCase`/`GetOrSyncShowUseCase`
 *   // classes. Both of those classes hold a `private readonly deps` field,
 *   // which makes them NOMINALLY typed (a plain object literal is not
 *   // assignable to them) — exactly the reason this spec mocks against
 *   // narrow interfaces instead, mirroring every other import-module spec
 *   // (see create-import-job.use-case.spec.ts's FileHasherPort/
 *   // ArchiveReaderPort-shaped mocks). The real catalog classes structurally
 *   // satisfy these interfaces (their public `execute` method matches), so
 *   // passing the actual singletons in production needs no reshaping —
 *   // mirrors the `TmdbHttpClient` / `SearchCatalogTmdbProviderPort`
 *   // precedent noted in catalog.module.ts.
 *   export interface ExternalIdSeriesMatcherDependency {
 *     execute(query: { tvdbId: number }): Promise<MatchResult>;
 *   }
 *   export interface ShowSyncerDependency {
 *     execute(tmdbId: number): Promise<GetOrSyncShowResult>;
 *   }
 *
 *   export interface ResolveSeriesUseCaseDeps {
 *     resolveMediaByExternalId: ExternalIdSeriesMatcherDependency;
 *     getOrSyncShow: ShowSyncerDependency;
 *   }
 *
 *   export class ResolveSeriesUseCase implements SeriesResolverPort {
 *     constructor(private readonly deps: ResolveSeriesUseCaseDeps) {}
 *     resolveByTvdbId(tvdbId: number): Promise<SeriesResolution>;
 *   }
 *
 * This adapter file is the ONLY place in the `import` module allowed to
 * import `MatchResult`/`GetOrSyncShowResult` — everything downstream (future
 * T-c3+ use-cases that inject `SERIES_RESOLVER`) only ever sees
 * `SeriesResolution`. This is what "the port IS the ACL" means concretely.
 *
 * DI wiring (import.module.ts, not part of T-c2's scope but noted for when
 * it is wired): `ImportModule` must `imports: [CatalogModule]` and register
 * `{ provide: SERIES_RESOLVER, inject: [ResolveMediaByExternalIdUseCase,
 * GetOrSyncShowUseCase], useFactory: (resolveMediaByExternalId, getOrSyncShow)
 * => new ResolveSeriesUseCase({ resolveMediaByExternalId, getOrSyncShow }) }`
 * — the same factory-provider shape catalog.module.ts already uses
 * throughout. `CatalogModule` already exports both
 * `ResolveMediaByExternalIdUseCase` and `GetOrSyncShowUseCase` (see its
 * `exports` array), so no new export is needed there.
 *
 * ----------------------------------------------------------------------------
 * 3) BEHAVIOR — the mapping this spec pins down:
 * ----------------------------------------------------------------------------
 *   - Calls `resolveMediaByExternalId.execute({ tvdbId })` FIRST.
 *     - `matched` → calls `getOrSyncShow.execute(tmdbId)` SECOND, with the
 *       exact `tmdbId` from the `matched` result (never the `entityId`).
 *       - `synced` → `{ outcome: 'resolved', showId: <synced.showId>,
 *         showTmdbId: <matched.tmdbId> }`.
 *       - `not_found` → `{ outcome: 'unresolved', reason }` (definitive:
 *         the series matched a TMDB id but that show could not be
 *         fetched/synced — will never succeed on blind retry).
 *       - `provider_error` with `retryable: true` → `{ outcome: 'transient',
 *         reason }`.
 *       - `provider_error` with `retryable: false` → `{ outcome:
 *         'unresolved', reason }` (edge case not spelled out verbatim in the
 *         tranche brief, but a natural reading of `retryable`: a permanent
 *         provider failure must never be treated as retryable — mirrors the
 *         `not_found` branch's "will never succeed on retry" reasoning).
 *     - `not_found` → `{ outcome: 'unresolved', reason }` (never calls
 *       `getOrSyncShow.execute` — short-circuits).
 *     - `ambiguous` → `{ outcome: 'unresolved', reason }` (never calls
 *       `getOrSyncShow.execute`).
 *     - `provider_error` with `retryable: true` → `{ outcome: 'transient',
 *       reason }` (never calls `getOrSyncShow.execute`).
 *     - `provider_error` with `retryable: false` → `{ outcome: 'unresolved',
 *       reason }` (never calls `getOrSyncShow.execute`; same reasoning as
 *       above).
 *   - Every `reason` string produced for an `unresolved`/`transient` outcome
 *     MUST mention the `tvdbId` that was being resolved (debuggability —
 *     e.g. `` `No TMDB match found for TVDB id ${tvdbId}.` ``). Exact wording
 *     is free; this spec only asserts the id appears in the string.
 *
 * ----------------------------------------------------------------------------
 * 4) MEMOIZATION — run-scoped cache, keyed by `tvdbId`, per INSTANCE:
 * ----------------------------------------------------------------------------
 *   - `resolved` and `unresolved` outcomes ARE memoized: a second
 *     `resolveByTvdbId(sameTvdbId)` call on the SAME `ResolveSeriesUseCase`
 *     instance must NOT re-invoke `resolveMediaByExternalId.execute` nor
 *     `getOrSyncShow.execute` — it returns the cached `SeriesResolution`
 *     as-is. Rationale: within one import run, a series that is
 *     permanently unresolved (bad/deleted TVDB id) will stay unresolved —
 *     re-querying TMDB for every episode/rating row referencing the same
 *     show would be pure waste (an import file can reference the same show
 *     hundreds of times across episodes/seasons/favorites/ratings).
 *   - `transient` outcomes are DELIBERATELY NOT memoized: a transient
 *     failure (network blip, TMDB 429/5xx) is by definition something a
 *     LATER call in the same run might succeed at, and the caller (a future
 *     T-c3+ use-case) is expected to leave the record PENDING and retry —
 *     caching a transient failure would permanently poison every subsequent
 *     lookup of that same show for the rest of the run, turning a transient
 *     blip into a de-facto permanent one. This is the "cohesive choice"
 *     requested by the T-c2 brief; the test below
 *     ("does NOT memoize a transient outcome...") pins it down by asserting
 *     the catalog use-cases ARE re-invoked on a second call and that a
 *     "recovered" second attempt is reflected in the second call's result.
 *   - The cache is keyed by `tvdbId` alone — two different `tvdbId`s never
 *     share a cache entry.
 *
 * ----------------------------------------------------------------------------
 * Constraints honored by this tranche (T-c2 is intentionally isolated):
 *   - No Prisma migration, no schema change.
 *   - No dependency on `ImportRecord`/`ImportJob` or any other import-module
 *     port — `ResolveSeriesUseCase` only depends on the two structural
 *     dependencies above.
 * ============================================================================
 */

const TVDB_ID = 84958;
const OTHER_TVDB_ID = 12345;
const TMDB_ID = 1396; // Breaking Bad's real TMDB id, used only as a realistic fixture value
const ENTITY_ID = 'catalog-entity-1396'; // must NEVER leak into showTmdbId — only tmdbId may
const SHOW_ID = 'show-uuid-1';

/**
 * NOTE FOR THE GREEN-PHASE DEVELOPER: `MatchedResult` gained a required
 * `mediaType` field (see `resolve-media-by-external-id.use-case.spec.ts`'s
 * NOTE for the full prerequisite). This helper only ever stands in for a
 * SHOW match — `mediaType: 'SHOW'` is hardcoded accordingly. No change is
 * needed in `resolve-series.use-case.ts` itself: per that same NOTE, it only
 * ever reads `match.tmdbId`/`match.status` off the `MatchResult` it receives.
 */
function matched(tmdbId = TMDB_ID, entityId = ENTITY_ID): MatchResult {
  return { status: 'matched', tmdbId, entityId, mediaType: 'SHOW' };
}

function synced(showId = SHOW_ID): GetOrSyncShowResult {
  return { status: 'synced', showId };
}

function createDeps() {
  const resolveMediaByExternalId = {
    execute: jest.fn<(query: { tvdbId: number }) => Promise<MatchResult>>((_query) =>
      Promise.reject(new Error('resolveMediaByExternalId.execute default stub was not overridden by the test')),
    ),
  };
  const getOrSyncShow = {
    execute: jest.fn<(tmdbId: number) => Promise<GetOrSyncShowResult>>((_tmdbId) =>
      Promise.reject(new Error('getOrSyncShow.execute default stub was not overridden by the test')),
    ),
  };
  return { resolveMediaByExternalId, getOrSyncShow };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ResolveSeriesUseCase {
  return new ResolveSeriesUseCase(deps);
}

/**
 * Narrows a `SeriesResolution` to its `reason`-carrying variants
 * (`unresolved`/`transient`) via a real control-flow check rather than an
 * `as` cast — keeps this spec compatible with the repo's strict-typecheck
 * narrowing convention (see git history: "fix strict-typecheck narrowing in
 * shared contract specs").
 */
function expectReasonToMention(
  result: { outcome: string; reason?: string },
  tvdbId: number,
): void {
  if (result.outcome !== 'unresolved' && result.outcome !== 'transient') {
    throw new Error(`expected an 'unresolved' or 'transient' outcome, got '${result.outcome}'`);
  }
  expect(result.reason).toEqual(expect.stringContaining(String(tvdbId)));
}

describe('ResolveSeriesUseCase', () => {
  describe('resolveByTvdbId — happy path (matched then synced)', () => {
    it('resolves to { outcome: "resolved", showId, showTmdbId } when both catalog steps succeed', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matched());
      deps.getOrSyncShow.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result).toEqual({ outcome: 'resolved', showId: SHOW_ID, showTmdbId: TMDB_ID });
    });

    it('calls resolveMediaByExternalId.execute with exactly { tvdbId }', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matched());
      deps.getOrSyncShow.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      await useCase.resolveByTvdbId(TVDB_ID);

      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledWith({ tvdbId: TVDB_ID });
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(1);
    });

    it('calls getOrSyncShow.execute with the matched TMDB id, never the entityId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matched(TMDB_ID, ENTITY_ID));
      deps.getOrSyncShow.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      await useCase.resolveByTvdbId(TVDB_ID);

      expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(TMDB_ID);
      expect(deps.getOrSyncShow.execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('resolveByTvdbId — resolve-media-by-external-id step fails definitively', () => {
    it('maps a "not_found" match result to { outcome: "unresolved" } mentioning the tvdbId, without ever calling getOrSyncShow', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expectReasonToMention(result, TVDB_ID);
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
    });

    it('maps an "ambiguous" match result to { outcome: "unresolved" }, without ever calling getOrSyncShow', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({
        status: 'ambiguous',
        candidates: [
          { tmdbId: 1, title: 'Show A', originalTitle: null, year: 2010, mediaType: 'SHOW', score: 0.5 },
          { tmdbId: 2, title: 'Show B', originalTitle: null, year: 2011, mediaType: 'SHOW', score: 0.5 },
        ],
      });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
    });
  });

  describe('resolveByTvdbId — resolve-media-by-external-id step fails at the provider', () => {
    it('maps a retryable provider_error to { outcome: "transient" } mentioning the tvdbId, without ever calling getOrSyncShow', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('transient');
      expectReasonToMention(result, TVDB_ID);
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
    });

    it('maps a NON-retryable provider_error to { outcome: "unresolved" } (permanent failure), without ever calling getOrSyncShow', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
    });
  });

  describe('resolveByTvdbId — get-or-sync-show step fails after a successful match', () => {
    it('maps a "not_found" sync result to { outcome: "unresolved" } mentioning the tvdbId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matched());
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expectReasonToMention(result, TVDB_ID);
    });

    it('maps a retryable provider_error sync result to { outcome: "transient" } mentioning the tvdbId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matched());
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('transient');
      expectReasonToMention(result, TVDB_ID);
    });

    it('maps a NON-retryable provider_error sync result to { outcome: "unresolved" }', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matched());
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
    });
  });

  describe('memoization within a single run (same ResolveSeriesUseCase instance)', () => {
    it('memoizes a "resolved" outcome: a second call for the same tvdbId re-invokes NEITHER catalog use-case and returns the same result', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matched());
      deps.getOrSyncShow.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTvdbId(TVDB_ID);
      const second = await useCase.resolveByTvdbId(TVDB_ID);

      expect(second).toEqual(first);
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(1);
      expect(deps.getOrSyncShow.execute).toHaveBeenCalledTimes(1);
    });

    it('memoizes a definitive "unresolved" outcome (e.g. not_found): a second call does not re-invoke resolveMediaByExternalId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTvdbId(TVDB_ID);
      const second = await useCase.resolveByTvdbId(TVDB_ID);

      expect(second).toEqual(first);
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(1);
    });

    it('does NOT memoize a transient outcome, allowing a later call in the same run to retry and observe a recovered result', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute
        .mockResolvedValueOnce({ status: 'provider_error', retryable: true })
        .mockResolvedValueOnce(matched());
      deps.getOrSyncShow.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTvdbId(TVDB_ID);
      const second = await useCase.resolveByTvdbId(TVDB_ID);

      expect(first.outcome).toBe('transient');
      expect(second).toEqual({ outcome: 'resolved', showId: SHOW_ID, showTmdbId: TMDB_ID });
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(2);
    });

    it('resolves two different tvdbIds independently — each keeps its own cache entry and invokes the catalog use-cases separately', async () => {
      const deps = createDeps();
      const OTHER_TMDB_ID = 246;
      const OTHER_SHOW_ID = 'show-uuid-2';
      deps.resolveMediaByExternalId.execute.mockImplementation(({ tvdbId }) =>
        Promise.resolve(
          tvdbId === TVDB_ID ? matched(TMDB_ID, ENTITY_ID) : matched(OTHER_TMDB_ID, 'catalog-entity-246'),
        ),
      );
      deps.getOrSyncShow.execute.mockImplementation((tmdbId) =>
        Promise.resolve(tmdbId === TMDB_ID ? synced(SHOW_ID) : synced(OTHER_SHOW_ID)),
      );
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTvdbId(TVDB_ID);
      const second = await useCase.resolveByTvdbId(OTHER_TVDB_ID);

      expect(first).toEqual({ outcome: 'resolved', showId: SHOW_ID, showTmdbId: TMDB_ID });
      expect(second).toEqual({ outcome: 'resolved', showId: OTHER_SHOW_ID, showTmdbId: OTHER_TMDB_ID });
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(2);
      expect(deps.getOrSyncShow.execute).toHaveBeenCalledTimes(2);
    });
  });

  describe('SERIES_RESOLVER DI token', () => {
    it('is a defined, unique Symbol', () => {
      expect(typeof SERIES_RESOLVER).toBe('symbol');
      expect(SERIES_RESOLVER.toString()).toContain('SERIES_RESOLVER');
    });
  });
});
