import { Controller, Get, Param, Query, UseFilters, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  movieAggregateSchema,
  searchCatalogResultSchema,
  showAggregateSchema,
  type MovieAggregate,
  type SearchCatalogResult,
  type ShowAggregate,
} from '@bingelog/shared';

import { GetMovieDetailsUseCase } from '../application/use-cases/get-movie-details.use-case.js';
import { GetOrSyncShowUseCase } from '../application/use-cases/get-or-sync-show.use-case.js';
import { SearchCatalogUseCase } from '../application/use-cases/search-catalog.use-case.js';
import { MediaNotFoundError, TmdbUnavailableError } from '../domain/errors.js';
import { PrismaCatalogCacheRepository } from '../infrastructure/prisma-catalog-cache.repository.js';
import { CatalogErrorFilter } from './catalog-error.filter.js';
import { CatalogTmdbIdParamDto } from './dto/catalog-tmdb-id-param.dto.js';
import { SearchCatalogQueryDto } from './dto/search-catalog-query.dto.js';

/**
 * Thin HTTP boundary over the catalog use-cases (InitialPrompt.md §4/§9):
 * validation is entirely delegated to Zod DTOs (see `dto/`) run by the
 * global `ZodValidationPipe` — before any TMDB call — and error translation
 * is delegated to `CatalogErrorFilter` (`@UseFilters`, mirroring
 * `AccountController`/`AccountErrorFilter`). `GetOrSyncShowUseCase` /
 * `GetMovieDetailsUseCase` report failure as a *value* (their other caller is
 * the future M1 import pipeline) — this controller is the one place that
 * translates that value into a thrown domain error for the filter to map.
 */
type SyncResult = { status: 'synced' } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean };

@ApiTags('catalog')
@Controller('catalog')
@UseFilters(CatalogErrorFilter)
export class CatalogController {
  constructor(
    private readonly searchCatalogUseCase: SearchCatalogUseCase,
    private readonly getOrSyncShowUseCase: GetOrSyncShowUseCase,
    private readonly getMovieDetailsUseCase: GetMovieDetailsUseCase,
    private readonly cacheRepository: PrismaCatalogCacheRepository,
  ) {}

  // InitialPrompt.md §9/§10: dedicated 30 req/60s/IP budget, distinct from
  // /auth/*'s throttlers — see catalog.module.ts's 'catalog-search' throttler.
  // `ThrottlerGuard` runs EVERY named throttler registered app-wide against
  // every guarded route unless skipped (it does not restrict itself to just
  // the throttler(s) named in `@Throttle`) — without `@SkipThrottle`, this
  // route would ALSO be governed by the 'default' (auth) throttler's global
  // 20/60s limit under its own route-scoped key, tripping 429 at request 21
  // instead of the intended 31st.
  @Get('search')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-search': { limit: 30, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-detail': true })
  async search(@Query() query: SearchCatalogQueryDto): Promise<SearchCatalogResult> {
    const page = await this.searchCatalogUseCase.execute(query);
    return searchCatalogResultSchema.parse(page);
  }

  // security audit High: the cache-MISS path (first sync / stale refresh)
  // calls TMDB directly, so this route needs its own non-zero, finite
  // budget — see throttler.config.ts's 'catalog-detail' entry.
  @Get('shows/:tmdbId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true })
  async getShow(@Param() params: CatalogTmdbIdParamDto): Promise<ShowAggregate> {
    this.throwOnFailure(await this.getOrSyncShowUseCase.execute(params.tmdbId));
    const aggregate = await this.cacheRepository.findShowAggregateByTmdbId(params.tmdbId);
    if (aggregate === null) {
      throw new MediaNotFoundError();
    }
    return showAggregateSchema.parse(aggregate);
  }

  @Get('movies/:tmdbId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true })
  async getMovie(@Param() params: CatalogTmdbIdParamDto): Promise<MovieAggregate> {
    this.throwOnFailure(await this.getMovieDetailsUseCase.execute(params.tmdbId));
    const movie = await this.cacheRepository.findMovieFicheByTmdbId(params.tmdbId);
    if (movie === null) {
      throw new MediaNotFoundError();
    }
    return movieAggregateSchema.parse({ movie });
  }

  private throwOnFailure(result: SyncResult): void {
    if (result.status === 'not_found') {
      throw new MediaNotFoundError();
    }
    if (result.status === 'provider_error') {
      throw new TmdbUnavailableError(result.retryable);
    }
  }
}
