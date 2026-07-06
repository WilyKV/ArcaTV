/**
 * The catalog module's top-level media discriminator: a `Show` (series) or a
 * `Movie`. Single declaration, imported by both the application layer
 * (match-result.ts, the resolution use-cases) and the infrastructure layer
 * (tmdb-http-client.ts) so the two never drift apart — previously each
 * declared its own structurally-identical `'SHOW' | 'MOVIE'` alias.
 *
 * Deliberately a standalone string-literal union (not re-exported from
 * `@bingelog/shared`'s `MediaType`): this type is internal wiring between the
 * catalog module's own ports, not a value shared with apps/web, so it has no
 * Zod schema attached here (unlike `@bingelog/shared`'s `mediaTypeSchema`).
 */
export type CatalogMediaType = 'SHOW' | 'MOVIE';
