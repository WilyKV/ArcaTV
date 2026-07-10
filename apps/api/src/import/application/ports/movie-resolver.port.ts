/**
 * Anti-Corruption Layer boundary between the `import` module and the
 * `catalog` module. Turns a TV Time movie title (+optional release year)
 * into an internal `movieId` without ever leaking catalog-specific types
 * (`MatchResult`, `GetMovieDetailsResult`) downstream — every import
 * use-case that needs movie resolution depends on this port alone.
 * Implemented by `ResolveMovieUseCase`
 * (application/use-cases/resolve-movie.use-case.ts), the only file in this
 * module allowed to import catalog types.
 */
export type MovieResolution =
  | { outcome: 'resolved'; movieId: string; movieTmdbId: number }
  | { outcome: 'unresolved'; reason: string }
  | { outcome: 'transient'; reason: string };

export interface MovieResolverPort {
  resolveByTitle(title: string, year: number | null): Promise<MovieResolution>;
}

/** DI token for `MovieResolverPort` (an interface, erased at runtime). */
export const MOVIE_RESOLVER = Symbol('MOVIE_RESOLVER');
