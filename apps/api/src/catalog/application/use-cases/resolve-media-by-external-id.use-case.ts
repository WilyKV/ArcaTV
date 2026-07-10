import { AmbiguousMatchError, MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import type { CatalogMediaType, MatchResult } from '../match-result.js';

/**
 * Resolves a TVDB/IMDB external id to a cached TMDB-backed entity
 * (InitialPrompt.md §5 "faire correspondre chaque entrée (IDs TVDB/IMDB...)
 * aux identifiants TMDB internes"). Cache-first: only calls the TMDB provider
 * on a cache miss, and only ever writes to the cache on a *successful*
 * provider match — a not_found/ambiguous/provider_error outcome must never
 * write anything.
 */

export interface ExternalIdQuery {
  tvdbId?: number;
  imdbId?: string;
}

export interface CachedMediaRecord {
  entityId: string;
  tmdbId: number;
  mediaType: CatalogMediaType;
}

export interface ResolveByExternalIdCacheRepositoryPort {
  findByExternalId(query: ExternalIdQuery): Promise<CachedMediaRecord | null>;
  upsertByTmdbId(input: {
    tmdbId: number;
    mediaType: CatalogMediaType;
    data: unknown;
  }): Promise<CachedMediaRecord>;
}

export interface ResolveByExternalIdTmdbProviderPort {
  findByExternalId(query: ExternalIdQuery): Promise<{ mediaType: CatalogMediaType; data: unknown }>;
}

export interface ResolveMediaByExternalIdUseCaseDeps {
  cacheRepository: ResolveByExternalIdCacheRepositoryPort;
  tmdbProvider: ResolveByExternalIdTmdbProviderPort;
}

function extractTmdbIdFrom(candidate: unknown): number | null {
  if (typeof candidate === 'object' && candidate !== null && 'tmdbId' in candidate && typeof candidate.tmdbId === 'number') {
    return candidate.tmdbId;
  }
  return null;
}

/**
 * The TMDB provider (TmdbHttpClient) returns a nested `ShowDetails` shape
 * (`{ show: { tmdbId, ... }, seasons: [...] }`) for a SHOW, but a flat
 * `{ tmdbId, ... }` for a MOVIE — mirror that in how we read the id back.
 */
function extractTmdbId(mediaType: CatalogMediaType, data: unknown): number {
  const source =
    mediaType === 'SHOW' && typeof data === 'object' && data !== null && 'show' in data ? data.show : data;
  const tmdbId = extractTmdbIdFrom(source);
  if (tmdbId === null) {
    throw new Error('TMDB provider payload is missing a numeric tmdbId.');
  }
  return tmdbId;
}

export class ResolveMediaByExternalIdUseCase {
  constructor(private readonly deps: ResolveMediaByExternalIdUseCaseDeps) {}

  async execute(query: ExternalIdQuery): Promise<MatchResult> {
    const cached = await this.deps.cacheRepository.findByExternalId(query);
    if (cached !== null) {
      return { status: 'matched', tmdbId: cached.tmdbId, entityId: cached.entityId, mediaType: cached.mediaType };
    }

    try {
      const found = await this.deps.tmdbProvider.findByExternalId(query);
      const upserted = await this.deps.cacheRepository.upsertByTmdbId({
        tmdbId: extractTmdbId(found.mediaType, found.data),
        mediaType: found.mediaType,
        data: found.data,
      });
      return { status: 'matched', tmdbId: upserted.tmdbId, entityId: upserted.entityId, mediaType: upserted.mediaType };
    } catch (error) {
      return this.toProviderFailureResult(error);
    }
  }

  /**
   * The `AmbiguousMatchError` branch is unreachable via the concrete
   * `TmdbHttpClient.findByExternalId` implementation wired in production
   * today: TMDB's `/find/{external_id}` returns arrays of hits, but the
   * client always takes the first `tv_results`/`movie_results` entry and
   * never throws `AmbiguousMatchError` (see tmdb-http-client.ts's
   * `findByExternalId`) — external-id lookups are effectively 1:1 keyed, so
   * genuine ambiguity is not something *that* adapter can currently produce.
   * It is kept here (and covered by
   * resolve-media-by-external-id.use-case.spec.ts's "provider finds several
   * plausible candidates" test) because `ResolveByExternalIdTmdbProviderPort`
   * is a generic port contract, not a promise specific to one implementation:
   * a future provider adapter (a different external-id source, or a
   * TmdbHttpClient revision that surfaces multiple `/find` hits instead of
   * silently picking the first) may legitimately throw it, and this handling
   * must already be correct when that day comes. Not removed, and not
   * exercised by dead-code analysis alone — see the test referenced above.
   */
  private toProviderFailureResult(error: unknown): MatchResult {
    if (error instanceof MediaNotFoundError) {
      return { status: 'not_found' };
    }
    if (error instanceof AmbiguousMatchError) {
      return { status: 'ambiguous', candidates: error.candidates };
    }
    if (error instanceof TmdbUnavailableError) {
      return { status: 'provider_error', retryable: error.retryable };
    }
    throw error;
  }
}
