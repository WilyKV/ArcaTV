import { describe, expect, it, jest } from '@jest/globals';

import type { MatchResult } from '../../../catalog/application/match-result.js';
import type { GetMovieDetailsResult } from '../../../catalog/application/use-cases/get-movie-details.use-case.js';
import { MOVIE_RESOLVER } from '../ports/movie-resolver.port.js';
import { ResolveMovieUseCase } from './resolve-movie.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-d2 -- "Resolveur film (ACL, memoise)")
 * ============================================================================
 * Pure use-case unit test with mocked dependencies -- no network, no Prisma,
 * no ImportJob/ImportRecord involved at all. This is the STRICT MIRROR of
 * T-c2's `ResolveSeriesUseCase` (see resolve-series.use-case.ts and its
 * spec, both read verbatim before writing this file) -- same ACL shape, same
 * memoization contract -- but movies are resolved by TITLE (+optional year),
 * never by an external id (TV Time's export carries no TMDB/IMDb id for
 * movies, only a free-text title and sometimes a year). It chains TWO
 * already-existing catalog use-cases:
 *   - ResolveMediaByTitleUseCase (catalog/application/use-cases/
 *     resolve-media-by-title.use-case.ts) -- `execute({ title, year,
 *     mediaType })` -> `MatchResult` (`{status:'matched',tmdbId,entityId}` |
 *     `{status:'ambiguous',candidates}` | `{status:'not_found'}` |
 *     `{status:'provider_error',retryable}`). `TitleQuery`'s `mediaType`
 *     field is typed `CatalogMediaType` (catalog/application/ports/
 *     catalog-media-type.ts), a `'SHOW' | 'MOVIE'` union -- for movies the
 *     value passed MUST be the literal string `'MOVIE'` (uppercase). This
 *     was verified directly against catalog-media-type.ts and
 *     search-catalog.use-case.ts's own `'MOVIE'` usage; do NOT pass
 *     lowercase `'movie'`.
 *   - GetMovieDetailsUseCase (catalog/application/use-cases/
 *     get-movie-details.use-case.ts) -- `execute(tmdbId)` ->
 *     `GetMovieDetailsResult` (`{status:'synced',movieId}` |
 *     `{status:'not_found'}` | `{status:'provider_error',retryable}`).
 * Both were re-verified against their actual source in this tranche (do not
 * trust memory -- field/variant names above are copy-checked against the
 * real files as of this spec's writing). `CatalogModule` already exports
 * both `ResolveMediaByTitleUseCase` and `GetMovieDetailsUseCase` (see its
 * `exports` array in catalog.module.ts) -- no new catalog export is needed.
 *
 * There is currently NO existing consumer in this codebase that chains
 * "resolve by title" then "get movie details" (confirmed by grepping the
 * `resolveMediaByTitle` dependency name across apps/api/src -- the only
 * consumer of `ResolveMediaByTitleUseCase` today is
 * catalog/interface/catalog.controller.ts's direct search-by-title HTTP
 * endpoint, which does not chain into a sync step). `ResolveMovieUseCase`
 * is therefore the FIRST place this title-to-details chain is written, net
 * new, modeled directly on `ResolveSeriesUseCase`'s tvdbId-to-showId chain --
 * the closest structural precedent is `favorites/application/use-cases/
 * add-favorite.use-case.ts`'s `executeForMovie`, which already calls
 * `getMovieDetails.execute(input.tmdbId)` and reads `result.movieId` off a
 * pre-existing tmdbId (no title-resolve step in front of it), confirming
 * `movieId` (not `id`, not `entityId`) is the correct field name on the
 * `synced` variant.
 *
 * ----------------------------------------------------------------------------
 * 1) THE PORT (Anti-Corruption Layer) -- brand-new file, NOT yet created:
 * ----------------------------------------------------------------------------
 *
 *   // apps/api/src/import/application/ports/movie-resolver.port.ts
 *   export type MovieResolution =
 *     | { outcome: 'resolved'; movieId: string; movieTmdbId: number }
 *     | { outcome: 'unresolved'; reason: string }
 *     | { outcome: 'transient'; reason: string };
 *
 *   export interface MovieResolverPort {
 *     resolveByTitle(title: string, year: number | null): Promise<MovieResolution>;
 *   }
 *
 *   export const MOVIE_RESOLVER = Symbol('MOVIE_RESOLVER');
 *
 * This file must NEVER import anything from `catalog/` -- no `MatchResult`,
 * no `GetMovieDetailsResult`, no `CatalogMediaType`. It is the ACL boundary:
 * every future import use-case that resolves a movie (T-d3+) depends on
 * `MovieResolverPort` (via the `MOVIE_RESOLVER` token) and only ever sees
 * `MovieResolution`.
 *
 * ----------------------------------------------------------------------------
 * 2) THE ADAPTER/USE-CASE -- brand-new file, NOT yet created:
 * ----------------------------------------------------------------------------
 *
 *   // apps/api/src/import/application/use-cases/resolve-movie.use-case.ts
 *   import type { MatchResult } from '../../../catalog/application/match-result.js';
 *   import type { GetMovieDetailsResult } from
 *     '../../../catalog/application/use-cases/get-movie-details.use-case.js';
 *   import type { MovieResolution, MovieResolverPort } from '../ports/movie-resolver.port.js';
 *
 *   // Local, STRUCTURAL dependency interfaces -- deliberately NOT the
 *   // concrete `ResolveMediaByTitleUseCase`/`GetMovieDetailsUseCase`
 *   // classes. Both of those classes hold a `private readonly deps` field,
 *   // which makes them NOMINALLY typed (a plain object literal is not
 *   // assignable to them) -- exactly the reason this spec mocks against
 *   // narrow interfaces instead, mirroring resolve-series.use-case.ts's
 *   // `ExternalIdSeriesMatcherDependency`/`ShowSyncerDependency`. The real
 *   // catalog classes structurally satisfy these interfaces (their public
 *   // `execute` method matches -- TS checks method parameters bivariantly,
 *   // so a narrower `mediaType: 'MOVIE'` literal here is satisfied by the
 *   // real class's wider `mediaType: CatalogMediaType` parameter type), so
 *   // passing the actual singletons in production needs no reshaping.
 *   export interface TitleMovieMatcherDependency {
 *     execute(query: { title: string; year: number | null; mediaType: 'MOVIE' }): Promise<MatchResult>;
 *   }
 *   export interface MovieSyncerDependency {
 *     execute(tmdbId: number): Promise<GetMovieDetailsResult>;
 *   }
 *
 *   export interface ResolveMovieUseCaseDeps {
 *     resolveMediaByTitle: TitleMovieMatcherDependency;
 *     getMovieDetails: MovieSyncerDependency;
 *   }
 *
 *   export class ResolveMovieUseCase implements MovieResolverPort {
 *     constructor(private readonly deps: ResolveMovieUseCaseDeps) {}
 *     resolveByTitle(title: string, year: number | null): Promise<MovieResolution>;
 *   }
 *
 * This adapter file is the ONLY place in the `import` module allowed to
 * import `MatchResult`/`GetMovieDetailsResult`/`CatalogMediaType` --
 * everything downstream (future T-d3+ use-cases that inject `MOVIE_RESOLVER`)
 * only ever sees `MovieResolution`. This is what "the port IS the ACL" means
 * concretely.
 *
 * DI wiring (import.module.ts, not part of T-d2's scope but noted for when
 * it is wired): `ImportModule` must `imports: [CatalogModule]` and register
 * `{ provide: MOVIE_RESOLVER, inject: [ResolveMediaByTitleUseCase,
 * GetMovieDetailsUseCase], useFactory: (resolveMediaByTitle, getMovieDetails)
 * => new ResolveMovieUseCase({ resolveMediaByTitle, getMovieDetails }) }`
 * -- the same factory-provider shape catalog.module.ts and (once wired)
 * `SERIES_RESOLVER` already use.
 *
 * ----------------------------------------------------------------------------
 * 3) BEHAVIOR -- the mapping this spec pins down:
 * ----------------------------------------------------------------------------
 *   - Calls `resolveMediaByTitle.execute({ title, year, mediaType: 'MOVIE' })`
 *     FIRST, with the exact `title`/`year` passed into `resolveByTitle`.
 *     - `matched` -> calls `getMovieDetails.execute(tmdbId)` SECOND, with the
 *       exact `tmdbId` from the `matched` result (never the `entityId`).
 *       - `synced` -> `{ outcome: 'resolved', movieId: <synced.movieId>,
 *         movieTmdbId: <matched.tmdbId> }`.
 *       - `not_found` -> `{ outcome: 'unresolved', reason }` mentioning the
 *         title (definitive: the movie matched a TMDB id but that movie
 *         could not be fetched/synced -- will never succeed on blind retry).
 *       - `provider_error` with `retryable: true` -> `{ outcome: 'transient',
 *         reason }` mentioning the title.
 *       - `provider_error` with `retryable: false` -> `{ outcome:
 *         'unresolved', reason }` mentioning the title (a permanent provider
 *         failure must never be treated as retryable -- mirrors the
 *         `not_found` branch's "will never succeed on retry" reasoning, and
 *         resolve-series.use-case.ts's identical choice for the same
 *         `provider_error`/`retryable:false` case).
 *     - `not_found` -> `{ outcome: 'unresolved', reason }` mentioning the
 *       title (never calls `getMovieDetails.execute` -- short-circuits).
 *     - `ambiguous` -> `{ outcome: 'unresolved', reason }` (never calls
 *       `getMovieDetails.execute` -- never auto-picks a winner among several
 *       plausible titles; mirrors resolve-series's identical choice).
 *     - `provider_error` with `retryable: true` -> `{ outcome: 'transient',
 *       reason }` mentioning the title (never calls `getMovieDetails.execute`).
 *     - `provider_error` with `retryable: false` -> `{ outcome: 'unresolved',
 *       reason }` mentioning the title (never calls `getMovieDetails.execute`).
 *   - Every `reason` string produced for an `unresolved`/`transient` outcome
 *     MUST mention the `title` that was being resolved (debuggability --
 *     e.g. `No TMDB match found for title "${title}".`). Exact wording
 *     is free; this spec only asserts the title appears in the string.
 *
 * ----------------------------------------------------------------------------
 * 4) MEMOIZATION -- run-scoped cache, keyed by (title, year), per INSTANCE:
 * ----------------------------------------------------------------------------
 *   - `resolved` and `unresolved` outcomes ARE memoized: a second
 *     `resolveByTitle(sameTitle, sameYear)` call on the SAME
 *     `ResolveMovieUseCase` instance must NOT re-invoke
 *     `resolveMediaByTitle.execute` nor `getMovieDetails.execute` -- it
 *     returns the cached `MovieResolution` as-is. Same rationale as
 *     resolve-series.use-case.ts: an import file can reference the same
 *     movie many times across favorites/ratings/watchlist rows.
 *   - `transient` outcomes are DELIBERATELY NOT memoized -- same rationale as
 *     resolve-series.use-case.ts (a network blip must remain retryable
 *     within the same run, never permanently poisoned by caching).
 *   - THE CACHE KEY MUST INCLUDE THE YEAR, not just the title: TV Time
 *     exports commonly contain remakes/homonyms (e.g. "Dune" 1984 vs "Dune"
 *     2021) as distinct rows; collapsing them into one cache entry keyed by
 *     title alone would silently misattribute one movie's resolution to the
 *     other. Recommended key shape: a composite string built with an
 *     EXPLICIT null token -- title, a separator, and then either the literal
 *     text "null" (when year is null) or String(year) otherwise. Branch on
 *     `year === null` explicitly rather than relying on incidental
 *     template-literal stringification: plain interpolation of `year`
 *     happens to render `null` and `0` as different substrings today, but
 *     that is fragile and easy to break in a future refactor (e.g. `year ??
 *     ''` would not). Equally acceptable: a nested `Map<string, Map<number |
 *     null, MovieResolution>>` structure, which sidesteps string
 *     concatenation entirely since `Map` keys use SameValueZero equality
 *     (`null` and `0` are never equal there). Either shape is fine; what
 *     this spec pins down is the *observable behavior*: the same (title,
 *     year) pair invoked twice results in a single catalog invocation; the
 *     same title with a DIFFERENT year results in an independent
 *     invocation; and `year: null` must never collide with `year: 0`.
 *
 * ----------------------------------------------------------------------------
 * Constraints honored by this tranche (T-d2 is intentionally isolated):
 *   - No Prisma migration, no schema change.
 *   - No dependency on `ImportRecord`/`ImportJob` or any other import-module
 *     port -- `ResolveMovieUseCase` only depends on the two structural
 *     dependencies above.
 *   - Do NOT wire `MOVIE_RESOLVER`/`ResolveMovieUseCase` into `import.module.ts`
 *     in this tranche -- that is T-d4's job.
 * ============================================================================
 */

const TITLE = 'Dune';
const YEAR = 2021;
const OTHER_TITLE = 'The Matrix';
const OTHER_YEAR = 1999;
const TMDB_ID = 438631; // Dune (2021)'s real TMDB id, used only as a realistic fixture value
const ENTITY_ID = 'catalog-entity-438631'; // must NEVER leak into movieTmdbId -- only tmdbId may
const MOVIE_ID = 'movie-uuid-1';

function matched(tmdbId = TMDB_ID, entityId = ENTITY_ID): MatchResult {
  return { status: 'matched', tmdbId, entityId };
}

function synced(movieId = MOVIE_ID): GetMovieDetailsResult {
  return { status: 'synced', movieId };
}

function createDeps() {
  const resolveMediaByTitle = {
    execute: jest.fn<(query: { title: string; year: number | null; mediaType: 'MOVIE' }) => Promise<MatchResult>>(
      (_query) =>
        Promise.reject(new Error('resolveMediaByTitle.execute default stub was not overridden by the test')),
    ),
  };
  const getMovieDetails = {
    execute: jest.fn<(tmdbId: number) => Promise<GetMovieDetailsResult>>((_tmdbId) =>
      Promise.reject(new Error('getMovieDetails.execute default stub was not overridden by the test')),
    ),
  };
  return { resolveMediaByTitle, getMovieDetails };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ResolveMovieUseCase {
  return new ResolveMovieUseCase(deps);
}

/**
 * Narrows a `MovieResolution` to its `reason`-carrying variants
 * (`unresolved`/`transient`) via a real control-flow check rather than an
 * `as` cast -- keeps this spec compatible with the repo's strict-typecheck
 * narrowing convention (see git history: "fix strict-typecheck narrowing in
 * shared contract specs"), mirroring resolve-series.use-case.spec.ts's
 * `expectReasonToMention` helper.
 */
function expectReasonToMention(result: { outcome: string; reason?: string }, title: string): void {
  if (result.outcome !== 'unresolved' && result.outcome !== 'transient') {
    throw new Error(`expected an 'unresolved' or 'transient' outcome, got '${result.outcome}'`);
  }
  expect(result.reason).toEqual(expect.stringContaining(title));
}

describe('ResolveMovieUseCase', () => {
  describe('resolveByTitle -- happy path (matched then synced)', () => {
    it('resolves to { outcome: "resolved", movieId, movieTmdbId } when both catalog steps succeed', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue(matched());
      deps.getMovieDetails.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTitle(TITLE, YEAR);

      expect(result).toEqual({ outcome: 'resolved', movieId: MOVIE_ID, movieTmdbId: TMDB_ID });
    });

    it('calls resolveMediaByTitle.execute with exactly { title, year, mediaType: "MOVIE" }', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue(matched());
      deps.getMovieDetails.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      await useCase.resolveByTitle(TITLE, YEAR);

      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledWith({ title: TITLE, year: YEAR, mediaType: 'MOVIE' });
      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledTimes(1);
    });

    it('passes year: null through untouched when no year is known', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue(matched());
      deps.getMovieDetails.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      await useCase.resolveByTitle(TITLE, null);

      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledWith({ title: TITLE, year: null, mediaType: 'MOVIE' });
    });

    it('calls getMovieDetails.execute with the matched TMDB id, never the entityId', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue(matched(TMDB_ID, ENTITY_ID));
      deps.getMovieDetails.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      await useCase.resolveByTitle(TITLE, YEAR);

      expect(deps.getMovieDetails.execute).toHaveBeenCalledWith(TMDB_ID);
      expect(deps.getMovieDetails.execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('resolveByTitle -- resolve-media-by-title step fails definitively', () => {
    it('maps a "not_found" match result to { outcome: "unresolved" } mentioning the title, without ever calling getMovieDetails', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTitle(TITLE, YEAR);

      expect(result.outcome).toBe('unresolved');
      expectReasonToMention(result, TITLE);
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });

    it('maps an "ambiguous" match result to { outcome: "unresolved" }, without ever calling getMovieDetails (never auto-matches)', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue({
        status: 'ambiguous',
        candidates: [
          { tmdbId: 1, title: 'Dune', originalTitle: null, year: 1984, mediaType: 'MOVIE', score: 0.5 },
          { tmdbId: 2, title: 'Dune', originalTitle: null, year: 2021, mediaType: 'MOVIE', score: 0.5 },
        ],
      });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTitle(TITLE, YEAR);

      expect(result.outcome).toBe('unresolved');
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });
  });

  describe('resolveByTitle -- resolve-media-by-title step fails at the provider', () => {
    it('maps a retryable provider_error to { outcome: "transient" } mentioning the title, without ever calling getMovieDetails', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTitle(TITLE, YEAR);

      expect(result.outcome).toBe('transient');
      expectReasonToMention(result, TITLE);
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });

    it('maps a NON-retryable provider_error to { outcome: "unresolved" } (permanent failure), without ever calling getMovieDetails', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTitle(TITLE, YEAR);

      expect(result.outcome).toBe('unresolved');
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
    });
  });

  describe('resolveByTitle -- get-movie-details step fails after a successful match', () => {
    it('maps a "not_found" sync result to { outcome: "unresolved" } mentioning the title', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue(matched());
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTitle(TITLE, YEAR);

      expect(result.outcome).toBe('unresolved');
      expectReasonToMention(result, TITLE);
    });

    it('maps a retryable provider_error sync result to { outcome: "transient" } mentioning the title', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue(matched());
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTitle(TITLE, YEAR);

      expect(result.outcome).toBe('transient');
      expectReasonToMention(result, TITLE);
    });

    it('maps a NON-retryable provider_error sync result to { outcome: "unresolved" }', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue(matched());
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = await useCase.resolveByTitle(TITLE, YEAR);

      expect(result.outcome).toBe('unresolved');
    });
  });

  describe('memoization within a single run (same ResolveMovieUseCase instance)', () => {
    it('memoizes a "resolved" outcome: a second call for the same (title, year) re-invokes NEITHER catalog use-case and returns the same result', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue(matched());
      deps.getMovieDetails.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTitle(TITLE, YEAR);
      const second = await useCase.resolveByTitle(TITLE, YEAR);

      expect(second).toEqual(first);
      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledTimes(1);
      expect(deps.getMovieDetails.execute).toHaveBeenCalledTimes(1);
    });

    it('memoizes a definitive "unresolved" outcome (e.g. not_found): a second call does not re-invoke resolveMediaByTitle', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTitle(TITLE, YEAR);
      const second = await useCase.resolveByTitle(TITLE, YEAR);

      expect(second).toEqual(first);
      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledTimes(1);
    });

    it('does NOT memoize a transient outcome, allowing a later call in the same run to retry and observe a recovered result', async () => {
      const deps = createDeps();
      deps.resolveMediaByTitle.execute
        .mockResolvedValueOnce({ status: 'provider_error', retryable: true })
        .mockResolvedValueOnce(matched());
      deps.getMovieDetails.execute.mockResolvedValue(synced());
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTitle(TITLE, YEAR);
      const second = await useCase.resolveByTitle(TITLE, YEAR);

      expect(first.outcome).toBe('transient');
      expect(second).toEqual({ outcome: 'resolved', movieId: MOVIE_ID, movieTmdbId: TMDB_ID });
      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledTimes(2);
    });

    it('resolves two different titles independently -- each keeps its own cache entry and invokes the catalog use-cases separately', async () => {
      const deps = createDeps();
      const OTHER_TMDB_ID = 603;
      const OTHER_MOVIE_ID = 'movie-uuid-2';
      deps.resolveMediaByTitle.execute.mockImplementation(({ title }) =>
        Promise.resolve(
          title === TITLE ? matched(TMDB_ID, ENTITY_ID) : matched(OTHER_TMDB_ID, 'catalog-entity-603'),
        ),
      );
      deps.getMovieDetails.execute.mockImplementation((tmdbId) =>
        Promise.resolve(tmdbId === TMDB_ID ? synced(MOVIE_ID) : synced(OTHER_MOVIE_ID)),
      );
      const useCase = createUseCase(deps);

      const first = await useCase.resolveByTitle(TITLE, YEAR);
      const second = await useCase.resolveByTitle(OTHER_TITLE, OTHER_YEAR);

      expect(first).toEqual({ outcome: 'resolved', movieId: MOVIE_ID, movieTmdbId: TMDB_ID });
      expect(second).toEqual({ outcome: 'resolved', movieId: OTHER_MOVIE_ID, movieTmdbId: OTHER_TMDB_ID });
      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledTimes(2);
      expect(deps.getMovieDetails.execute).toHaveBeenCalledTimes(2);
    });

    it('does NOT collide the cache key for the same title with two different years (e.g. a 1984 remake vs a 2021 remake)', async () => {
      const deps = createDeps();
      const DUNE_1984_TMDB_ID = 928;
      const DUNE_1984_MOVIE_ID = 'movie-uuid-dune-1984';
      const DUNE_2021_MOVIE_ID = 'movie-uuid-dune-2021';
      deps.resolveMediaByTitle.execute.mockImplementation(({ year }) =>
        Promise.resolve(
          year === 1984 ? matched(DUNE_1984_TMDB_ID, 'catalog-entity-928') : matched(TMDB_ID, ENTITY_ID),
        ),
      );
      deps.getMovieDetails.execute.mockImplementation((tmdbId) =>
        Promise.resolve(tmdbId === DUNE_1984_TMDB_ID ? synced(DUNE_1984_MOVIE_ID) : synced(DUNE_2021_MOVIE_ID)),
      );
      const useCase = createUseCase(deps);

      const resolved1984 = await useCase.resolveByTitle('Dune', 1984);
      const resolved2021 = await useCase.resolveByTitle('Dune', 2021);
      // Re-querying either year again must hit the cache, not the provider.
      const resolved1984Again = await useCase.resolveByTitle('Dune', 1984);

      expect(resolved1984).toEqual({ outcome: 'resolved', movieId: DUNE_1984_MOVIE_ID, movieTmdbId: DUNE_1984_TMDB_ID });
      expect(resolved2021).toEqual({ outcome: 'resolved', movieId: DUNE_2021_MOVIE_ID, movieTmdbId: TMDB_ID });
      expect(resolved1984Again).toEqual(resolved1984);
      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledTimes(2);
      expect(deps.getMovieDetails.execute).toHaveBeenCalledTimes(2);
    });

    it('does NOT collide year: null with year: 0 in the cache key', async () => {
      const deps = createDeps();
      const YEAR_ZERO_TMDB_ID = 777;
      const NULL_YEAR_MOVIE_ID = 'movie-uuid-null-year';
      const ZERO_YEAR_MOVIE_ID = 'movie-uuid-zero-year';
      deps.resolveMediaByTitle.execute.mockImplementation(({ year }) =>
        Promise.resolve(year === null ? matched(TMDB_ID, ENTITY_ID) : matched(YEAR_ZERO_TMDB_ID, 'catalog-entity-777')),
      );
      deps.getMovieDetails.execute.mockImplementation((tmdbId) =>
        Promise.resolve(tmdbId === TMDB_ID ? synced(NULL_YEAR_MOVIE_ID) : synced(ZERO_YEAR_MOVIE_ID)),
      );
      const useCase = createUseCase(deps);

      const resolvedNullYear = await useCase.resolveByTitle('Homonym', null);
      const resolvedZeroYear = await useCase.resolveByTitle('Homonym', 0);

      expect(resolvedNullYear).toEqual({ outcome: 'resolved', movieId: NULL_YEAR_MOVIE_ID, movieTmdbId: TMDB_ID });
      expect(resolvedZeroYear).toEqual({ outcome: 'resolved', movieId: ZERO_YEAR_MOVIE_ID, movieTmdbId: YEAR_ZERO_TMDB_ID });
      expect(deps.resolveMediaByTitle.execute).toHaveBeenCalledTimes(2);
    });
  });

  describe('MOVIE_RESOLVER DI token', () => {
    it('is a defined, unique Symbol', () => {
      expect(typeof MOVIE_RESOLVER).toBe('symbol');
      expect(MOVIE_RESOLVER.toString()).toContain('MOVIE_RESOLVER');
    });
  });
});
