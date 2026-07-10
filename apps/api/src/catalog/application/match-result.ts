import type { AmbiguousMatchCandidate } from '../domain/errors.js';

/**
 * The discriminated result every resolution use-case
 * (ResolveMediaByExternalIdUseCase, ResolveMediaByTitleUseCase) returns.
 * Mirrors packages/shared's `MatchResult` contract, but is kept local to the
 * application layer: these use-cases are consumed internally (by the future
 * M1 import pipeline), not exposed over HTTP in this batch, so there is no
 * need to couple them to the stricter, HTTP-facing zod-inferred shape.
 *
 * `provider_error.retryable` is the single most important field here
 * (InitialPrompt.md §5): a caller must retry a retryable failure later, but
 * must NOT retry (and must surface to the user as a hard failure) a
 * non-retryable one.
 */
import type { CatalogMediaType } from './ports/catalog-media-type.js';

export type { CatalogMediaType } from './ports/catalog-media-type.js';

export interface MatchedResult {
  status: 'matched';
  tmdbId: number;
  entityId: string;
  mediaType: CatalogMediaType;
}

export interface AmbiguousResult {
  status: 'ambiguous';
  candidates: ReadonlyArray<AmbiguousMatchCandidate>;
}

export interface NotFoundResult {
  status: 'not_found';
}

export interface ProviderErrorResult {
  status: 'provider_error';
  retryable: boolean;
}

export type MatchResult = MatchedResult | AmbiguousResult | NotFoundResult | ProviderErrorResult;
