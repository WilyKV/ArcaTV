import type { AddListItem } from '@arcatv/shared';

import { assertOwnedList } from '../assert-owned-list.js';
import { ListMediaNotFoundError, ListProviderUnavailableError, ListSeasonTargetError } from '../../domain/errors.js';
import type { ListItemRecord, ListRecord } from '../list.js';

/**
 * Backs `POST /api/v1/lists/:listId/items`. `userId` ALWAYS comes from
 * `@CurrentUser()`; ownership of the LIST is checked first (assertOwnedList
 * — 404, never 403) before any catalog sync happens.
 *
 * IDEMPOTENCE (ADR-0010, "catch P2002" pattern — same as
 * AddFavoriteRepositoryPort): the repository's `create()` attempts an
 * INSERT unconditionally (position assigned as "current max position in
 * this list + 1", or 0 for the first item), catches a UNIQUE violation, and
 * falls back to a pre-existing row lookup — reporting `created: false` and
 * its ORIGINAL position UNCHANGED.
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

export interface AddListItemListPort {
  findById(listId: string, userId: string): Promise<ListRecord | null>;
}

export interface AddListItemRepositoryPort {
  create(input: { listId: string; showId?: string; movieId?: string; frenchTitle?: string; seasonNumber?: number }): Promise<{
    record: ListItemRecord;
    created: boolean;
  }>;
}

export interface AddListItemUseCaseDeps {
  listRepository: AddListItemListPort;
  listItemRepository: AddListItemRepositoryPort;
  getOrSyncShow: GetOrSyncShowPort;
  getMovieDetails: GetMovieDetailsPort;
}

export interface AddListItemInput extends AddListItem {
  userId: string;
  listId: string;
}

export interface AddListItemDetailedResult {
  record: ListItemRecord;
  created: boolean;
}

function toCatalogFailureError(result: CatalogSyncFailure): Error {
  if (result.status === 'not_found') {
    return new ListMediaNotFoundError();
  }
  return new ListProviderUnavailableError(result.retryable);
}

export class AddListItemUseCase {
  constructor(private readonly deps: AddListItemUseCaseDeps) {}

  async execute(input: AddListItemInput): Promise<ListItemRecord> {
    const result = await this.executeDetailed(input);
    return result.record;
  }

  async executeDetailed(input: AddListItemInput): Promise<AddListItemDetailedResult> {
    const list = await this.deps.listRepository.findById(input.listId, input.userId);
    assertOwnedList(list, input.userId);

    if (input.mediaType === 'show') {
      return this.executeForShow(input);
    }
    if (input.seasonNumber !== undefined) throw new ListSeasonTargetError();
    return this.executeForMovie(input);
  }

  private async executeForShow(input: AddListItemInput): Promise<AddListItemDetailedResult> {
    const result = await this.deps.getOrSyncShow.execute(input.tmdbId);
    if (result.status !== 'synced') {
      throw toCatalogFailureError(result);
    }
    return this.deps.listItemRepository.create({
      listId: input.listId,
      showId: result.showId,
      ...(input.frenchTitle !== undefined ? { frenchTitle: input.frenchTitle } : {}),
      ...(input.seasonNumber !== undefined ? { seasonNumber: input.seasonNumber } : {}),
    });
  }

  private async executeForMovie(input: AddListItemInput): Promise<AddListItemDetailedResult> {
    const result = await this.deps.getMovieDetails.execute(input.tmdbId);
    if (result.status !== 'synced') {
      throw toCatalogFailureError(result);
    }
    return this.deps.listItemRepository.create({
      listId: input.listId,
      movieId: result.movieId,
      ...(input.frenchTitle !== undefined ? { frenchTitle: input.frenchTitle } : {}),
    });
  }
}
