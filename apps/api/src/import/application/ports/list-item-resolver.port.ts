/**
 * Anti-Corruption Layer boundary between the `import` module and the
 * `catalog` module, for list items. Turns a TV Time list item's `tvdbId`
 * into an internal `showId`/`movieId` without ever leaking catalog-specific
 * types (`MatchResult`, `GetOrSyncShowResult`, `GetMovieDetailsResult`)
 * downstream. Unlike `SeriesResolverPort`/`MovieResolverPort`, this port
 * takes NO mediaType hint — a list item's own `mediaType` (derived by
 * `lists.parser.ts` from the artwork URL) is only a best-effort guess, not
 * authoritative TMDB data, so this resolver re-derives it from the catalog
 * match itself. Implemented by `ResolveListItemUseCase`
 * (application/use-cases/resolve-list-item.use-case.ts), the only file in
 * this module allowed to import catalog types for this concern.
 */
export type ListItemResolution =
  | { outcome: 'resolved'; mediaType: 'show' | 'movie'; targetId: string; tmdbId: number }
  | { outcome: 'unresolved'; reason: string }
  | { outcome: 'transient'; reason: string };

export interface ListItemResolverPort {
  resolveByTvdbId(tvdbId: number): Promise<ListItemResolution>;
}

/** DI token for `ListItemResolverPort` (an interface, erased at runtime). */
export const LIST_ITEM_RESOLVER = Symbol('LIST_ITEM_RESOLVER');
