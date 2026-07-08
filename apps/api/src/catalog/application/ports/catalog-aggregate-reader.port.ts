import type { MovieFiche, ShowFiche, ShowSeasonAggregate } from '@bingelog/shared';

/**
 * Read-side port for the `GET /catalog/shows/:tmdbId` /
 * `GET /catalog/movies/:tmdbId` response assembly (review M1/M3): the
 * show+seasons+episodes tree / movie fiche, keyed by the cache row's OWN
 * internal id (not `tmdbId`) — the id `GetOrSyncShowUseCase.execute()` /
 * `GetMovieDetailsUseCase.execute()` already resolved and returned as
 * `{ status: 'synced', showId }` / `{ status: 'synced', movieId }`, so the
 * read that follows a sync goes straight to the row a PK lookup identifies
 * instead of re-resolving it through the `tmdbId` unique index a second time.
 *
 * Implemented in infrastructure by `PrismaCatalogCacheRepository` (the show/
 * season/episode `include` and Zod re-validation stay there — that part of
 * M1/M3's finding was about the controller's *orchestration* moving into a
 * use-case, not about where the aggregate assembly itself belongs). Consumed
 * by `GetShowAggregateUseCase` / `GetMovieAggregateUseCase`
 * (application/use-cases/), which `CatalogController` depends on instead of
 * this port's infrastructure implementation directly.
 *
 * Scoped strictly to aggregate assembly (review Major #1): resolving a
 * target by tmdb identity (show/movie/season/episode -> internal id), which
 * `ratings` needs, lives in the separate `CatalogTargetLocatorPort`
 * (`catalog-target-locator.port.ts`) instead — a consumer of one concern
 * must not be forced to satisfy the other.
 */

export interface ShowAggregateRecord {
  show: ShowFiche;
  seasons: ShowSeasonAggregate[];
}

export interface CatalogAggregateReaderPort {
  findShowAggregateById(showId: string): Promise<ShowAggregateRecord | null>;
  findMovieFicheById(movieId: string): Promise<MovieFiche | null>;
}
