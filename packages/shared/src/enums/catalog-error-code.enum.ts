import { z } from 'zod';

/**
 * Stable, machine-readable error codes for the `catalog` module (TMDB
 * metadata resolution & cache), surfaced as the `code` field of the RFC 7807
 * problem+json body (see ../errors/problem-details.ts). Mirrors
 * `AuthErrorCode`'s shape: apps/web branches on a specific failure instead of
 * parsing human-readable `detail` strings, and apps/api's tests/use-cases
 * share this single source of truth (InitialPrompt.md §5 "Résolution des
 * métadonnées", §7 "catalog (métadonnées TMDB)").
 */
export const CatalogErrorCode = {
  /**
   * No TMDB match was found for the given external id(s) (tvdbId/imdbId) or
   * for a title+year lookup. Distinct from TMDB_UNAVAILABLE: the provider
   * *was* reached and positively answered "nothing matches".
   */
  MEDIA_NOT_FOUND: 'MEDIA_NOT_FOUND',
  /**
   * The TMDB provider could not be reached or failed after exhausting
   * retries (network error, timeout, 5xx, rate-limit exhaustion). Never
   * conflate this with MEDIA_NOT_FOUND: here we simply don't know whether a
   * match exists, so the caller (e.g. the import pipeline) must be able to
   * retry later instead of recording a false "not found" (InitialPrompt.md
   * §5: "signaler, ne jamais supprimer silencieusement").
   */
  TMDB_UNAVAILABLE: 'TMDB_UNAVAILABLE',
  /**
   * Several plausible TMDB candidates matched without any single one
   * clearing the confidence threshold — resolution must never silently pick
   * one (conservative matching policy: casse/accents/articles/ponctuation
   * normalized, année ±1, seuil élevé).
   */
  AMBIGUOUS_MATCH: 'AMBIGUOUS_MATCH',
} as const;

export type CatalogErrorCode = (typeof CatalogErrorCode)[keyof typeof CatalogErrorCode];

export const catalogErrorCodeSchema = z.nativeEnum(CatalogErrorCode);
