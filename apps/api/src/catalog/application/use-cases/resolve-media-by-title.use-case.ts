import { TmdbUnavailableError } from '../../domain/errors.js';
import {
  TitleMatchingPolicy,
  type BaseTitleMatchCandidate,
  type TitleMatchingPolicyConfig,
} from '../../domain/title-matching-policy.js';
import type { CatalogMediaType, MatchResult, ProviderErrorResult } from '../match-result.js';

/**
 * Resolves a free-text title (+ optional year) to a cached TMDB-backed
 * entity. The matching *decision* is delegated to the real
 * `TitleMatchingPolicy` — pure/deterministic, nothing to gain from mocking it
 * (see login.use-case.ts constructing a real LockoutPolicy for the same
 * reason). Only ever writes to the cache on an automatic match.
 */

export interface TitleQuery {
  title: string;
  year: number | null;
  mediaType: CatalogMediaType;
}

export interface TitleSearchHit extends BaseTitleMatchCandidate {
  posterPath: string | null;
  mediaType: CatalogMediaType;
}

export interface ResolveByTitleTmdbSearchPort {
  searchByTitle(query: TitleQuery): Promise<TitleSearchHit[]>;
}

export interface ResolveByTitleCacheRepositoryPort {
  upsertByTmdbId(input: {
    tmdbId: number;
    mediaType: CatalogMediaType;
    data: unknown;
  }): Promise<{ entityId: string; tmdbId: number; mediaType: CatalogMediaType }>;
}

export interface ResolveMediaByTitleUseCaseDeps {
  tmdbSearch: ResolveByTitleTmdbSearchPort;
  cacheRepository: ResolveByTitleCacheRepositoryPort;
  matching?: TitleMatchingPolicyConfig;
}

export class ResolveMediaByTitleUseCase {
  private readonly matchingPolicy: TitleMatchingPolicy;

  constructor(private readonly deps: ResolveMediaByTitleUseCaseDeps) {
    this.matchingPolicy = new TitleMatchingPolicy(deps.matching);
  }

  async execute(query: TitleQuery): Promise<MatchResult> {
    const searchOutcome = await this.searchOrFail(query);
    if (searchOutcome.status === 'provider_error') {
      return searchOutcome;
    }

    const decision = this.matchingPolicy.decide(
      { title: query.title, year: query.year },
      searchOutcome.hits,
    );

    if (decision.decision === 'not_found') {
      return { status: 'not_found' };
    }
    if (decision.decision === 'ambiguous') {
      return { status: 'ambiguous', candidates: decision.candidates };
    }

    const upserted = await this.deps.cacheRepository.upsertByTmdbId({
      tmdbId: decision.candidate.tmdbId,
      mediaType: decision.candidate.mediaType,
      data: decision.candidate,
    });
    return { status: 'matched', tmdbId: upserted.tmdbId, entityId: upserted.entityId, mediaType: upserted.mediaType };
  }

  private async searchOrFail(
    query: TitleQuery,
  ): Promise<{ status: 'ok'; hits: TitleSearchHit[] } | ProviderErrorResult> {
    try {
      return { status: 'ok', hits: await this.deps.tmdbSearch.searchByTitle(query) };
    } catch (error) {
      if (error instanceof TmdbUnavailableError) {
        return { status: 'provider_error', retryable: error.retryable };
      }
      throw error;
    }
  }
}
