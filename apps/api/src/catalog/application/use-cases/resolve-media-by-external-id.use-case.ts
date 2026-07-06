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

function extractTmdbId(data: unknown): number {
  if (typeof data === 'object' && data !== null && 'tmdbId' in data && typeof data.tmdbId === 'number') {
    return data.tmdbId;
  }
  throw new Error('TMDB provider payload is missing a numeric tmdbId.');
}

export class ResolveMediaByExternalIdUseCase {
  constructor(private readonly deps: ResolveMediaByExternalIdUseCaseDeps) {}

  async execute(query: ExternalIdQuery): Promise<MatchResult> {
    const cached = await this.deps.cacheRepository.findByExternalId(query);
    if (cached !== null) {
      return { status: 'matched', tmdbId: cached.tmdbId, entityId: cached.entityId };
    }

    try {
      const found = await this.deps.tmdbProvider.findByExternalId(query);
      const upserted = await this.deps.cacheRepository.upsertByTmdbId({
        tmdbId: extractTmdbId(found.data),
        mediaType: found.mediaType,
        data: found.data,
      });
      return { status: 'matched', tmdbId: upserted.tmdbId, entityId: upserted.entityId };
    } catch (error) {
      return this.toProviderFailureResult(error);
    }
  }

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
