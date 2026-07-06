import { DEFAULT_TRACKED_ITEM_STATUS, type TrackStatus, type TrackedItemMediaType } from '@bingelog/shared';

import { TrackingMediaNotFoundError, TrackingProviderUnavailableError } from '../../domain/errors.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `POST /api/v1/tracking/items`. `userId` always comes from
 * `@CurrentUser()` (never the request body). Reuses the EXISTING catalog
 * use-cases (`GetOrSyncShowUseCase` / `GetMovieDetailsUseCase`) via
 * structural `Pick<..., 'execute'>` ports so a plain `{ execute: jest.fn() }`
 * double satisfies each in tests without importing the concrete catalog
 * class — same pattern as `get-show-aggregate.use-case.ts`'s `GetOrSyncShowPort`.
 *
 * Idempotent: re-adding an already-tracked (user, work) pair returns the
 * EXISTING row as-is, never a 409 (InitialPrompt.md: "un seul TrackedItem
 * par (user, œuvre)" is enforced by making re-adding a no-op).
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

export interface CreateTrackedItemRepositoryPort {
  findByUserAndShow(userId: string, showId: string): Promise<TrackedItemRecord | null>;
  findByUserAndMovie(userId: string, movieId: string): Promise<TrackedItemRecord | null>;
  create(input: { userId: string; showId?: string; movieId?: string; status: TrackStatus }): Promise<TrackedItemRecord>;
}

export interface CreateTrackedItemUseCaseDeps {
  trackedItemRepository: CreateTrackedItemRepositoryPort;
  getOrSyncShow: GetOrSyncShowPort;
  getMovieDetails: GetMovieDetailsPort;
}

export interface CreateTrackedItemInput {
  userId: string;
  tmdbId: number;
  mediaType: TrackedItemMediaType;
  status?: TrackStatus;
}

/** `execute()`'s richer sibling — see its own doc comment below for why it exists. */
export interface CreateTrackedItemDetailedResult {
  record: TrackedItemRecord;
  created: boolean;
}

function toCatalogFailureError(result: CatalogSyncFailure): Error {
  if (result.status === 'not_found') {
    return new TrackingMediaNotFoundError();
  }
  return new TrackingProviderUnavailableError(result.retryable);
}

export class CreateTrackedItemUseCase {
  constructor(private readonly deps: CreateTrackedItemUseCaseDeps) {}

  async execute(input: CreateTrackedItemInput): Promise<TrackedItemRecord> {
    const result = await this.executeDetailed(input);
    return result.record;
  }

  /**
   * Same behavior as `execute()`, but also reports whether a NEW row was
   * just created vs. an existing one was returned unchanged — the HTTP
   * controller needs this to answer 201 vs. 200 (see
   * apps/api/test/tracking-http.e2e-spec.ts's idempotent-re-POST case),
   * which a plain `TrackedItemRecord` (identical either way) cannot convey
   * on its own. Kept as a second method rather than changing `execute()`'s
   * return shape so the use-case's own unit contract
   * (create-tracked-item.use-case.spec.ts) stays exactly a `TrackedItemRecord`.
   */
  async executeDetailed(input: CreateTrackedItemInput): Promise<CreateTrackedItemDetailedResult> {
    if (input.mediaType === 'show') {
      return this.executeForShow(input);
    }
    return this.executeForMovie(input);
  }

  private async executeForShow(input: CreateTrackedItemInput): Promise<CreateTrackedItemDetailedResult> {
    const result = await this.deps.getOrSyncShow.execute(input.tmdbId);
    if (result.status !== 'synced') {
      throw toCatalogFailureError(result);
    }
    const existing = await this.deps.trackedItemRepository.findByUserAndShow(input.userId, result.showId);
    if (existing !== null) {
      return { record: existing, created: false };
    }
    const record = await this.deps.trackedItemRepository.create({
      userId: input.userId,
      showId: result.showId,
      status: input.status ?? DEFAULT_TRACKED_ITEM_STATUS,
    });
    return { record, created: true };
  }

  private async executeForMovie(input: CreateTrackedItemInput): Promise<CreateTrackedItemDetailedResult> {
    const result = await this.deps.getMovieDetails.execute(input.tmdbId);
    if (result.status !== 'synced') {
      throw toCatalogFailureError(result);
    }
    const existing = await this.deps.trackedItemRepository.findByUserAndMovie(input.userId, result.movieId);
    if (existing !== null) {
      return { record: existing, created: false };
    }
    const record = await this.deps.trackedItemRepository.create({
      userId: input.userId,
      movieId: result.movieId,
      status: input.status ?? DEFAULT_TRACKED_ITEM_STATUS,
    });
    return { record, created: true };
  }
}
