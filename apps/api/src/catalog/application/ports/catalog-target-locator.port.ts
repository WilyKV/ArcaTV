/**
 * Read-side port for resolving a catalog target (show/movie/season/episode)
 * addressed by TMDB identity down to the internal id a caller outside the
 * `catalog` module needs (e.g. `Rating.showId`/`seasonId`/`episodeId`/
 * `movieId`). Split out of `CatalogAggregateReaderPort` (review Major #1):
 * that port exists to assemble the `GET /catalog/shows|movies/:tmdbId`
 * response aggregate for `GetShowAggregateUseCase`/`GetMovieAggregateUseCase`
 * — a different job from "find me the id behind this tmdb identity", which
 * `ratings` (and, structurally, `tracking`) need for target resolution.
 * Bundling both concerns into one port forced every unrelated consumer of
 * `CatalogAggregateReaderPort` to accept a `Pick<...>` just to keep its own
 * test double small.
 *
 * Implemented by `PrismaCatalogCacheRepository` (in infrastructure), which
 * satisfies BOTH this port and `CatalogAggregateReaderPort` — same class, two
 * distinct read-side contracts. Exposed across the module boundary by
 * `CatalogModule` via the `CATALOG_TARGET_LOCATOR` DI token (see
 * `catalog.module.ts`), which `RatingsModule` injects instead of
 * instantiating `PrismaCatalogCacheRepository` itself.
 */
export interface CatalogTargetLocatorPort {
  findShowByTmdbId(tmdbId: number): Promise<{ id: string } | null>;
  findMovieByTmdbId(tmdbId: number): Promise<{ id: string } | null>;
  findSeasonByShowTmdbAndNumber(showTmdbId: number, seasonNumber: number): Promise<{ id: string } | null>;
  findEpisodeByShowTmdbSeasonEpisode(
    showTmdbId: number,
    seasonNumber: number,
    episodeNumber: number,
  ): Promise<{ id: string } | null>;
}

/**
 * DI token for `CatalogTargetLocatorPort` (an interface, erased at runtime,
 * cannot itself be a NestJS provider token). `CatalogModule` binds it to the
 * shared `PrismaCatalogCacheRepository` instance and exports it; consumers
 * outside `catalog` inject `CATALOG_TARGET_LOCATOR` rather than the concrete
 * infrastructure class.
 */
export const CATALOG_TARGET_LOCATOR = Symbol('CATALOG_TARGET_LOCATOR');
