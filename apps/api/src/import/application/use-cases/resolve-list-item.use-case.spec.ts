import { describe, expect, it, jest } from '@jest/globals';

import type { GetMovieDetailsResult } from '../../../catalog/application/use-cases/get-movie-details.use-case.js';
import type { GetOrSyncShowResult } from '../../../catalog/application/use-cases/get-or-sync-show.use-case.js';
// T-e (RED): neither of these two modules exists yet — importing them here
// is intentional, same convention as every other new port/use-case pair in
// this module (`series-resolver.port.ts`+`resolve-series.use-case.ts`,
// `movie-resolver.port.ts`+`resolve-movie.use-case.ts`,
// `import-rating-writer.port.ts`+`prisma-import-rating-writer.repository.ts`):
// until the Green-phase developer creates both files, this whole spec file
// fails to type-check, which IS the expected Red state.
import { LIST_ITEM_RESOLVER, type ListItemResolution } from '../ports/list-item-resolver.port.js';
import { ResolveListItemUseCase } from './resolve-list-item.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-e (list-item resolver, ACL,
 * mediaType-aware)
 * ============================================================================
 * Mirrors `resolve-series.use-case.spec.ts` / `resolve-movie.use-case.spec.ts`
 * structurally (pure use-case unit test, no I/O, mocked catalog
 * dependencies), but this resolver is the FIRST one in the import module that
 * must decide, per tvdbId, whether it is resolving a SHOW or a MOVIE — every
 * other resolver in this module already knows its target kind from the
 * `ImportItem` variant itself (`resolve-series` is only ever called for a
 * show-shaped item, `resolve-movie` only for a movie-shaped item).
 * `ListItemResolverPort.resolveByTvdbId(tvdbId: number)` deliberately takes
 * NO mediaType hint (see list-item-resolver.port.ts) — TV Time's own parser
 * (`lists.parser.ts`) DOES already derive a `mediaType` per list item from
 * the artwork URL / `type:series` tag, but that is a best-effort guess from
 * a URL substring or a free-text tag, not authoritative TMDB data. This
 * resolver re-derives mediaType from the catalog match itself (TMDB's
 * `/find/{external_id}` response tells us whether the id matched a TV
 * series or a movie), so a wrong parser-side guess self-corrects here.
 *
 * ----------------------------------------------------------------------------
 * BLOCKING PREREQUISITE — `MatchResult`'s `matched` variant does not
 * currently carry `mediaType` (verified directly against
 * `apps/api/src/catalog/application/match-result.ts`):
 * ----------------------------------------------------------------------------
 *   export interface MatchedResult {
 *     status: 'matched';
 *     tmdbId: number;
 *     entityId: string;
 *   }
 * `ResolveMediaByExternalIdUseCase.execute()` INTERNALLY already knows the
 * mediaType on every path (`CachedMediaRecord.mediaType` on a cache hit,
 * `upserted.mediaType` on a cache miss — `upsertByTmdbId`'s return value
 * already carries it) but currently discards it before returning
 * `{ status: 'matched', tmdbId, entityId }`. Before `ResolveListItemUseCase`
 * can be implemented as specified below, this catalog-layer gap must be
 * closed:
 *
 *   1. `apps/api/src/catalog/application/match-result.ts` — add `mediaType:
 *      CatalogMediaType` to `MatchedResult`.
 *   2. `apps/api/src/catalog/application/use-cases/resolve-media-by-external-id.use-case.ts`
 *      — populate it in BOTH branches of `execute()`:
 *      `return { status: 'matched', tmdbId: cached.tmdbId, entityId: cached.entityId, mediaType: cached.mediaType };`
 *      and
 *      `return { status: 'matched', tmdbId: upserted.tmdbId, entityId: upserted.entityId, mediaType: upserted.mediaType };`
 *   3. This is an ADDITIVE field, but
 *      `apps/api/src/catalog/application/use-cases/resolve-media-by-external-id.use-case.spec.ts`
 *      asserts the FULL shape with `toEqual` (Jest's `toEqual` fails on an
 *      extra, unexpected property) at THREE call sites — these must be
 *      updated in the SAME change, or that catalog spec regresses from green
 *      to red:
 *        - line ~115: `expect(result).toEqual({ status: 'matched', tmdbId: 1399, entityId: 'entity-cached' });`
 *          -> add `mediaType: 'SHOW'` (the fixture's cached record is `{ ..., mediaType: 'SHOW' }`).
 *        - line ~172: `expect(result).toEqual({ status: 'matched', tmdbId: 1399, entityId: 'entity-new' });`
 *          -> add `mediaType: 'SHOW'`.
 *        - line ~200: `expect(result).toEqual({ status: 'matched', tmdbId: 438631, entityId: 'entity-new' });`
 *          -> add `mediaType: 'MOVIE'`.
 *   4. `resolve-series.use-case.ts` / `resolve-movie.use-case.ts` only ever
 *      read `match.tmdbId`/`match.status` off `MatchResult` — this additive
 *      field does not require any change on their side.
 *
 * This spec file deliberately does NOT import the real `MatchResult` type
 * for its mock (to avoid conflating "resolve-list-item.use-case.ts is
 * missing" with "MatchResult is missing a field" as two independent causes
 * of the same compile error) — instead it declares a local
 * `ListItemMatchResult` mirror, shaped exactly like `MatchResult` PLUS the
 * `mediaType` field the real type must gain per the prerequisite above. Once
 * that prerequisite lands, `ResolveListItemUseCase`'s real dependency
 * signature is `execute(query: { tvdbId: number }): Promise<MatchResult>`
 * (the real, now-extended, catalog type) — exactly like
 * `ExternalIdSeriesMatcherDependency` in `resolve-series.use-case.ts`.
 *
 * ----------------------------------------------------------------------------
 * ALGORITHM (mirrors `ResolveSeriesUseCase`/`ResolveMovieUseCase`'s shape,
 * fanning out to ONE of two catalog syncers based on the match's mediaType):
 * ----------------------------------------------------------------------------
 *   resolveByTvdbId(tvdbId):
 *     if cache has tvdbId -> return cached (resolved/unresolved only, see below)
 *     match = resolveMediaByExternalId.execute({ tvdbId })
 *     not_found / ambiguous          -> unresolved
 *     provider_error(retryable)      -> transient
 *     provider_error(!retryable)     -> unresolved
 *     matched, mediaType === 'SHOW'  -> getOrSyncShow.execute(match.tmdbId)
 *       synced           -> resolved { mediaType: 'show', targetId: synced.showId }
 *       not_found         -> unresolved
 *       provider_error(retryable)  -> transient
 *       provider_error(!retryable) -> unresolved
 *       (getMovieDetails is NEVER called on this branch)
 *     matched, mediaType === 'MOVIE' -> getMovieDetails.execute(match.tmdbId)
 *       synced           -> resolved { mediaType: 'movie', targetId: synced.movieId }
 *       not_found         -> unresolved
 *       provider_error(retryable)  -> transient
 *       provider_error(!retryable) -> unresolved
 *       (getOrSyncShow is NEVER called on this branch)
 *   Memoization: `Map<number, ListItemResolution>` keyed by tvdbId ONLY
 *   (there is only ever one canonical answer per tvdbId across a run,
 *   regardless of which list references it) — `resolved`/`unresolved` are
 *   cached, `transient` is NEVER cached (same rationale as
 *   `ResolveSeriesUseCase`/`ResolveMovieUseCase`: a later call in the same
 *   run may retry after a network blip).
 * ============================================================================
 */

const TVDB_ID = 84958;
const OTHER_TVDB_ID = 12345;
const SHOW_TMDB_ID = 1396;
const MOVIE_TMDB_ID = 438631;
const ENTITY_ID = 'catalog-entity-1396'; // must NEVER leak into targetId — only tmdbId-derived ids may
const SHOW_ID = 'show-uuid-1';
const MOVIE_ID = 'movie-uuid-1';

type CatalogMediaType = 'SHOW' | 'MOVIE';

/**
 * Local mirror of the (not-yet-extended) real `MatchResult` — see the NOTE
 * above. Once `MatchedResult` gains `mediaType` in
 * `apps/api/src/catalog/application/match-result.ts`, this local type is a
 * structural duplicate of (a superset of) the real one.
 */
type ListItemMatchResult =
  | { status: 'matched'; tmdbId: number; entityId: string; mediaType: CatalogMediaType }
  | { status: 'ambiguous'; candidates: ReadonlyArray<unknown> }
  | { status: 'not_found' }
  | { status: 'provider_error'; retryable: boolean };

function matchedShow(tmdbId = SHOW_TMDB_ID, entityId = ENTITY_ID): ListItemMatchResult {
  return { status: 'matched', tmdbId, entityId, mediaType: 'SHOW' };
}

function matchedMovie(tmdbId = MOVIE_TMDB_ID, entityId = ENTITY_ID): ListItemMatchResult {
  return { status: 'matched', tmdbId, entityId, mediaType: 'MOVIE' };
}

function syncedShow(showId = SHOW_ID): GetOrSyncShowResult {
  return { status: 'synced', showId };
}

function syncedMovie(movieId = MOVIE_ID): GetMovieDetailsResult {
  return { status: 'synced', movieId };
}

function createDeps() {
  const resolveMediaByExternalId = {
    execute: jest.fn<(query: { tvdbId: number }) => Promise<ListItemMatchResult>>((_query) =>
      Promise.reject(new Error('resolveMediaByExternalId.execute default stub was not overridden by the test')),
    ),
  };
  const getOrSyncShow = {
    execute: jest.fn<(tmdbId: number) => Promise<GetOrSyncShowResult>>((_tmdbId) =>
      Promise.reject(new Error('getOrSyncShow.execute default stub was not overridden by the test')),
    ),
  };
  const getMovieDetails = {
    execute: jest.fn<(tmdbId: number) => Promise<GetMovieDetailsResult>>((_tmdbId) =>
      Promise.reject(new Error('getMovieDetails.execute default stub was not overridden by the test')),
    ),
  };
  return { resolveMediaByExternalId, getOrSyncShow, getMovieDetails };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ResolveListItemUseCase {
  // The real production constructor takes `{ resolveMediaByExternalId,
  // getOrSyncShow, getMovieDetails }` — see the NOTE above. Once the
  // catalog-layer prerequisite lands, `deps.resolveMediaByExternalId`'s
  // `execute` return type becomes the REAL (extended) `MatchResult`, at
  // which point this local `ListItemMatchResult` mock satisfies it
  // structurally without any change needed here.
  return new ResolveListItemUseCase(deps);
}

function expectReasonToMention(result: ListItemResolution, needle: string | number): void {
  if (result.outcome === 'resolved') {
    throw new Error('expectReasonToMention called on a resolved result, which has no reason field.');
  }
  expect(result.reason).toContain(String(needle));
}

describe('ResolveListItemUseCase', () => {
  describe('resolveByTvdbId — happy path, matched SHOW then synced', () => {
    it('resolves to { outcome: "resolved", mediaType: "show", targetId: showId } when both catalog steps succeed', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedShow());
      deps.getOrSyncShow.execute.mockResolvedValue(syncedShow());
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result).toEqual({ outcome: 'resolved', mediaType: 'show', targetId: SHOW_ID, tmdbId: SHOW_TMDB_ID });
    });

    it('calls resolveMediaByExternalId.execute with exactly { tvdbId }', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedShow());
      deps.getOrSyncShow.execute.mockResolvedValue(syncedShow());
      const useCase = createUseCase(deps);

      await useCase.resolveByTvdbId(TVDB_ID);

      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledWith({ tvdbId: TVDB_ID });
    });

    it('calls getOrSyncShow.execute with the matched TMDB id, never the entityId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedShow(SHOW_TMDB_ID, ENTITY_ID));
      deps.getOrSyncShow.execute.mockResolvedValue(syncedShow());
      const useCase = createUseCase(deps);

      await useCase.resolveByTvdbId(TVDB_ID);

      expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(SHOW_TMDB_ID);
    });

    it('never calls getMovieDetails on a SHOW match', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedShow());
      deps.getOrSyncShow.execute.mockResolvedValue(syncedShow());
      const useCase = createUseCase(deps);

      await useCase.resolveByTvdbId(TVDB_ID);

      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });
  });

  describe('resolveByTvdbId — happy path, matched MOVIE then synced', () => {
    it('resolves to { outcome: "resolved", mediaType: "movie", targetId: movieId } when both catalog steps succeed', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedMovie());
      deps.getMovieDetails.execute.mockResolvedValue(syncedMovie());
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result).toEqual({ outcome: 'resolved', mediaType: 'movie', targetId: MOVIE_ID, tmdbId: MOVIE_TMDB_ID });
    });

    it('calls getMovieDetails.execute with the matched TMDB id, never the entityId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedMovie(MOVIE_TMDB_ID, ENTITY_ID));
      deps.getMovieDetails.execute.mockResolvedValue(syncedMovie());
      const useCase = createUseCase(deps);

      await useCase.resolveByTvdbId(TVDB_ID);

      expect(deps.getMovieDetails.execute).toHaveBeenCalledWith(MOVIE_TMDB_ID);
    });

    it('never calls getOrSyncShow on a MOVIE match', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedMovie());
      deps.getMovieDetails.execute.mockResolvedValue(syncedMovie());
      const useCase = createUseCase(deps);

      await useCase.resolveByTvdbId(TVDB_ID);

      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
    });
  });

  describe('resolveByTvdbId — resolve-media-by-external-id step fails definitively', () => {
    it('maps a "not_found" match result to { outcome: "unresolved" } mentioning the tvdbId, without ever calling getOrSyncShow or getMovieDetails', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expectReasonToMention(result, TVDB_ID);
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });

    it('maps an "ambiguous" match result to { outcome: "unresolved" }, without ever calling getOrSyncShow or getMovieDetails', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({ status: 'ambiguous', candidates: [] });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });
  });

  describe('resolveByTvdbId — resolve-media-by-external-id step fails at the provider', () => {
    it('maps a retryable provider_error to { outcome: "transient" } mentioning the tvdbId, without ever calling getOrSyncShow or getMovieDetails', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('transient');
      expectReasonToMention(result, TVDB_ID);
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });

    it('maps a NON-retryable provider_error to { outcome: "unresolved" } (permanent failure), without ever calling getOrSyncShow or getMovieDetails', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });
  });

  describe('resolveByTvdbId — get-or-sync-show step fails after a SHOW match', () => {
    it('maps a "not_found" sync result to { outcome: "unresolved" } mentioning the tvdbId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedShow());
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expectReasonToMention(result, TVDB_ID);
    });

    it('maps a retryable provider_error sync result to { outcome: "transient" } mentioning the tvdbId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedShow());
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('transient');
      expectReasonToMention(result, TVDB_ID);
    });

    it('maps a NON-retryable provider_error sync result to { outcome: "unresolved" }', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedShow());
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
    });
  });

  describe('resolveByTvdbId — get-movie-details step fails after a MOVIE match', () => {
    it('maps a "not_found" sync result to { outcome: "unresolved" } mentioning the tvdbId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedMovie());
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
      expectReasonToMention(result, TVDB_ID);
    });

    it('maps a retryable provider_error sync result to { outcome: "transient" } mentioning the tvdbId', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedMovie());
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('transient');
      expectReasonToMention(result, TVDB_ID);
    });

    it('maps a NON-retryable provider_error sync result to { outcome: "unresolved" }', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedMovie());
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTvdbId(TVDB_ID);

      expect(result.outcome).toBe('unresolved');
    });
  });

  describe('memoization within a single run (same ResolveListItemUseCase instance)', () => {
    it('memoizes a "resolved" SHOW outcome: a second call for the same tvdbId re-invokes NEITHER catalog use-case and returns the same result', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedShow());
      deps.getOrSyncShow.execute.mockResolvedValue(syncedShow());
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTvdbId(TVDB_ID);
      const second = await useCase.resolveByTvdbId(TVDB_ID);

      expect(second).toEqual(first);
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(1);
      expect(deps.getOrSyncShow.execute).toHaveBeenCalledTimes(1);
    });

    it('memoizes a "resolved" MOVIE outcome: a second call for the same tvdbId re-invokes NEITHER catalog use-case and returns the same result', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockResolvedValue(matchedMovie());
      deps.getMovieDetails.execute.mockResolvedValue(syncedMovie());
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTvdbId(TVDB_ID);
      const second = await useCase.resolveByTvdbId(TVDB_ID);

      expect(second).toEqual(first);
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(1);
      expect(deps.getMovieDetails.execute).toHaveBeenCalledTimes(1);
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
        .mockResolvedValueOnce(matchedShow());
      deps.getOrSyncShow.execute.mockResolvedValue(syncedShow());
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTvdbId(TVDB_ID);
      const second = await useCase.resolveByTvdbId(TVDB_ID);

      expect(first.outcome).toBe('transient');
      expect(second).toEqual({ outcome: 'resolved', mediaType: 'show', targetId: SHOW_ID, tmdbId: SHOW_TMDB_ID });
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(2);
    });

    it('resolves two different tvdbIds independently — each keeps its own cache entry and invokes the catalog use-cases separately', async () => {
      const deps = createDeps();
      deps.resolveMediaByExternalId.execute.mockImplementation((query: { tvdbId: number }) =>
        Promise.resolve(query.tvdbId === TVDB_ID ? matchedShow() : matchedMovie()),
      );
      deps.getOrSyncShow.execute.mockResolvedValue(syncedShow());
      deps.getMovieDetails.execute.mockResolvedValue(syncedMovie());
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTvdbId(TVDB_ID);
      const secondOther = await useCase.resolveByTvdbId(OTHER_TVDB_ID);
      const firstReplay = await useCase.resolveByTvdbId(TVDB_ID);

      expect(first).toEqual({ outcome: 'resolved', mediaType: 'show', targetId: SHOW_ID, tmdbId: SHOW_TMDB_ID });
      expect(secondOther).toEqual({ outcome: 'resolved', mediaType: 'movie', targetId: MOVIE_ID, tmdbId: MOVIE_TMDB_ID });
      expect(firstReplay).toEqual(first);
      expect(deps.resolveMediaByExternalId.execute).toHaveBeenCalledTimes(2);
    });
  });

  describe('LIST_ITEM_RESOLVER DI token', () => {
    it('is a defined, unique Symbol', () => {
      expect(typeof LIST_ITEM_RESOLVER).toBe('symbol');
      expect(LIST_ITEM_RESOLVER.toString()).toBe('Symbol(LIST_ITEM_RESOLVER)');
    });
  });
});
