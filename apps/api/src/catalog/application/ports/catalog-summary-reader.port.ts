import type { MovieSummary, ShowSummary } from '@arcatv/shared';

/**
 * Read-side port for the batch `POST /catalog/summary` route: given a set of
 * show / movie tmdb ids, return the lean summaries the local-first client
 * needs to compute its library / stats / upcoming read models for the WHOLE
 * tracked library in one round-trip, instead of one
 * `GET /catalog/shows|movies/:tmdbId` per tracked item (which blows the per-IP
 * catalog throttle after a large import).
 *
 * Cache-ONLY by contract (no TMDB sync, unlike `CatalogAggregateReaderPort`'s
 * sync-then-read siblings): an id absent from the cache is simply omitted from
 * the result, never synced on demand — batching hundreds of cold ids must not
 * fan out into hundreds of upstream TMDB calls inside a single request. Shows
 * a user tracks are already synced (import resolves them against TMDB), so a
 * miss here is rare and the fiche route can still sync it on demand.
 *
 * Implemented in infrastructure by `PrismaCatalogCacheRepository`
 * (`WHERE tmdbId IN (...)` batch reads). Consumed by
 * `GetCatalogSummariesUseCase`, which `CatalogController` depends on.
 */
export interface CatalogSummaryReaderPort {
  findShowSummariesByTmdbIds(tmdbIds: readonly number[]): Promise<ShowSummary[]>;
  findMovieSummariesByTmdbIds(tmdbIds: readonly number[]): Promise<MovieSummary[]>;
}
