/**
 * Anti-Corruption Layer boundary: turns a TV Time (show TMDB id, season
 * number, episode number) triple into an internal episode id without
 * leaking catalog-specific types downstream. Implemented by
 * `CatalogEpisodeLocatorAdapter` (infrastructure), the only file in the
 * `import` module allowed to depend on `catalog`'s
 * `CatalogTargetLocatorPort`.
 */
export interface EpisodeLocatorPort {
  findEpisodeId(showTmdbId: number, seasonNumber: number, episodeNumber: number): Promise<string | null>;
}

/**
 * DI token for `EpisodeLocatorPort` (an interface, erased at runtime,
 * cannot itself be a NestJS provider token).
 */
export const EPISODE_LOCATOR = Symbol('EPISODE_LOCATOR');
