import {
  episodeFicheSchema,
  externalImdbIdSchema,
  externalTvdbIdSchema,
  mediaSearchResultSchema,
  movieCollectionSchema,
  movieCollectionSummarySchema,
  movieFicheSchema,
  searchQuerySchema,
  seasonFicheSchema,
  showFicheSchema,
  tmdbIdSchema,
  watchProvidersResponseSchema,
  type EpisodeFiche,
  type MediaSearchResult,
  type MovieFiche,
  type MovieCollection,
  type MovieCollectionSummary,
  type SeasonFiche,
  type ShowFiche,
  type WatchProvidersResponse,
} from '@arcatv/shared';

import type { CatalogMediaType } from '../application/ports/catalog-media-type.js';
import { MediaNotFoundError, TmdbUnavailableError } from '../domain/errors.js';

/**
 * Native-`fetch`-based TMDB v3 client (InitialPrompt.md §6 "client TMDB").
 * Anti-SSRF guard: every URL is built from the configured `apiBaseUrl` —
 * never from caller input — via `buildUrl`. Input is validated against the
 * shared zod schemas *before* any network call. 429/5xx are retried with
 * backoff (honoring `Retry-After` on 429); 404 is never retried and maps to
 * `MediaNotFoundError`; a request that exceeds `requestTimeoutMs` is aborted
 * and treated as a retryable failure. A small in-house worker-pool limits
 * how many season-detail requests are ever in flight at once.
 */

export interface TmdbFetchResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

export type TmdbFetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<TmdbFetchResponse>;

export interface TmdbHttpClientConfig {
  apiBaseUrl: string;
  apiKey: string;
  fetchFn?: TmdbFetchFn;
  sleepFn?: (ms: number) => Promise<void>;
  maxRetries?: number;
  requestTimeoutMs?: number;
  concurrencyLimit?: number;
  /**
   * Upper bound on TMDB requests in flight AT ONCE across this client
   * instance, counting every outbound HTTP attempt (search, movie/show
   * details, season details, find-by-external-id, and every retry of any of
   * those) — not just the season-detail fan-out `concurrencyLimit` already
   * bounds. TmdbHttpClient is wired as a NestJS singleton (see
   * CatalogModule), so this is effectively a process-wide cap: it protects
   * TMDB (and this process' own socket/memory budget) from an unbounded
   * burst, e.g. a future bulk M1 import resolving many external ids in
   * parallel.
   */
  maxInFlightRequests?: number;
}

/**
 * `MediaSearchHit` is `@arcatv/shared`'s `MediaSearchResult` under the name
 * this file has always used it by — kept as a local alias so the many
 * internal signatures below don't have to be renamed, while the type itself
 * has a single upstream declaration (`@arcatv/shared`'s
 * `mediaSearchResultSchema`/`MediaSearchResult`) instead of a second,
 * structurally-identical one declared here.
 */
export type MediaSearchHit = MediaSearchResult;

export interface ShowDetails {
  show: ShowFiche;
  seasons: Array<{ season: SeasonFiche; episodes: EpisodeFiche[] }>;
}

/**
 * Paginated search envelope returned when `searchByTitle` is called with a
 * `page` (rather than a `year`) — see `SearchCatalogUseCase`'s provider port
 * (search-catalog.use-case.ts), which this shape structurally matches.
 */
export interface TmdbSearchPage {
  page: number;
  totalPages: number;
  totalResults: number;
  results: MediaSearchHit[];
}

interface TmdbSearchResult {
  id: number;
  title?: string | null;
  original_title?: string | null;
  name?: string | null;
  original_name?: string | null;
  poster_path?: string | null;
  release_date?: string | null;
  first_air_date?: string | null;
  // Present on /trending/all responses (mixed media types); 'tv' | 'movie' |
  // 'person'. Absent on the type-scoped /search/* and /recommendations
  // endpoints, where the media type is fixed by the path.
  media_type?: string | null;
}

interface TmdbCollectionResponse {
  id: number;
  name: string;
  poster_path?: string | null;
  parts?: (TmdbSearchResult & { adult?: boolean })[];
}

interface TmdbSearchResponse {
  page?: number;
  results?: TmdbSearchResult[];
  total_pages?: number;
  total_results?: number;
}

interface TmdbExternalIds {
  tvdb_id?: number | null;
  imdb_id?: string | null;
}

interface TmdbSeasonSummary {
  season_number: number;
}

interface TmdbShowResponse {
  id: number;
  name: string;
  original_name?: string | null;
  overview?: string | null;
  poster_path?: string | null;
  first_air_date?: string | null;
  external_ids?: TmdbExternalIds;
  seasons?: TmdbSeasonSummary[];
}

interface TmdbEpisodeResponse {
  id?: number | null;
  episode_number: number;
  name?: string | null;
  overview?: string | null;
  air_date?: string | null;
  runtime?: number | null;
}

interface TmdbSeasonResponse {
  id?: number | null;
  season_number: number;
  name?: string | null;
  overview?: string | null;
  poster_path?: string | null;
  air_date?: string | null;
  episodes?: TmdbEpisodeResponse[];
}

interface TmdbMovieResponse {
  id: number;
  imdb_id?: string | null;
  title: string;
  original_title?: string | null;
  overview?: string | null;
  poster_path?: string | null;
  release_date?: string | null;
  runtime?: number | null;
}

interface TmdbFindResponse {
  tv_results?: Array<{ id: number }>;
  movie_results?: Array<{ id: number }>;
}

interface TmdbWatchProviderEntry {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
  display_priority: number;
}

interface TmdbWatchProvidersRegion {
  link?: string | null;
  flatrate?: TmdbWatchProviderEntry[];
  rent?: TmdbWatchProviderEntry[];
  buy?: TmdbWatchProviderEntry[];
}

interface TmdbWatchProvidersResponse {
  id?: number;
  results?: Record<string, TmdbWatchProvidersRegion>;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_REQUEST_TIMEOUT_MS = 8000;
const DEFAULT_CONCURRENCY_LIMIT = 4;
const DEFAULT_MAX_IN_FLIGHT_REQUESTS = 10;
const BASE_BACKOFF_DELAY_MS = 500;

/**
 * Small in-house counting semaphore: bounds how many callers may hold the
 * semaphore at once, queueing any caller beyond `limit` (FIFO) until a slot
 * is released. No external library — this is the whole implementation.
 */
class Semaphore {
  private available: number;
  private readonly waiters: Array<() => void> = [];

  constructor(limit: number) {
    this.available = limit;
  }

  async acquire(): Promise<void> {
    if (this.available > 0) {
      this.available -= 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  release(): void {
    const nextWaiter = this.waiters.shift();
    if (nextWaiter !== undefined) {
      nextWaiter();
      return;
    }
    this.available += 1;
  }
}

function isAbortError(error: unknown): boolean {
  // DOMException (thrown by AbortSignal-aware fetch implementations on abort)
  // does not extend Error in Node, so this cannot check `instanceof Error`.
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function extractYear(dateStr: string | null | undefined): number | null {
  if (dateStr === null || dateStr === undefined || dateStr.length < 4) {
    return null;
  }
  const year = Number.parseInt(dateStr.slice(0, 4), 10);
  return Number.isNaN(year) ? null : year;
}

/**
 * TMDB sends `''` (not `null`) for genuinely missing optional string fields
 * (e.g. `poster_path`, `original_title`/`original_name`) — the shared
 * schemas require a non-empty string when not `null`, so an empty string
 * must be coerced to `null` before validation, not treated as a value.
 */
function emptyToNull(value: string | null | undefined): string | null {
  return value !== null && value !== undefined && value.length > 0 ? value : null;
}

/** Maps a `/trending/all` item's `media_type` to our media type, or null for 'person'. */
function tmdbTrendingMediaType(mediaType: string | null | undefined): CatalogMediaType | null {
  if (mediaType === 'tv') return 'SHOW';
  if (mediaType === 'movie') return 'MOVIE';
  return null;
}

/** Runs `fn` over `items`, never letting more than `limit` invocations run concurrently. */
async function mapWithConcurrencyLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= items.length) {
        return;
      }
      const item = items[currentIndex];
      if (item !== undefined) {
        results[currentIndex] = await fn(item);
      }
    }
  }

  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

export class TmdbHttpClient {
  private readonly apiBaseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: TmdbFetchFn;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly maxRetries: number;
  private readonly requestTimeoutMs: number;
  private readonly concurrencyLimit: number;
  private readonly outboundSemaphore: Semaphore;

  constructor(config: TmdbHttpClientConfig) {
    this.apiBaseUrl = config.apiBaseUrl.replace(/\/+$/u, '');
    this.apiKey = config.apiKey;
    this.fetchFn = config.fetchFn ?? fetch;
    this.sleepFn = config.sleepFn ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.requestTimeoutMs = config.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.concurrencyLimit = config.concurrencyLimit ?? DEFAULT_CONCURRENCY_LIMIT;
    this.outboundSemaphore = new Semaphore(config.maxInFlightRequests ?? DEFAULT_MAX_IN_FLIGHT_REQUESTS);
  }

  /**
   * Two call shapes, both validated + mapped through the same TMDB request:
   *  - `{ title, year, mediaType }` (used by ResolveMediaByTitleUseCase via
   *    `ResolveByTitleTmdbSearchPort`): resolves with a flat hit array — it
   *    only needs *candidates* for the matching policy, no pagination.
   *  - `{ title, mediaType, page }` (used by SearchCatalogUseCase via
   *    `SearchCatalogTmdbProviderPort`): threads `page` through to TMDB and
   *    surfaces its own `page`/`total_pages`/`total_results` fields instead
   *    of discarding them.
   * Never throws MediaNotFoundError in either shape — an empty result set is
   * a normal, successful search outcome (TMDB's own /search/* endpoints
   * never 404), only *throws* TmdbUnavailableError on provider failure.
   */
  async searchByTitle(query: {
    title: string;
    year: number | null;
    mediaType: CatalogMediaType;
  }): Promise<MediaSearchHit[]>;
  async searchByTitle(query: {
    title: string; mediaType: CatalogMediaType; page: number; year?: number; language?: string;
  }): Promise<TmdbSearchPage>;
  async searchByTitle(
    query: { title: string; mediaType: CatalogMediaType; year?: number | null; language?: string; page?: number },
  ): Promise<MediaSearchHit[] | TmdbSearchPage> {
    searchQuerySchema.parse(query.title);

    const path = query.mediaType === 'SHOW' ? '/search/tv' : '/search/movie';
    const body = (await this.requestJson(this.buildUrl(path, this.buildSearchParams(query)))) as TmdbSearchResponse;
    const results = (body.results ?? [])
      .map((hit) => this.mapSearchHit(hit, query.mediaType))
      .filter((hit): hit is MediaSearchHit => hit !== null);

    if (query.page !== undefined) {
      return {
        page: body.page ?? query.page,
        totalPages: body.total_pages ?? 0,
        totalResults: body.total_results ?? 0,
        results,
      };
    }
    return results;
  }

  async searchCollections(query: string, language = 'en'): Promise<MovieCollectionSummary[]> {
    const body = (await this.requestJson(
      this.buildUrl('/search/collection', { query: searchQuerySchema.parse(query), language, include_adult: 'false' }),
    )) as { results?: TmdbCollectionResponse[] };
    if (!Array.isArray(body?.results)) throw new TmdbUnavailableError(false);

    return body.results.flatMap((collection) => {
      const result = movieCollectionSummarySchema.safeParse({
        tmdbId: collection?.id,
        name: collection?.name,
        posterPath: collection?.poster_path || null,
      });
      return result.success ? [result.data] : [];
    });
  }

  async getCollection(tmdbId: number, language = 'en'): Promise<MovieCollection> {
    const body = (await this.requestJson(
      this.buildUrl(`/collection/${tmdbIdSchema.parse(tmdbId)}`, { language }),
    )) as TmdbCollectionResponse;
    if (!Array.isArray(body?.parts)) throw new TmdbUnavailableError(false);

    const today = new Date().toISOString().slice(0, 10);
    const released = body.parts
      .filter((part) => part != null && (part.media_type == null || part.media_type === 'movie') && part.adult !== true
        && typeof part.release_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(part.release_date)
        && part.release_date <= today)
      .sort((a, b) => (a.release_date ?? '').localeCompare(b.release_date ?? '') || a.id - b.id);

    const movies = new Map<number, MediaSearchHit>();
    for (const part of released) {
      const movie = this.mapSearchHit(part, 'MOVIE');
      if (movie !== null && !movies.has(movie.tmdbId)) movies.set(movie.tmdbId, movie);
    }

    const result = movieCollectionSchema.safeParse({
      tmdbId: body.id,
      name: body.name,
      posterPath: body.poster_path || null,
      movies: [...movies.values()],
    });
    if (!result.success || result.data.tmdbId !== tmdbId) throw new TmdbUnavailableError(false);
    return result.data;
  }

  private buildSearchParams(
    query: { title: string; mediaType: CatalogMediaType; year?: number | null; language?: string; page?: number },
  ): Record<string, string> {
    const params: Record<string, string> = { query: query.title };
    if (query.page !== undefined) {
      params['page'] = String(query.page);
    }
    if (query.language !== undefined) {
      params['language'] = query.language === 'fr' ? 'fr-FR' : query.language;
    }
    if (query.year != null) {
      const yearParamName = query.mediaType === 'SHOW' ? 'first_air_date_year' : 'primary_release_year';
      params[yearParamName] = String(query.year);
    }
    return params;
  }

  /**
   * TMDB's cross-media "trending this week" feed, backing the Explore page's
   * "du moment" row. `/trending/all/week` returns mixed movie/tv/person hits;
   * each is mapped by its own `media_type` and `person` entries are dropped.
   * Like `searchByTitle`, an empty feed is a normal success; only a provider
   * failure throws TmdbUnavailableError.
   */
  async getTrending(): Promise<MediaSearchHit[]> {
    const body = (await this.requestJson(this.buildUrl('/trending/all/week'))) as TmdbSearchResponse;
    return (body.results ?? [])
      .map((hit) => {
        const mediaType = tmdbTrendingMediaType(hit.media_type);
        return mediaType === null ? null : this.mapSearchHit(hit, mediaType);
      })
      .filter((hit): hit is MediaSearchHit => hit !== null);
  }

  /**
   * TMDB "more like this" for a seed show/movie, backing the Explore page's
   * preference-based recommendations. The media type is fixed by the path, so
   * every hit is mapped as that type.
   */
  async getRecommendations(query: { mediaType: CatalogMediaType; tmdbId: number }): Promise<MediaSearchHit[]> {
    tmdbIdSchema.parse(query.tmdbId);
    const path =
      query.mediaType === 'SHOW'
        ? `/tv/${query.tmdbId}/recommendations`
        : `/movie/${query.tmdbId}/recommendations`;
    const body = (await this.requestJson(this.buildUrl(path))) as TmdbSearchResponse;
    return (body.results ?? [])
      .map((hit) => this.mapSearchHit(hit, query.mediaType))
      .filter((hit): hit is MediaSearchHit => hit !== null);
  }

  async getMovieDetails(tmdbId: number): Promise<MovieFiche> {
    tmdbIdSchema.parse(tmdbId);
    const body = (await this.requestJson(this.buildUrl(`/movie/${tmdbId}`))) as TmdbMovieResponse;
    return this.mapMovie(body);
  }

  /**
   * Fetches ONLY the localized `overview` of a show/movie (the fiche synopsis in
   * the user's language). Uses the detail endpoint with `language=`; for shows
   * it deliberately does NOT fetch seasons (unlike getShowDetails) — the base
   * catalog tree already has them, this is a light overlay. Returns null when
   * TMDB has no translation for that language.
   */
  async getMediaOverview(mediaType: CatalogMediaType, tmdbId: number, language: string): Promise<string | null> {
    tmdbIdSchema.parse(tmdbId);
    const path = mediaType === 'SHOW' ? `/tv/${tmdbId}` : `/movie/${tmdbId}`;
    const body = (await this.requestJson(this.buildUrl(path, { language }))) as { overview?: string | null };
    return emptyToNull(body.overview);
  }

  async getShowDetails(tmdbId: number): Promise<ShowDetails> {
    tmdbIdSchema.parse(tmdbId);
    const url = this.buildUrl(`/tv/${tmdbId}`, { append_to_response: 'external_ids' });
    const body = (await this.requestJson(url)) as TmdbShowResponse;

    const seasons = await mapWithConcurrencyLimit(body.seasons ?? [], this.concurrencyLimit, (summary) =>
      this.fetchSeason(tmdbId, summary.season_number),
    );

    return { show: this.mapShow(body), seasons };
  }

  /**
   * "Où regarder" (E5 tranche 1): resolves the flatrate/rent/buy watch
   * providers for a show/movie. `region` is never sent to TMDB as a query
   * param — TMDB returns every region in one response; filtering happens
   * client-side in `mapWatchProviders` (anti-SSRF guard unchanged: the URL is
   * still built purely from `apiBaseUrl` + a path derived only from
   * `mediaType`/`tmdbId`).
   */
  async getWatchProviders(query: {
    mediaType: CatalogMediaType;
    tmdbId: number;
    region: string;
  }): Promise<WatchProvidersResponse> {
    tmdbIdSchema.parse(query.tmdbId);
    const path =
      query.mediaType === 'SHOW'
        ? `/tv/${query.tmdbId}/watch/providers`
        : `/movie/${query.tmdbId}/watch/providers`;
    const body = (await this.requestJson(this.buildUrl(path))) as TmdbWatchProvidersResponse;
    return this.mapWatchProviders(body, query.region);
  }

  /**
   * Resolves a TVDB/IMDB external id to the matching TMDB entity via TMDB's
   * `/find/{external_id}` endpoint. Used by ResolveMediaByExternalIdUseCase's
   * provider port.
   */
  async findByExternalId(query: {
    tvdbId?: number;
    imdbId?: string;
  }): Promise<{ mediaType: CatalogMediaType; data: unknown }> {
    if (query.tvdbId !== undefined) {
      externalTvdbIdSchema.parse(query.tvdbId);
    }
    if (query.imdbId !== undefined) {
      externalImdbIdSchema.parse(query.imdbId);
    }
    const { externalId, externalSource } = this.resolveExternalIdParams(query);
    const url = this.buildUrl(`/find/${encodeURIComponent(externalId)}`, {
      external_source: externalSource,
    });
    const body = (await this.requestJson(url)) as TmdbFindResponse;

    const tvHit = body.tv_results?.[0];
    if (tvHit !== undefined) {
      return { mediaType: 'SHOW', data: await this.getShowDetails(tvHit.id) };
    }
    const movieHit = body.movie_results?.[0];
    if (movieHit !== undefined) {
      return { mediaType: 'MOVIE', data: await this.getMovieDetails(movieHit.id) };
    }
    throw new MediaNotFoundError();
  }

  private resolveExternalIdParams(query: {
    tvdbId?: number;
    imdbId?: string;
  }): { externalId: string; externalSource: 'imdb_id' | 'tvdb_id' } {
    if (query.imdbId !== undefined) {
      return { externalId: query.imdbId, externalSource: 'imdb_id' };
    }
    if (query.tvdbId !== undefined) {
      return { externalId: String(query.tvdbId), externalSource: 'tvdb_id' };
    }
    throw new MediaNotFoundError();
  }

  private async fetchSeason(
    showId: number,
    seasonNumber: number,
  ): Promise<{ season: SeasonFiche; episodes: EpisodeFiche[] }> {
    const url = this.buildUrl(`/tv/${showId}/season/${seasonNumber}`);
    const body = (await this.requestJson(url)) as TmdbSeasonResponse;
    return {
      season: this.mapSeason(body),
      episodes: (body.episodes ?? []).map((episode) => this.mapEpisode(episode)),
    };
  }

  /**
   * Every mapper below ends with a `*FicheSchema.parse(...)` (or
   * `mediaSearchResultSchema.parse(...)`) call: this file's own mapping is
   * the one place that turns TMDB's snake_case wire shape into the
   * `@arcatv/shared` fiche shape the rest of the app (application layer,
   * apps/web) agrees on, so validating the mapped object against that same
   * shared schema right here — instead of trusting the object literal
   * matches the TS interface at compile time only — catches any silent
   * shared↔infra drift (e.g. a future edit to one of TMDB's response
   * interfaces above without updating the corresponding mapper) as soon as
   * it happens, not somewhere downstream.
   */
  /**
   * Returns `null` (instead of throwing) for a hit that fails validation
   * (e.g. a genuinely empty/absent title) — a single malformed TMDB search
   * result must never crash the whole search; the caller (`searchByTitle`)
   * filters out these `null`s.
   */
  private mapSearchHit(raw: TmdbSearchResult, mediaType: CatalogMediaType): MediaSearchHit | null {
    const isShow = mediaType === 'SHOW';
    const title = (isShow ? raw.name : raw.title) ?? '';
    const originalTitle = emptyToNull(isShow ? raw.original_name : raw.original_title);
    const dateStr = isShow ? raw.first_air_date : raw.release_date;

    const result = mediaSearchResultSchema.safeParse({
      tmdbId: raw.id,
      title,
      originalTitle,
      year: extractYear(dateStr),
      posterPath: emptyToNull(raw.poster_path),
      mediaType,
    });

    return result.success ? result.data : null;
  }

  private mapShow(raw: TmdbShowResponse): ShowFiche {
    return showFicheSchema.parse({
      tmdbId: raw.id,
      tvdbId: raw.external_ids?.tvdb_id ?? null,
      imdbId: raw.external_ids?.imdb_id ?? null,
      title: raw.name,
      originalTitle: raw.original_name ?? null,
      overview: raw.overview ?? null,
      posterPath: raw.poster_path ?? null,
      firstAirDate: raw.first_air_date ?? null,
    });
  }

  private mapSeason(raw: TmdbSeasonResponse): SeasonFiche {
    return seasonFicheSchema.parse({
      tmdbId: raw.id ?? null,
      seasonNumber: raw.season_number,
      title: raw.name ?? null,
      overview: raw.overview ?? null,
      posterPath: raw.poster_path ?? null,
      airDate: raw.air_date ?? null,
    });
  }

  private mapEpisode(raw: TmdbEpisodeResponse): EpisodeFiche {
    return episodeFicheSchema.parse({
      tmdbId: raw.id ?? null,
      episodeNumber: raw.episode_number,
      title: raw.name ?? null,
      overview: raw.overview ?? null,
      airDate: raw.air_date ?? null,
      runtimeMinutes: raw.runtime ?? null,
    });
  }

  private mapMovie(raw: TmdbMovieResponse): MovieFiche {
    return movieFicheSchema.parse({
      tmdbId: raw.id,
      imdbId: raw.imdb_id ?? null,
      title: raw.title,
      originalTitle: raw.original_title ?? null,
      overview: raw.overview ?? null,
      posterPath: raw.poster_path ?? null,
      releaseDate: raw.release_date ?? null,
      runtimeMinutes: raw.runtime ?? null,
    });
  }

  /**
   * `raw.results[region]` absent (TMDB has no providers at all for that
   * region) is a normal outcome, not an error — returns empty
   * flatrate/rent/buy lists and a null link rather than throwing. Each
   * provider list is sorted by `display_priority` ascending (TMDB's own
   * recommended display order; the raw arrays are not pre-sorted).
   */
  private mapWatchProviders(raw: TmdbWatchProvidersResponse, region: string): WatchProvidersResponse {
    const regionData = raw.results?.[region];
    if (regionData === undefined) {
      return watchProvidersResponseSchema.parse({ region, link: null, flatrate: [], rent: [], buy: [] });
    }
    return watchProvidersResponseSchema.parse({
      region,
      link: regionData.link ?? null,
      flatrate: this.mapWatchProviderEntries(regionData.flatrate),
      rent: this.mapWatchProviderEntries(regionData.rent),
      buy: this.mapWatchProviderEntries(regionData.buy),
    });
  }

  private mapWatchProviderEntries(entries: TmdbWatchProviderEntry[] | undefined): Array<{
    providerId: number;
    name: string;
    logoPath: string | null;
  }> {
    return [...(entries ?? [])]
      .sort((a, b) => a.display_priority - b.display_priority)
      .map((entry) => ({
        providerId: entry.provider_id,
        name: entry.provider_name,
        logoPath: entry.logo_path ?? null,
      }));
  }

  private buildUrl(path: string, params: Record<string, string> = {}): string {
    const url = new URL(this.apiBaseUrl + path);
    url.searchParams.set('api_key', this.apiKey);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  }

  private async requestJson(url: string): Promise<unknown> {
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const isLastAttempt = attempt === this.maxRetries;
      const outcome = await this.attemptFetchWithinGlobalLimit(url);

      if (outcome.kind === 'timeout' || outcome.kind === 'network-error') {
        if (isLastAttempt) {
          throw new TmdbUnavailableError(true);
        }
        await this.sleepFn(this.backoffDelayMs(attempt));
        continue;
      }

      if (outcome.status === 404) {
        throw new MediaNotFoundError();
      }
      if (outcome.ok) {
        return outcome.json();
      }

      const retryableStatus = outcome.status === 429 || outcome.status >= 500;
      if (retryableStatus && !isLastAttempt) {
        await this.sleepBeforeRetry(outcome, attempt);
        continue;
      }
      throw new TmdbUnavailableError(retryableStatus);
    }
    // Unreachable: the loop above always either returns or throws.
    throw new TmdbUnavailableError(true);
  }

  /**
   * Acquires this instance's global outbound semaphore before delegating to
   * `attemptFetch`, and always releases it afterwards — bounding how many
   * TMDB requests (across every method and every retry) may be in flight at
   * once, on top of (not instead of) the season-detail-specific
   * `concurrencyLimit`.
   */
  private async attemptFetchWithinGlobalLimit(
    url: string,
  ): Promise<
    | { kind: 'timeout' }
    | { kind: 'network-error' }
    | { kind: 'response'; status: number; ok: boolean; headers: TmdbFetchResponse['headers']; json(): Promise<unknown> }
  > {
    await this.outboundSemaphore.acquire();
    try {
      return await this.attemptFetch(url);
    } finally {
      this.outboundSemaphore.release();
    }
  }

  private async attemptFetch(
    url: string,
  ): Promise<
    | { kind: 'timeout' }
    | { kind: 'network-error' }
    | { kind: 'response'; status: number; ok: boolean; headers: TmdbFetchResponse['headers']; json(): Promise<unknown> }
  > {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const response = await this.fetchFn(url, { signal: controller.signal });
      return {
        kind: 'response',
        status: response.status,
        ok: response.ok,
        headers: response.headers,
        json: () => response.json(),
      };
    } catch (error) {
      if (isAbortError(error)) {
        return { kind: 'timeout' };
      }
      // Any other exception (DNS failure, ECONNREFUSED, TLS handshake
      // failure, socket reset...) is a transient network-level failure, not
      // an application error — treat it like a retryable 5xx instead of
      // rethrowing the raw error (which could otherwise leak `url`,
      // including the TMDB api_key query param, into an unhandled rejection
      // or an uncontrolled log).
      return { kind: 'network-error' };
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  private async sleepBeforeRetry(
    response: { status: number; headers: TmdbFetchResponse['headers'] },
    attempt: number,
  ): Promise<void> {
    if (response.status === 429) {
      const retryAfterSeconds = this.parseRetryAfterSeconds(response.headers.get('retry-after'));
      await this.sleepFn(retryAfterSeconds !== null ? retryAfterSeconds * 1000 : this.backoffDelayMs(attempt));
      return;
    }
    await this.sleepFn(this.backoffDelayMs(attempt));
  }

  private parseRetryAfterSeconds(headerValue: string | null): number | null {
    if (headerValue === null) {
      return null;
    }
    const seconds = Number.parseInt(headerValue, 10);
    return Number.isNaN(seconds) ? null : seconds;
  }

  private backoffDelayMs(attempt: number): number {
    return BASE_BACKOFF_DELAY_MS * 2 ** attempt;
  }
}
