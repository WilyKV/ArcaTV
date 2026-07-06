import type { FavoriteMediaType } from '@bingelog/shared';

import { FavoriteMediaNotFoundError, FavoriteProviderUnavailableError } from '../../domain/errors.js';
import type { FavoriteRecord } from '../favorite.js';

/**
 * Backs `POST /api/v1/favorites`. `userId` always comes from `@CurrentUser()`
 * (never the request body). Reuses the EXISTING catalog use-cases
 * (`GetOrSyncShowUseCase` / `GetMovieDetailsUseCase`) via structural
 * `Pick<..., 'execute'>` ports — same pattern as tracking's
 * `CreateTrackedItemUseCase`.
 *
 * Idempotent (ADR-0010, "catch P2002" pattern — deliberately DIFFERENT from
 * tracking's check-then-create): the repository's own `create()` attempts an
 * INSERT unconditionally, catches the UNIQUE-violation itself, and falls back
 * to a `findUnique` for the pre-existing row — reporting `created: false`.
 * This use-case trusts that flag verbatim; it never pre-checks existence
 * itself.
 */

type CatalogSyncFailure = { status: 'not_found' } | { status: 'provider_error'; retryable: boolean };

export type GetOrSyncShowResult = { status: 'synced'; showId: string } | CatalogSyncFailure;
export type GetMovieDetailsResult = { status: 'synced'; movieId: string } | CatalogSyncFailure;

export interface GetOrSyncShowPort {
  execute(tmdbId: number): Promise<GetOrSyncShowResult>;
}

export interface GetMovieDetailsPort {
  execute(tmdbId: number): Promise<GetMovieDetailsResult>;
}

export interface AddFavoriteRepositoryPort {
  create(input: { userId: string; showId?: string; movieId?: string }): Promise<{
    record: FavoriteRecord;
    created: boolean;
  }>;
}

export interface AddFavoriteUseCaseDeps {
  favoriteRepository: AddFavoriteRepositoryPort;
  getOrSyncShow: GetOrSyncShowPort;
  getMovieDetails: GetMovieDetailsPort;
}

export interface AddFavoriteInput {
  userId: string;
  tmdbId: number;
  mediaType: FavoriteMediaType;
}

export interface AddFavoriteDetailedResult {
  record: FavoriteRecord;
  created: boolean;
}

function toCatalogFailureError(result: CatalogSyncFailure): Error {
  if (result.status === 'not_found') {
    return new FavoriteMediaNotFoundError();
  }
  return new FavoriteProviderUnavailableError(result.retryable);
}

export class AddFavoriteUseCase {
  constructor(private readonly deps: AddFavoriteUseCaseDeps) {}

  async execute(input: AddFavoriteInput): Promise<FavoriteRecord> {
    const result = await this.executeDetailed(input);
    return result.record;
  }

  async executeDetailed(input: AddFavoriteInput): Promise<AddFavoriteDetailedResult> {
    if (input.mediaType === 'show') {
      return this.executeForShow(input);
    }
    return this.executeForMovie(input);
  }

  private async executeForShow(input: AddFavoriteInput): Promise<AddFavoriteDetailedResult> {
    const result = await this.deps.getOrSyncShow.execute(input.tmdbId);
    if (result.status !== 'synced') {
      throw toCatalogFailureError(result);
    }
    return this.deps.favoriteRepository.create({ userId: input.userId, showId: result.showId });
  }

  private async executeForMovie(input: AddFavoriteInput): Promise<AddFavoriteDetailedResult> {
    const result = await this.deps.getMovieDetails.execute(input.tmdbId);
    if (result.status !== 'synced') {
      throw toCatalogFailureError(result);
    }
    return this.deps.favoriteRepository.create({ userId: input.userId, movieId: result.movieId });
  }
}
