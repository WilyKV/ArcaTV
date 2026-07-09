import type { MatchResult } from '../../../catalog/application/match-result.js';
import type { GetOrSyncShowResult } from '../../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import type { SeriesResolution, SeriesResolverPort } from '../ports/series-resolver.port.js';

/**
 * Structural (not nominal) dependency interfaces. `ResolveMediaByExternalIdUseCase`
 * and `GetOrSyncShowUseCase` both hold a `private readonly deps` field, which
 * makes them nominally typed classes — a plain object literal cannot satisfy
 * them directly in a spec's mocks. These narrow interfaces only require the
 * public `execute` method, which the real catalog classes structurally
 * satisfy, so passing the actual singletons in production needs no reshaping.
 */
export interface ExternalIdSeriesMatcherDependency {
  execute(query: { tvdbId: number }): Promise<MatchResult>;
}

export interface ShowSyncerDependency {
  execute(tmdbId: number): Promise<GetOrSyncShowResult>;
}

export interface ResolveSeriesUseCaseDeps {
  resolveMediaByExternalId: ExternalIdSeriesMatcherDependency;
  getOrSyncShow: ShowSyncerDependency;
}

/**
 * Chains `ResolveMediaByExternalIdUseCase` then `GetOrSyncShowUseCase` to turn
 * a TV Time `showTvdbId` into an internal `showId`, translating every catalog
 * result into a `SeriesResolution` (the ACL boundary — see series-resolver.port.ts).
 * `resolved`/`unresolved` outcomes are memoized per instance, keyed by
 * `tvdbId`, so the same show is not re-queried for every episode/rating row
 * in an import file. `transient` outcomes are deliberately never memoized,
 * so a later call in the same run can retry after a network blip.
 */
export class ResolveSeriesUseCase implements SeriesResolverPort {
  private readonly cache = new Map<number, SeriesResolution>();

  constructor(private readonly deps: ResolveSeriesUseCaseDeps) {}

  async resolveByTvdbId(tvdbId: number): Promise<SeriesResolution> {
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

  private async resolve(tvdbId: number): Promise<SeriesResolution> {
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
    return this.syncMatchedShow(match.tmdbId, tvdbId);
  }

  private async syncMatchedShow(tmdbId: number, tvdbId: number): Promise<SeriesResolution> {
    const synced = await this.deps.getOrSyncShow.execute(tmdbId);
    if (synced.status === 'synced') {
      return { outcome: 'resolved', showId: synced.showId, showTmdbId: tmdbId };
    }
    if (synced.status === 'not_found') {
      return { outcome: 'unresolved', reason: `TMDB show ${tmdbId} (TVDB id ${tvdbId}) could not be synced.` };
    }
    return this.mapProviderError(synced.retryable, tvdbId, 'sync');
  }

  private mapProviderError(retryable: boolean, tvdbId: number, step: 'match' | 'sync'): SeriesResolution {
    if (retryable) {
      return { outcome: 'transient', reason: `TMDB provider error during ${step} for TVDB id ${tvdbId}.` };
    }
    return { outcome: 'unresolved', reason: `Permanent TMDB provider error during ${step} for TVDB id ${tvdbId}.` };
  }
}
