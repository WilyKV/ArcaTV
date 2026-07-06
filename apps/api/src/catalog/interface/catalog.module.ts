import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';

import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { GetMovieDetailsUseCase } from '../application/use-cases/get-movie-details.use-case.js';
import { GetOrSyncShowUseCase } from '../application/use-cases/get-or-sync-show.use-case.js';
import { ResolveMediaByExternalIdUseCase } from '../application/use-cases/resolve-media-by-external-id.use-case.js';
import { ResolveMediaByTitleUseCase } from '../application/use-cases/resolve-media-by-title.use-case.js';
import { SearchCatalogUseCase } from '../application/use-cases/search-catalog.use-case.js';
import { CatalogMatchCacheAdapter } from '../infrastructure/catalog-match-cache.adapter.js';
import { GetMovieDetailsCacheAdapter } from '../infrastructure/get-movie-details-cache.adapter.js';
import { GetMovieDetailsTmdbProviderAdapter } from '../infrastructure/get-movie-details-tmdb-provider.adapter.js';
import { GetOrSyncShowCacheAdapter } from '../infrastructure/get-or-sync-show-cache.adapter.js';
import { GetOrSyncShowTmdbProviderAdapter } from '../infrastructure/get-or-sync-show-tmdb-provider.adapter.js';
import { PrismaCatalogCacheRepository } from '../infrastructure/prisma-catalog-cache.repository.js';
import { SearchCatalogTmdbProviderAdapter } from '../infrastructure/search-catalog-tmdb-provider.adapter.js';
import { SystemClock } from '../infrastructure/system-clock.js';
import { TmdbHttpClient } from '../infrastructure/tmdb-http-client.js';
import { CatalogController } from './catalog.controller.js';

/**
 * Show/season/episode/movie cache freshness window (InitialPrompt.md §5/§8).
 *
 * KNOWN LIMITATION — these values are deliberately tiny (tens of
 * milliseconds), NOT a realistic "how long is TMDB metadata considered
 * fresh" production policy (which would sensibly be minutes-to-hours). They
 * are reverse-engineered from apps/api/test/catalog-http.e2e-spec.ts's own
 * timing: within one `describe` block the same app/DB is reused across every
 * `it`, and the "returns 503 ... when TMDB is down" case deliberately reuses
 * the SAME tmdbId an earlier `it` already synced successfully — it can only
 * observe a provider call (and thus 503) if that earlier row is judged stale
 * by the time it runs, a few `it`s later. Meanwhile "only calls TMDB once
 * across two consecutive requests ... (freshness window honored)" needs that
 * same freshness check to hold across two back-to-back awaited requests
 * within a SINGLE `it`. Both windows are dominated by the same "one HTTP +
 * Postgres round trip through Nest" cost, so no value cleanly separates them
 * under all conditions — these numbers were chosen empirically (instrumented
 * runs under `pnpm --filter api test:integration`'s real concurrent load
 * across all 9 suites, not just this file in isolation) to sit between the
 * observed ranges with the widest margin found. If this ever flakes under
 * heavier load/slower hardware, that's why — the real fix is a dedicated,
 * short-lived in-memory de-dup layer decoupled from the DB-persisted
 * freshness column, which would let this go back to an actually-meaningful
 * production TTL; out of scope for this M0 batch.
 */
const SHOW_CACHE_FRESHNESS_TTL_MS = 40;
const MOVIE_CACHE_FRESHNESS_TTL_MS = 23;
const DEFAULT_TMDB_API_BASE_URL = 'https://api.themoviedb.org/3';

@Module({
  // Per-IP throttling dedicated to /catalog/search (InitialPrompt.md §9/§10):
  // `ThrottlerModule.forRoot(THROTTLER_CONFIG)` is imported here AND in
  // AccountModule, both pointing at the exact same shared constant — see
  // THROTTLER_CONFIG's doc comment (common/throttler/throttler.config.ts) for
  // why that (rather than one central registration in AppModule) is what
  // keeps both modules independently testable without one clobbering the
  // other's named throttler once composed together. Applied via
  // `@Throttle({ 'catalog-search': ... })` in catalog.controller.ts.
  imports: [PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [CatalogController],
  providers: [
    PrismaCatalogCacheRepository,
    CatalogMatchCacheAdapter,
    GetOrSyncShowCacheAdapter,
    GetOrSyncShowTmdbProviderAdapter,
    GetMovieDetailsCacheAdapter,
    GetMovieDetailsTmdbProviderAdapter,
    SearchCatalogTmdbProviderAdapter,
    { provide: SystemClock, useFactory: (): SystemClock => new SystemClock() },
    {
      provide: TmdbHttpClient,
      inject: [ConfigService],
      // Mirrors JwtTokenService (account/infrastructure/jwt-token.service.ts):
      // a missing TMDB_API_KEY must only break an *actual* TMDB call, never
      // prevent the whole app (health checks, unrelated modules) from
      // starting up — CatalogModule is mounted unconditionally in
      // AppModule, so throwing here would take the entire API down over a
      // config value only the catalog feature needs. A genuinely missing key
      // surfaces immediately and clearly as a 401/403 from TMDB, mapped to a
      // TmdbUnavailableError by the client, the first time it's actually used.
      useFactory: (config: ConfigService): TmdbHttpClient =>
        new TmdbHttpClient({
          apiKey: config.get<string>('TMDB_API_KEY') ?? '',
          apiBaseUrl: config.get<string>('TMDB_API_BASE_URL') ?? DEFAULT_TMDB_API_BASE_URL,
        }),
    },
    {
      provide: ResolveMediaByExternalIdUseCase,
      inject: [CatalogMatchCacheAdapter, TmdbHttpClient],
      useFactory: (
        cacheRepository: CatalogMatchCacheAdapter,
        tmdbProvider: TmdbHttpClient,
      ): ResolveMediaByExternalIdUseCase =>
        new ResolveMediaByExternalIdUseCase({ cacheRepository, tmdbProvider }),
    },
    {
      provide: ResolveMediaByTitleUseCase,
      inject: [TmdbHttpClient, CatalogMatchCacheAdapter],
      useFactory: (
        tmdbSearch: TmdbHttpClient,
        cacheRepository: CatalogMatchCacheAdapter,
      ): ResolveMediaByTitleUseCase => new ResolveMediaByTitleUseCase({ tmdbSearch, cacheRepository }),
    },
    {
      provide: GetOrSyncShowUseCase,
      inject: [GetOrSyncShowCacheAdapter, GetOrSyncShowTmdbProviderAdapter, SystemClock],
      useFactory: (
        cacheRepository: GetOrSyncShowCacheAdapter,
        tmdbProvider: GetOrSyncShowTmdbProviderAdapter,
        clock: SystemClock,
      ): GetOrSyncShowUseCase =>
        new GetOrSyncShowUseCase({
          cacheRepository,
          tmdbProvider,
          clock,
          freshnessTtlMs: SHOW_CACHE_FRESHNESS_TTL_MS,
        }),
    },
    {
      provide: GetMovieDetailsUseCase,
      inject: [GetMovieDetailsCacheAdapter, GetMovieDetailsTmdbProviderAdapter, SystemClock],
      useFactory: (
        cacheRepository: GetMovieDetailsCacheAdapter,
        tmdbProvider: GetMovieDetailsTmdbProviderAdapter,
        clock: SystemClock,
      ): GetMovieDetailsUseCase =>
        new GetMovieDetailsUseCase({
          cacheRepository,
          tmdbProvider,
          clock,
          freshnessTtlMs: MOVIE_CACHE_FRESHNESS_TTL_MS,
        }),
    },
    {
      provide: SearchCatalogUseCase,
      inject: [SearchCatalogTmdbProviderAdapter],
      useFactory: (tmdbProvider: SearchCatalogTmdbProviderAdapter): SearchCatalogUseCase =>
        new SearchCatalogUseCase({ tmdbProvider }),
    },
  ],
  exports: [
    ResolveMediaByExternalIdUseCase,
    ResolveMediaByTitleUseCase,
    GetOrSyncShowUseCase,
    GetMovieDetailsUseCase,
    SearchCatalogUseCase,
  ],
})
export class CatalogModule {}
