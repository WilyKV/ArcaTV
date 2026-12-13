import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseFilters, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  catalogDiscoverResponseSchema,
  catalogSummaryResponseSchema,
  movieAggregateSchema,
  searchCatalogResultSchema,
  showAggregateSchema,
  watchProvidersResponseSchema,
  type CatalogDiscoverResponse,
  type CatalogSummaryResponse,
  type MovieAggregate,
  type SearchCatalogResult,
  type ShowAggregate,
  type WatchProvidersResponse,
} from '@arcatv/shared';

import { GetCatalogSummariesUseCase } from '../application/use-cases/get-catalog-summaries.use-case.js';
import { GetLocalizedOverviewUseCase } from '../application/use-cases/get-localized-overview.use-case.js';
import { GetMovieAggregateUseCase } from '../application/use-cases/get-movie-aggregate.use-case.js';
import { GetRecommendationsUseCase } from '../application/use-cases/get-recommendations.use-case.js';
import { GetShowAggregateUseCase } from '../application/use-cases/get-show-aggregate.use-case.js';
import { GetTrendingUseCase } from '../application/use-cases/get-trending.use-case.js';
import { GetWatchProvidersUseCase } from '../application/use-cases/get-watch-providers.use-case.js';
import { SearchCatalogUseCase } from '../application/use-cases/search-catalog.use-case.js';
import { MediaNotFoundError, TmdbUnavailableError } from '../domain/errors.js';
import { PublicWhenUnrestricted, RequireAuth } from '../../common/auth/public.decorator.js';
import { CatalogErrorFilter } from './catalog-error.filter.js';
import { CatalogDetailQueryDto } from './dto/catalog-detail-query.dto.js';
import { CatalogDiscoverResponseDto } from './dto/catalog-discover-response.dto.js';
import { CatalogProblemDetailsDto } from './dto/catalog-problem-details.dto.js';
import { CatalogSummaryRequestDto } from './dto/catalog-summary-request.dto.js';
import { CatalogSummaryResponseDto } from './dto/catalog-summary-response.dto.js';
import { CatalogTmdbIdParamDto } from './dto/catalog-tmdb-id-param.dto.js';
import { MovieAggregateDto } from './dto/movie-aggregate.dto.js';
import { SearchCatalogQueryDto } from './dto/search-catalog-query.dto.js';
import { SearchCatalogResultDto } from './dto/search-catalog-result.dto.js';
import { ShowAggregateDto } from './dto/show-aggregate.dto.js';
import { WatchProvidersQueryDto } from './dto/watch-providers-query.dto.js';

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
 *
 * review m6 (OpenAPI, InitialPrompt.md §9): every route below documents its
 * `@ApiOkResponse` and error `@ApiResponse`s so the response contract shows
 * up in `GET /api/docs` (front-end M2 consumption) — additive only, no
 * runtime behavior change. `CatalogErrorFilter` (catalog-error.filter.ts)
 * also maps `AmbiguousMatchError` to 409, but that error is only ever thrown
 * by `ResolveMediaByTitleUseCase` — an internal use-case no route here calls
 * — so no 409 `@ApiResponse` is declared on any of these three routes; that
 * would document an outcome the route can't actually produce.
 */
type ProviderFailure = { status: 'not_found' } | { status: 'provider_error'; retryable: boolean };

@ApiTags('catalog')
@Controller('catalog')
@UseFilters(CatalogErrorFilter)
@PublicWhenUnrestricted()
export class CatalogController {
  constructor(
    private readonly searchCatalogUseCase: SearchCatalogUseCase,
    private readonly getShowAggregateUseCase: GetShowAggregateUseCase,
    private readonly getMovieAggregateUseCase: GetMovieAggregateUseCase,
    private readonly getWatchProvidersUseCase: GetWatchProvidersUseCase,
    private readonly getCatalogSummariesUseCase: GetCatalogSummariesUseCase,
    private readonly getTrendingUseCase: GetTrendingUseCase,
    private readonly getRecommendationsUseCase: GetRecommendationsUseCase,
    private readonly getLocalizedOverviewUseCase: GetLocalizedOverviewUseCase,
  ) {}

  /**
   * Whether a requested UI language needs the localized-synopsis overlay. The
   * base catalog stores TMDB's default (en) overview, so an English request is
   * already served by the base — only non-English languages trigger an overlay.
   */
  private needsOverviewOverlay(language: string | undefined): language is string {
    return language !== undefined && !language.toLowerCase().startsWith('en');
  }

  // Explore page discovery rows. Both call TMDB directly (no cache row — the
  // trending feed and "more like this" change too often to be worth caching),
  // so they share the same finite 'catalog-detail' per-IP budget as getShow/
  // getMovie, and no new throttler bucket is introduced.
  @Get('trending')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: CatalogDiscoverResponseDto, description: 'Cross-media trending titles for this week.' })
  @ApiResponse({ status: 503, type: CatalogProblemDetailsDto, description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).' })
  async getTrending(): Promise<CatalogDiscoverResponse> {
    return catalogDiscoverResponseSchema.parse(await this.getTrendingUseCase.execute());
  }

  @Get('shows/:tmdbId/recommendations')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: CatalogDiscoverResponseDto, description: 'Shows recommended from the given show.' })
  @ApiResponse({ status: 400, type: CatalogProblemDetailsDto, description: 'Non-integer/non-positive :tmdbId.' })
  @ApiResponse({ status: 503, type: CatalogProblemDetailsDto, description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).' })
  async getShowRecommendations(@Param() params: CatalogTmdbIdParamDto): Promise<CatalogDiscoverResponse> {
    return catalogDiscoverResponseSchema.parse(
      await this.getRecommendationsUseCase.execute({ mediaType: 'SHOW', tmdbId: params.tmdbId }),
    );
  }

  @Get('movies/:tmdbId/recommendations')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: CatalogDiscoverResponseDto, description: 'Movies recommended from the given movie.' })
  @ApiResponse({ status: 400, type: CatalogProblemDetailsDto, description: 'Non-integer/non-positive :tmdbId.' })
  @ApiResponse({ status: 503, type: CatalogProblemDetailsDto, description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).' })
  async getMovieRecommendations(@Param() params: CatalogTmdbIdParamDto): Promise<CatalogDiscoverResponse> {
    return catalogDiscoverResponseSchema.parse(
      await this.getRecommendationsUseCase.execute({ mediaType: 'MOVIE', tmdbId: params.tmdbId }),
    );
  }

  // Local-first read-model batching (audit infra-cost #1): the local-first
  // client computes its library/stats/upcoming from catalog aggregates for
  // EVERY tracked item; issuing one `GET /catalog/*/:tmdbId` per item blows the
  // 'catalog-detail' budget after a large import. This route returns them all
  // in one request. It reads the cache ONLY (no TMDB sync, see
  // GetCatalogSummariesUseCase) so it is cheap; it shares the 'catalog-detail'
  // per-IP budget rather than adding a 9th throttler bucket (which would force
  // an extra @SkipThrottle entry on every route in every controller). POST (not
  // GET) so the potentially large id lists travel in the body, not the URL.
  @Post('summary')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: CatalogSummaryResponseDto, description: 'Lean show/movie summaries for the requested cached ids.' })
  @ApiResponse({
    status: 400,
    type: CatalogProblemDetailsDto,
    description: 'Malformed body (non-integer/non-positive id, or too many ids).',
  })
  async getSummary(@Body() body: CatalogSummaryRequestDto): Promise<CatalogSummaryResponse> {
    const result = await this.getCatalogSummariesUseCase.execute(body);
    return catalogSummaryResponseSchema.parse(result);
  }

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
  @SkipThrottle({
    default: true,
    'catalog-detail': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: SearchCatalogResultDto, description: 'Normalized, paginated search results.' })
  @ApiResponse({
    status: 400,
    type: CatalogProblemDetailsDto,
    description: 'Invalid query/type/page (validated before any TMDB call).',
  })
  @ApiResponse({
    status: 503,
    type: CatalogProblemDetailsDto,
    description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).',
  })
  async search(@Query() query: SearchCatalogQueryDto): Promise<SearchCatalogResult> {
    const page = await this.searchCatalogUseCase.execute(query);
    return searchCatalogResultSchema.parse(page);
  }

  // Use a request body so private viewing titles stay out of request URLs.
  @Post('history-search')
  @RequireAuth()
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-search': { limit: 30, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-detail': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: SearchCatalogResultDto })
  async searchHistory(@Body() query: SearchCatalogQueryDto): Promise<SearchCatalogResult> {
    return this.search(query);
  }

  // security audit High: the cache-MISS path (first sync / stale refresh)
  // calls TMDB directly, so this route needs its own non-zero, finite
  // budget — see throttler.config.ts's 'catalog-detail' entry.
  @Get('shows/:tmdbId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: ShowAggregateDto, description: 'The show, its seasons and their episodes.' })
  @ApiResponse({
    status: 400,
    type: CatalogProblemDetailsDto,
    description: 'Non-integer or non-positive :tmdbId (validated before any TMDB call).',
  })
  @ApiResponse({
    status: 404,
    type: CatalogProblemDetailsDto,
    description: 'No such show on TMDB (code MEDIA_NOT_FOUND).',
  })
  @ApiResponse({
    status: 503,
    type: CatalogProblemDetailsDto,
    description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).',
  })
  async getShow(@Param() params: CatalogTmdbIdParamDto, @Query() query: CatalogDetailQueryDto): Promise<ShowAggregate> {
    const result = await this.getShowAggregateUseCase.execute(params.tmdbId);
    if (result.status !== 'found') {
      this.throwOnFailure(result);
    }
    let aggregate = result.aggregate;
    // Localized-synopsis overlay: swap the base (en) overview for the user's
    // language when requested (non-en). Soft — falls back to the base text.
    if (this.needsOverviewOverlay(query.language)) {
      const localized = await this.getLocalizedOverviewUseCase.execute({
        mediaType: 'SHOW',
        tmdbId: params.tmdbId,
        language: query.language,
      });
      if (localized !== null) {
        aggregate = { ...aggregate, show: { ...aggregate.show, overview: localized } };
      }
    }
    // review m5 (double Zod parsing — assumed defense-in-depth, not
    // accidental duplication): `PrismaCatalogCacheRepository` already
    // validates each show/season/episode row against its own Fiche schema
    // while assembling the aggregate (prisma-catalog-cache.repository.ts) —
    // a guard against a migration/column drift ever producing malformed
    // stored data. This second `.parse()` validates the full HTTP response
    // ENVELOPE, right at the serialization boundary, independent of how that
    // aggregate got built — it stays correct even if a future change swaps
    // in a different aggregate source that skips the repository's own
    // validation. Both checks are cheap (no I/O) and each guards a different
    // boundary; collapsing them risks silently dropping one on some future
    // refactor of the other.
    return showAggregateSchema.parse(aggregate);
  }

  @Get('movies/:tmdbId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: MovieAggregateDto, description: 'The movie fiche.' })
  @ApiResponse({
    status: 400,
    type: CatalogProblemDetailsDto,
    description: 'Non-integer or non-positive :tmdbId (validated before any TMDB call).',
  })
  @ApiResponse({
    status: 404,
    type: CatalogProblemDetailsDto,
    description: 'No such movie on TMDB (code MEDIA_NOT_FOUND).',
  })
  @ApiResponse({
    status: 503,
    type: CatalogProblemDetailsDto,
    description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).',
  })
  async getMovie(@Param() params: CatalogTmdbIdParamDto, @Query() query: CatalogDetailQueryDto): Promise<MovieAggregate> {
    const result = await this.getMovieAggregateUseCase.execute(params.tmdbId);
    if (result.status !== 'found') {
      this.throwOnFailure(result);
    }
    let movie = result.movie;
    if (this.needsOverviewOverlay(query.language)) {
      const localized = await this.getLocalizedOverviewUseCase.execute({
        mediaType: 'MOVIE',
        tmdbId: params.tmdbId,
        language: query.language,
      });
      if (localized !== null) {
        movie = { ...movie, overview: localized };
      }
    }
    // review m5: see getShow's identical comment above — assumed
    // defense-in-depth (repository-level Fiche validation vs. this
    // response-envelope validation), not accidental duplication.
    return movieAggregateSchema.parse({ movie });
  }

  // E5 tranche 1 ("Où regarder"): no DB caching/sync step — availability
  // changes far too often, and far too cheaply from TMDB's side, for a cache
  // row to be worth it (see GetWatchProvidersUseCase's doc comment) — so this
  // route is also a cache-MISS-can-call-TMDB-directly route, reusing the same
  // 'catalog-detail' budget as the two routes above.
  @Get('shows/:tmdbId/watch-providers')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ description: 'The show’s flatrate/rent/buy watch providers for the requested region.' })
  @ApiResponse({
    status: 400,
    type: CatalogProblemDetailsDto,
    description: 'Non-integer/non-positive :tmdbId or malformed region (validated before any TMDB call).',
  })
  @ApiResponse({
    status: 404,
    type: CatalogProblemDetailsDto,
    description: 'No such show on TMDB (code MEDIA_NOT_FOUND).',
  })
  @ApiResponse({
    status: 503,
    type: CatalogProblemDetailsDto,
    description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).',
  })
  async getShowWatchProviders(
    @Param() params: CatalogTmdbIdParamDto,
    @Query() query: WatchProvidersQueryDto,
  ): Promise<WatchProvidersResponse> {
    const result = await this.getWatchProvidersUseCase.execute({
      mediaType: 'SHOW',
      tmdbId: params.tmdbId,
      region: query.region,
    });
    if (result.status !== 'ok') {
      this.throwOnFailure(result);
    }
    return watchProvidersResponseSchema.parse(result.data);
  }

  @Get('movies/:tmdbId/watch-providers')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ description: 'The movie’s flatrate/rent/buy watch providers for the requested region.' })
  @ApiResponse({
    status: 400,
    type: CatalogProblemDetailsDto,
    description: 'Non-integer/non-positive :tmdbId or malformed region (validated before any TMDB call).',
  })
  @ApiResponse({
    status: 404,
    type: CatalogProblemDetailsDto,
    description: 'No such movie on TMDB (code MEDIA_NOT_FOUND).',
  })
  @ApiResponse({
    status: 503,
    type: CatalogProblemDetailsDto,
    description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).',
  })
  async getMovieWatchProviders(
    @Param() params: CatalogTmdbIdParamDto,
    @Query() query: WatchProvidersQueryDto,
  ): Promise<WatchProvidersResponse> {
    const result = await this.getWatchProvidersUseCase.execute({
      mediaType: 'MOVIE',
      tmdbId: params.tmdbId,
      region: query.region,
    });
    if (result.status !== 'ok') {
      this.throwOnFailure(result);
    }
    return watchProvidersResponseSchema.parse(result.data);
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
