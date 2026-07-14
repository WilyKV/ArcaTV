import type { CatalogMediaType } from '../../../catalog/application/match-result.js';
import type { GetMovieDetailsResult } from '../../../catalog/application/use-cases/get-movie-details.use-case.js';
import type { GetOrSyncShowResult } from '../../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import type { ListItemResolution, ListItemResolverPort } from '../ports/list-item-resolver.port.js';

/**
 * Narrower than the real catalog `MatchResult`: only the fields this
 * use-case's algorithm actually reads (`status`, `tmdbId`/`mediaType` on a
 * match, `retryable` on a provider error — never `entityId`/`candidates`).
 * The real `ResolveMediaByExternalIdUseCase.execute()` return type
 * (`Promise<MatchResult>`) is a structural superset of this and satisfies it
 * directly in production; a test double only needs to provide these fields.
 */
export type ListItemMatchOutcome =
  | { status: 'matched'; tmdbId: number; mediaType: CatalogMediaType }
  | { status: 'ambiguous' }
  | { status: 'not_found' }
  | { status: 'provider_error'; retryable: boolean };

/**
 * Structural (not nominal) dependency interfaces — mirrors
 * resolve-series.use-case.ts's `ExternalIdSeriesMatcherDependency`/
 * `ShowSyncerDependency`.
 */
export interface ExternalIdListItemMatcherDependency {
  execute(query: { tvdbId: number }): Promise<ListItemMatchOutcome>;
}

export interface ListItemShowSyncerDependency {
  execute(tmdbId: number): Promise<GetOrSyncShowResult>;
}

export interface ListItemMovieSyncerDependency {
  execute(tmdbId: number): Promise<GetMovieDetailsResult>;
}

export interface ResolveListItemUseCaseDeps {
  resolveMediaByExternalId: ExternalIdListItemMatcherDependency;
  getOrSyncShow: ListItemShowSyncerDependency;
  getMovieDetails: ListItemMovieSyncerDependency;
}

/**
 * Chains `ResolveMediaByExternalIdUseCase` then, depending on the matched
 * mediaType, either `GetOrSyncShowUseCase` or `GetMovieDetailsUseCase` to
 * turn a TV Time list item's `tvdbId` into an internal show/movie id,
 * translating every catalog result into a `ListItemResolution` (the ACL
 * boundary — see list-item-resolver.port.ts). `resolved`/`unresolved`
 * outcomes are memoized per instance, keyed by `tvdbId`. `transient`
 * outcomes are deliberately never memoized, so a later call in the same run
 * can retry after a network blip.
 */
export class ResolveListItemUseCase implements ListItemResolverPort {
  private readonly cache = new Map<number, ListItemResolution>();

  constructor(private readonly deps: ResolveListItemUseCaseDeps) {}

  async resolveByTvdbId(tvdbId: number): Promise<ListItemResolution> {
    const cached = this.cache.get(tvdbId);
    if (cached !== undefined) {
      return cached;
    }

    const resolution = await this.resolve(tvdbId);
    if (resolution.outcome !== 'transient') {
      this.cache.set(tvdbId, resolution);
    }
    return resolution;
  }

  private async resolve(tvdbId: number): Promise<ListItemResolution> {
    const match = await this.deps.resolveMediaByExternalId.execute({ tvdbId });
    if (match.status === 'not_found') {
      return { outcome: 'unresolved', reason: `No TMDB match found for TVDB id ${tvdbId}.` };
    }
    if (match.status === 'ambiguous') {
      return { outcome: 'unresolved', reason: `Ambiguous TMDB match for TVDB id ${tvdbId}.` };
    }
    if (match.status === 'provider_error') {
      return this.mapProviderError(match.retryable, tvdbId, 'match');
    }
    if (match.mediaType === 'SHOW') {
      return this.syncMatchedShow(match.tmdbId, tvdbId);
    }
    return this.syncMatchedMovie(match.tmdbId, tvdbId);
  }

  private async syncMatchedShow(tmdbId: number, tvdbId: number): Promise<ListItemResolution> {
    const synced = await this.deps.getOrSyncShow.execute(tmdbId);
    if (synced.status === 'synced') {
      return { outcome: 'resolved', mediaType: 'show', targetId: synced.showId, tmdbId };
    }
    if (synced.status === 'not_found') {
      return { outcome: 'unresolved', reason: `TMDB show ${tmdbId} (TVDB id ${tvdbId}) could not be synced.` };
    }
    return this.mapProviderError(synced.retryable, tvdbId, 'sync');
  }

  private async syncMatchedMovie(tmdbId: number, tvdbId: number): Promise<ListItemResolution> {
    const synced = await this.deps.getMovieDetails.execute(tmdbId);
    if (synced.status === 'synced') {
      return { outcome: 'resolved', mediaType: 'movie', targetId: synced.movieId, tmdbId };
    }
    if (synced.status === 'not_found') {
      return { outcome: 'unresolved', reason: `TMDB movie ${tmdbId} (TVDB id ${tvdbId}) could not be synced.` };
    }
    return this.mapProviderError(synced.retryable, tvdbId, 'sync');
  }

  private mapProviderError(retryable: boolean, tvdbId: number, step: 'match' | 'sync'): ListItemResolution {
    if (retryable) {
      return { outcome: 'transient', reason: `TMDB provider error during ${step} for TVDB id ${tvdbId}.` };
    }
    return { outcome: 'unresolved', reason: `Permanent TMDB provider error during ${step} for TVDB id ${tvdbId}.` };
  }
}
