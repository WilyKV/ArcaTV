import type { CatalogSummaryRequest, CatalogSummaryResponse } from '@arcatv/shared';

import type { CatalogSummaryReaderPort } from '../ports/catalog-summary-reader.port.js';

/**
 * Backs `POST /catalog/summary` (local-first read-model batching): fetches the
 * lean show + movie summaries for a whole tracked library in one request,
 * reading the catalog cache ONLY (never syncing from TMDB — see
 * `CatalogSummaryReaderPort`'s doc comment for why). Both lists are optional
 * on the wire (defaulted to `[]` by the request schema), so the two reads are
 * independent; each short-circuits to `[]` when its id list is empty.
 *
 * De-duplicates ids before the read: a caller's tracked library can legitimately
 * hold the same tmdbId twice only by accident, but de-duping keeps the SQL
 * `IN (...)` tight and the response free of duplicate summaries regardless.
 */
export interface GetCatalogSummariesUseCaseDeps {
  summaryReader: CatalogSummaryReaderPort;
}

export class GetCatalogSummariesUseCase {
  constructor(private readonly deps: GetCatalogSummariesUseCaseDeps) {}

  async execute(request: CatalogSummaryRequest): Promise<CatalogSummaryResponse> {
    const showTmdbIds = [...new Set(request.showTmdbIds)];
    const movieTmdbIds = [...new Set(request.movieTmdbIds)];
    const [shows, movies] = await Promise.all([
      this.deps.summaryReader.findShowSummariesByTmdbIds(showTmdbIds),
      this.deps.summaryReader.findMovieSummariesByTmdbIds(movieTmdbIds),
    ]);
    return { shows, movies };
  }
}
