import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';

import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { GetCatalogSummariesUseCase } from '../application/use-cases/get-catalog-summaries.use-case.js';
import { GetLocalizedOverviewUseCase } from '../application/use-cases/get-localized-overview.use-case.js';
import { GetMovieAggregateUseCase } from '../application/use-cases/get-movie-aggregate.use-case.js';
import { GetRecommendationsUseCase } from '../application/use-cases/get-recommendations.use-case.js';
import { GetTrendingUseCase } from '../application/use-cases/get-trending.use-case.js';
import { GetMovieDetailsUseCase } from '../application/use-cases/get-movie-details.use-case.js';
import { GetOrSyncShowUseCase } from '../application/use-cases/get-or-sync-show.use-case.js';
import { GetShowAggregateUseCase } from '../application/use-cases/get-show-aggregate.use-case.js';
import { GetWatchProvidersUseCase } from '../application/use-cases/get-watch-providers.use-case.js';
import { CATALOG_TARGET_LOCATOR } from '../application/ports/catalog-target-locator.port.js';
import { ResolveMediaByExternalIdUseCase } from '../application/use-cases/resolve-media-by-external-id.use-case.js';
import { ResolveMediaByTitleUseCase } from '../application/use-cases/resolve-media-by-title.use-case.js';
import { SearchCatalogUseCase } from '../application/use-cases/search-catalog.use-case.js';
import { CatalogMatchCacheAdapter } from '../infrastructure/catalog-match-cache.adapter.js';
import { GetMovieDetailsCacheAdapter } from '../infrastructure/get-movie-details-cache.adapter.js';
import { GetMovieDetailsTmdbProviderAdapter } from '../infrastructure/get-movie-details-tmdb-provider.adapter.js';
import { GetWatchProvidersTmdbProviderAdapter } from '../infrastructure/get-watch-providers-tmdb-provider.adapter.js';
import { GetOrSyncShowCacheAdapter } from '../infrastructure/get-or-sync-show-cache.adapter.js';
import { GetOrSyncShowTmdbProviderAdapter } from '../infrastructure/get-or-sync-show-tmdb-provider.adapter.js';
import { PrismaCatalogCacheRepository } from '../infrastructure/prisma-catalog-cache.repository.js';
import { SystemClock } from '../infrastructure/system-clock.js';
import { TmdbHttpClient } from '../infrastructure/tmdb-http-client.js';
import { CatalogCollectionsController } from './catalog-collections.controller.js';
import { CatalogController } from './catalog.controller.js';

/**
 * Show/season/episode/movie cache freshness window (InitialPrompt.md §5/§8).
 *
 * Realistic production policy for "how long is TMDB metadata considered
 * fresh": shows ~12h (`12 * 60 * 60 * 1000`) and movies ~30d
 * (`30 * 24 * 60 * 60 * 1000`) — movies rarely change post-release, while a
 * still-airing show's episode/season data can shift within a day. These used
 * to be tiny placeholder values (tens of milliseconds), reverse-engineered
 * from apps/api/test/catalog-http.e2e-spec.ts's own real-wall-clock timing;
 * that coupling no longer exists now that the e2e suite overrides the
 * `SystemClock` DI token with a test-controlled `FakeClock` (see that file's
 * `FakeClock` doc comment) to deterministically simulate fresh/stale reads,
 * independent of whatever TTL is configured here.
 *
 * TODO: a finer 3-tier policy — returning show ~12h / ended show ~7d / movie
 * ~30d — would need a TMDB "status" field (returning vs. ended) that the
 * current data model (`ShowFiche`) does not carry. Out of scope here; track
 * as a dedicated follow-up feature.
 */
const SHOW_CACHE_FRESHNESS_TTL_MS = 12 * 60 * 60 * 1000;
const MOVIE_CACHE_FRESHNESS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Localized synopses change even less often than movie metadata; a long TTL
// keeps the per-language overlay essentially a one-time TMDB fetch per title.
const OVERVIEW_CACHE_FRESHNESS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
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
  controllers: [CatalogController, CatalogCollectionsController],
  providers: [
    PrismaCatalogCacheRepository,
    CatalogMatchCacheAdapter,
    GetOrSyncShowCacheAdapter,
    GetOrSyncShowTmdbProviderAdapter,
    GetMovieDetailsCacheAdapter,
    GetMovieDetailsTmdbProviderAdapter,
    GetWatchProvidersTmdbProviderAdapter,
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
      provide: GetWatchProvidersUseCase,
      inject: [GetWatchProvidersTmdbProviderAdapter],
      useFactory: (tmdbProvider: GetWatchProvidersTmdbProviderAdapter): GetWatchProvidersUseCase =>
        new GetWatchProvidersUseCase({ tmdbProvider }),
    },
    // review m1/m2: `SearchCatalogTmdbProviderAdapter` used to exist purely to
    // rename `TmdbHttpClient.searchByTitle` — same signature, same name, no
    // reshaping — so `SearchCatalogUseCase` now depends on `TmdbHttpClient`
    // directly (it already structurally satisfies `SearchCatalogTmdbProviderPort`
    // via its `{ title, mediaType, page }` overload). Contrast with
    // `GetOrSyncShowTmdbProviderAdapter`/`GetMovieDetailsTmdbProviderAdapter`,
    // which stay: they rename `getShowDetails`/`getMovieDetails` to the
    // `fetchShowDetails`/`fetchMovieDetails` names their respective ports
    // expect, a real (if thin) adaptation `useExisting` cannot express.
    {
      provide: SearchCatalogUseCase,
      inject: [TmdbHttpClient],
      useFactory: (tmdbProvider: TmdbHttpClient): SearchCatalogUseCase => new SearchCatalogUseCase({ tmdbProvider }),
    },
    // review M1/M3: the sync-then-read choreography `CatalogController` used
    // to perform itself (calling `GetOrSyncShowUseCase`/`GetMovieDetailsUseCase`
    // AND `PrismaCatalogCacheRepository` directly) now lives in these two
    // use-cases — the controller depends on them alone. `PrismaCatalogCacheRepository`
    // is injected here as the `CatalogAggregateReaderPort` implementation (its
    // read-side aggregate methods), not as an infrastructure escape hatch for
    // the controller.
    {
      provide: GetShowAggregateUseCase,
      inject: [GetOrSyncShowUseCase, PrismaCatalogCacheRepository],
      useFactory: (
        getOrSyncShow: GetOrSyncShowUseCase,
        aggregateReader: PrismaCatalogCacheRepository,
      ): GetShowAggregateUseCase => new GetShowAggregateUseCase({ getOrSyncShow, aggregateReader }),
    },
    {
      provide: GetMovieAggregateUseCase,
      inject: [GetMovieDetailsUseCase, PrismaCatalogCacheRepository],
      useFactory: (
        getMovieDetails: GetMovieDetailsUseCase,
        aggregateReader: PrismaCatalogCacheRepository,
      ): GetMovieAggregateUseCase => new GetMovieAggregateUseCase({ getMovieDetails, aggregateReader }),
    },
    // Batch cache-only summaries for the local-first read models (audit
    // infra-cost #1): reuses the same PrismaCatalogCacheRepository singleton as
    // its CatalogSummaryReaderPort implementation.
    {
      provide: GetCatalogSummariesUseCase,
      inject: [PrismaCatalogCacheRepository],
      useFactory: (summaryReader: PrismaCatalogCacheRepository): GetCatalogSummariesUseCase =>
        new GetCatalogSummariesUseCase({ summaryReader }),
    },
    // Explore discovery rows. Like SearchCatalogUseCase, TmdbHttpClient
    // structurally satisfies each provider port (getTrending/getRecommendations)
    // directly, so no adapter is needed.
    {
      provide: GetTrendingUseCase,
      inject: [TmdbHttpClient],
      useFactory: (tmdbProvider: TmdbHttpClient): GetTrendingUseCase => new GetTrendingUseCase({ tmdbProvider }),
    },
    {
      provide: GetRecommendationsUseCase,
      inject: [TmdbHttpClient],
      useFactory: (tmdbProvider: TmdbHttpClient): GetRecommendationsUseCase =>
        new GetRecommendationsUseCase({ tmdbProvider }),
    },
    // Per-language synopsis overlay: read-through cache over MediaOverview
    // (PrismaCatalogCacheRepository as CatalogOverviewCachePort) + a light TMDB
    // overview fetch (TmdbHttpClient.getMediaOverview).
    {
      provide: GetLocalizedOverviewUseCase,
      inject: [PrismaCatalogCacheRepository, TmdbHttpClient, SystemClock],
      useFactory: (
        cache: PrismaCatalogCacheRepository,
        provider: TmdbHttpClient,
        clock: SystemClock,
      ): GetLocalizedOverviewUseCase =>
        new GetLocalizedOverviewUseCase({
          cache,
          provider,
          clock,
          freshnessTtlMs: OVERVIEW_CACHE_FRESHNESS_TTL_MS,
        }),
    },
    // review Major #2: exposes the SAME `PrismaCatalogCacheRepository`
    // singleton above as `CatalogTargetLocatorPort`, via its DI token, for
    // modules outside `catalog` (currently `ratings`) that need to resolve a
    // show/movie/season/episode by tmdb identity. `useExisting` aliases the
    // provider already registered two lines up — it does NOT create a second
    // instance — so a consumer no longer has to `new PrismaCatalogCacheRepository(...)`
    // itself (crossing the module boundary into another module's
    // infrastructure) to get the same capability.
    { provide: CATALOG_TARGET_LOCATOR, useExisting: PrismaCatalogCacheRepository },
  ],
  exports: [
    GetShowAggregateUseCase,
    ResolveMediaByExternalIdUseCase,
    ResolveMediaByTitleUseCase,
    GetOrSyncShowUseCase,
    GetMovieDetailsUseCase,
    GetWatchProvidersUseCase,
    SearchCatalogUseCase,
    CATALOG_TARGET_LOCATOR,
  ],
})
export class CatalogModule {}
