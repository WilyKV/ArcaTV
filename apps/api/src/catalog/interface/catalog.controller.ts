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

import { GetMovieAggregateUseCase } from '../application/use-cases/get-movie-aggregate.use-case.js';
import { GetShowAggregateUseCase } from '../application/use-cases/get-show-aggregate.use-case.js';
import { SearchCatalogUseCase } from '../application/use-cases/search-catalog.use-case.js';
import { MediaNotFoundError, TmdbUnavailableError } from '../domain/errors.js';
import { CatalogErrorFilter } from './catalog-error.filter.js';
import { CatalogTmdbIdParamDto } from './dto/catalog-tmdb-id-param.dto.js';
import { SearchCatalogQueryDto } from './dto/search-catalog-query.dto.js';

/**
 * Thin HTTP boundary over the catalog use-cases (InitialPrompt.md §4/§9):
 * validation is entirely delegated to Zod DTOs (see `dto/`) run by the
 * global `ZodValidationPipe` — before any TMDB call — and error translation
 * is delegated to `CatalogErrorFilter` (`@UseFilters`, mirroring
 * `AccountController`/`AccountErrorFilter`).
 *
 * review M1/M3: this controller depends ONLY on use-cases, never on
 * `PrismaCatalogCacheRepository` (an infrastructure class) directly —
 * `GetShowAggregateUseCase` / `GetMovieAggregateUseCase` each own the
 * sync-then-read choreography that used to live here (see those use-cases'
 * doc comments), the same layering `AccountController` already follows for
 * every one of its routes.
 */
type ProviderFailure = { status: 'not_found' } | { status: 'provider_error'; retryable: boolean };

@ApiTags('catalog')
@Controller('catalog')
@UseFilters(CatalogErrorFilter)
export class CatalogController {
  constructor(
    private readonly searchCatalogUseCase: SearchCatalogUseCase,
    private readonly getShowAggregateUseCase: GetShowAggregateUseCase,
    private readonly getMovieAggregateUseCase: GetMovieAggregateUseCase,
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
    const result = await this.getShowAggregateUseCase.execute(params.tmdbId);
    if (result.status !== 'found') {
      this.throwOnFailure(result);
    }
    return showAggregateSchema.parse(result.aggregate);
  }

  @Get('movies/:tmdbId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true })
  async getMovie(@Param() params: CatalogTmdbIdParamDto): Promise<MovieAggregate> {
    const result = await this.getMovieAggregateUseCase.execute(params.tmdbId);
    if (result.status !== 'found') {
      this.throwOnFailure(result);
    }
    return movieAggregateSchema.parse({ movie: result.movie });
  }

  /**
   * Shared by both detail routes: `GetShowAggregateResult` /
   * `GetMovieAggregateResult` differ only in their `'found'` payload
   * (`aggregate` vs. `movie`), so their `'not_found'` / `'provider_error'`
   * variants are structurally identical to `ProviderFailure` — declared
   * `never`-returning so TypeScript narrows the caller's `result` to
   * `{ status: 'found'; ... }` immediately after the call, with no cast.
   */
  private throwOnFailure(result: ProviderFailure): never {
    if (result.status === 'not_found') {
      throw new MediaNotFoundError();
    }
    throw new TmdbUnavailableError(result.retryable);
  }
}
