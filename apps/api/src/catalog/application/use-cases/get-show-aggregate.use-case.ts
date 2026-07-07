import type { CatalogAggregateReaderPort, ShowAggregateRecord } from '../ports/catalog-aggregate-reader.port.js';
import type { GetOrSyncShowUseCase } from './get-or-sync-show.use-case.js';

/**
 * Orchestrates `GET /catalog/shows/:tmdbId`'s write-then-read (review
 * M1/M3): sync via `GetOrSyncShowUseCase`, then read the resulting aggregate
 * via `CatalogAggregateReaderPort` — by the internal `showId` that sync
 * returned, never re-deriving it from `tmdbId`. This is the one place that
 * choreography lives now; `CatalogController` only ever calls this use-case
 * (mirroring `AccountController`'s dependency on use-cases alone), instead of
 * calling `GetOrSyncShowUseCase` AND `PrismaCatalogCacheRepository` itself.
 *
 * `GetOrSyncShowUseCase` is typed here via `Pick<..., 'execute'>` rather than
 * as the concrete class: a structural interface (not a class type, which
 * carries its constructor's private members) so a plain
 * `{ execute: jest.fn() }` test double satisfies it directly, the same way
 * every other port in this module already does.
 */

export type GetOrSyncShowPort = Pick<GetOrSyncShowUseCase, 'execute'>;

export type GetShowAggregateResult =
  | { status: 'found'; aggregate: ShowAggregateRecord }
  | { status: 'not_found' }
  | { status: 'provider_error'; retryable: boolean };

export interface GetShowAggregateUseCaseDeps {
  getOrSyncShow: GetOrSyncShowPort;
  // Narrowed to only the method actually used (mirrors GetOrSyncShowPort's
  // own Pick<...> rationale above): the ratings module's addition of
  // findSeasonByShowTmdbAndNumber/findEpisodeByShowTmdbSeasonEpisode to
  // CatalogAggregateReaderPort must not force every unrelated consumer's
  // test double to implement methods it never calls.
  aggregateReader: Pick<CatalogAggregateReaderPort, 'findShowAggregateById'>;
}

export class GetShowAggregateUseCase {
  constructor(private readonly deps: GetShowAggregateUseCaseDeps) {}

  async execute(tmdbId: number): Promise<GetShowAggregateResult> {
    const syncResult = await this.deps.getOrSyncShow.execute(tmdbId);
    if (syncResult.status !== 'synced') {
      return syncResult;
    }

    // review m9 (defensive branch, documented rather than removed): once
    // `getOrSyncShow` reports `synced`, the row it just upserted should
    // always be readable by the `showId` it returned in the SAME request —
    // there is no legitimate path to `null` here in production. It is kept
    // (mapped to `not_found`, the closest honest HTTP outcome, rather than a
    // 500) purely as a guard against a hypothetical read-after-write
    // inconsistency (e.g. a future change routes the read through a
    // replica), not because any known caller can currently trigger it.
    const aggregate = await this.deps.aggregateReader.findShowAggregateById(syncResult.showId);
    if (aggregate === null) {
      return { status: 'not_found' };
    }
    return { status: 'found', aggregate };
  }
}
