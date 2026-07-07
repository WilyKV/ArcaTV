import type { MovieFiche } from '@bingelog/shared';

import type { CatalogAggregateReaderPort } from '../ports/catalog-aggregate-reader.port.js';
import type { GetMovieDetailsUseCase } from './get-movie-details.use-case.js';

/**
 * Orchestrates `GET /catalog/movies/:tmdbId`'s write-then-read — the movie
 * counterpart of `GetShowAggregateUseCase` (see its doc comment for the full
 * M1/M3 rationale). Sync via `GetMovieDetailsUseCase`, then read the fiche
 * back via `CatalogAggregateReaderPort` by the internal `movieId` that sync
 * returned.
 */

export type GetMovieDetailsPort = Pick<GetMovieDetailsUseCase, 'execute'>;

export type GetMovieAggregateResult =
  | { status: 'found'; movie: MovieFiche }
  | { status: 'not_found' }
  | { status: 'provider_error'; retryable: boolean };

export interface GetMovieAggregateUseCaseDeps {
  getMovieDetails: GetMovieDetailsPort;
  // Narrowed to only the method actually used (mirrors GetMovieDetailsPort's
  // own Pick<...> rationale above): the ratings module's addition of
  // findSeasonByShowTmdbAndNumber/findEpisodeByShowTmdbSeasonEpisode to
  // CatalogAggregateReaderPort must not force every unrelated consumer's
  // test double to implement methods it never calls.
  aggregateReader: Pick<CatalogAggregateReaderPort, 'findMovieFicheById'>;
}

export class GetMovieAggregateUseCase {
  constructor(private readonly deps: GetMovieAggregateUseCaseDeps) {}

  async execute(tmdbId: number): Promise<GetMovieAggregateResult> {
    const syncResult = await this.deps.getMovieDetails.execute(tmdbId);
    if (syncResult.status !== 'synced') {
      return syncResult;
    }

    // review m9 (defensive branch, documented rather than removed) — see
    // GetShowAggregateUseCase's identical comment: no known caller can reach
    // this in production (the row `getMovieDetails` just reported `synced`
    // should always be readable by the `movieId` it returned), kept only as
    // a guard against a hypothetical read-after-write inconsistency.
    const movie = await this.deps.aggregateReader.findMovieFicheById(syncResult.movieId);
    if (movie === null) {
      return { status: 'not_found' };
    }
    return { status: 'found', movie };
  }
}
