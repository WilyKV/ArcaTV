import type { MovieFiche } from '@bingelog/shared';

import { MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import type { ClockPort } from '../ports/clock.port.js';

/**
 * Fetches (and caches) a movie's fiche from TMDB, serving a fresh cache row
 * without hitting the provider (InitialPrompt.md §5/§8). Idempotent by
 * tmdbId, same freshness-window shape as `GetOrSyncShowUseCase` — see
 * get-movie-details.use-case.spec.ts, which mirrors
 * get-or-sync-show.use-case.spec.ts line-for-line.
 */

export interface MovieCacheRecord {
  id: string;
  tmdbId: number;
  metadataSyncedAt: Date | null;
}

export interface GetMovieDetailsCacheRepositoryPort {
  findByTmdbId(tmdbId: number): Promise<MovieCacheRecord | null>;
  upsertMovie(input: { tmdbId: number; data: MovieFiche }): Promise<MovieCacheRecord>;
}

export interface GetMovieDetailsTmdbProviderPort {
  fetchMovieDetails(tmdbId: number): Promise<MovieFiche>;
}

export interface GetMovieDetailsUseCaseDeps {
  cacheRepository: GetMovieDetailsCacheRepositoryPort;
  tmdbProvider: GetMovieDetailsTmdbProviderPort;
  clock: ClockPort;
  freshnessTtlMs: number;
}

export type GetMovieDetailsResult =
  | { status: 'synced'; movieId: string }
  | { status: 'not_found' }
  | { status: 'provider_error'; retryable: boolean };

export class GetMovieDetailsUseCase {
  constructor(private readonly deps: GetMovieDetailsUseCaseDeps) {}

  async execute(tmdbId: number): Promise<GetMovieDetailsResult> {
    const cached = await this.deps.cacheRepository.findByTmdbId(tmdbId);
    if (cached !== null && this.isFresh(cached.metadataSyncedAt)) {
      return { status: 'synced', movieId: cached.id };
    }

    try {
      const data = await this.deps.tmdbProvider.fetchMovieDetails(tmdbId);
      const movie = await this.deps.cacheRepository.upsertMovie({ tmdbId, data });
      return { status: 'synced', movieId: movie.id };
    } catch (error) {
      return this.toProviderFailureResult(error);
    }
  }

  private isFresh(metadataSyncedAt: Date | null): boolean {
    if (metadataSyncedAt === null) {
      return false;
    }
    const ageMs = this.deps.clock.now().getTime() - metadataSyncedAt.getTime();
    return ageMs <= this.deps.freshnessTtlMs;
  }

  private toProviderFailureResult(error: unknown): GetMovieDetailsResult {
    if (error instanceof MediaNotFoundError) {
      return { status: 'not_found' };
    }
    if (error instanceof TmdbUnavailableError) {
      return { status: 'provider_error', retryable: error.retryable };
    }
    throw error;
  }
}
