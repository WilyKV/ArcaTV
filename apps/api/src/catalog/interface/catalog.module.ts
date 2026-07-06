import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { GetOrSyncShowUseCase } from '../application/use-cases/get-or-sync-show.use-case.js';
import { ResolveMediaByExternalIdUseCase } from '../application/use-cases/resolve-media-by-external-id.use-case.js';
import { ResolveMediaByTitleUseCase } from '../application/use-cases/resolve-media-by-title.use-case.js';
import { CatalogMatchCacheAdapter } from '../infrastructure/catalog-match-cache.adapter.js';
import { GetOrSyncShowCacheAdapter } from '../infrastructure/get-or-sync-show-cache.adapter.js';
import { GetOrSyncShowTmdbProviderAdapter } from '../infrastructure/get-or-sync-show-tmdb-provider.adapter.js';
import { PrismaCatalogCacheRepository } from '../infrastructure/prisma-catalog-cache.repository.js';
import { SystemClock } from '../infrastructure/system-clock.js';
import { TmdbHttpClient } from '../infrastructure/tmdb-http-client.js';

/** Show/season/episode cache freshness window (InitialPrompt.md §5/§8). */
const SHOW_CACHE_FRESHNESS_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TMDB_API_BASE_URL = 'https://api.themoviedb.org/3';

@Module({
  imports: [PrismaModule],
  providers: [
    PrismaCatalogCacheRepository,
    CatalogMatchCacheAdapter,
    GetOrSyncShowCacheAdapter,
    GetOrSyncShowTmdbProviderAdapter,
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
  ],
  exports: [ResolveMediaByExternalIdUseCase, ResolveMediaByTitleUseCase, GetOrSyncShowUseCase],
})
export class CatalogModule {}
