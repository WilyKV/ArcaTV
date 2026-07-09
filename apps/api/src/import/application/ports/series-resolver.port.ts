/**
 * Anti-Corruption Layer boundary between the `import` module and the
 * `catalog` module. Turns a TV Time `showTvdbId` into an internal
 * `showId` without ever leaking catalog-specific types (`MatchResult`,
 * `GetOrSyncShowResult`) downstream — every import use-case that needs
 * series resolution depends on this port alone. Implemented by
 * `ResolveSeriesUseCase` (application/use-cases/resolve-series.use-case.ts),
 * the only file in this module allowed to import catalog types.
 */
export type SeriesResolution =
  | { outcome: 'resolved'; showId: string; showTmdbId: number }
  | { outcome: 'unresolved'; reason: string }
  | { outcome: 'transient'; reason: string };

export interface SeriesResolverPort {
  resolveByTvdbId(tvdbId: number): Promise<SeriesResolution>;
}

/** DI token for `SeriesResolverPort` (an interface, erased at runtime). */
export const SERIES_RESOLVER = Symbol('SERIES_RESOLVER');
