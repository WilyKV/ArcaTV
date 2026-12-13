import type { CatalogMediaType } from '../ports/catalog-media-type.js';
import type { ClockPort } from '../ports/clock.port.js';
import type { CatalogOverviewCachePort } from '../ports/catalog-overview-cache.port.js';

/** Provider port: fetch ONLY the localized overview from TMDB. */
export interface LocalizedOverviewProviderPort {
  getMediaOverview(mediaType: CatalogMediaType, tmdbId: number, language: string): Promise<string | null>;
}

export interface GetLocalizedOverviewUseCaseDeps {
  cache: CatalogOverviewCachePort;
  provider: LocalizedOverviewProviderPort;
  clock: ClockPort;
  freshnessTtlMs: number;
}

/**
 * Returns the localized synopsis for a show/movie, backing the fiche's
 * description in the user's language. Read-through cache over the `MediaOverview`
 * side table (separate from the base catalog): a fresh row is served directly; a
 * miss/stale row triggers ONE lightweight TMDB fetch (overview only) which is
 * then cached. This is a soft enhancement — a provider failure never throws;
 * it returns any stale cached value, else null, so the caller falls back to the
 * base-language overview.
 */
export class GetLocalizedOverviewUseCase {
  constructor(private readonly deps: GetLocalizedOverviewUseCaseDeps) {}

  async execute(input: { mediaType: CatalogMediaType; tmdbId: number; language: string }): Promise<string | null> {
    const { mediaType, tmdbId, language } = input;
    const cached = await this.deps.cache.findOverview(mediaType, tmdbId, language);
    if (cached !== null && this.deps.clock.now().getTime() - cached.syncedAt.getTime() < this.deps.freshnessTtlMs) {
      return cached.overview;
    }

    try {
      const overview = await this.deps.provider.getMediaOverview(mediaType, tmdbId, language);
      await this.deps.cache.upsertOverview(mediaType, tmdbId, language, overview, this.deps.clock.now());
      return overview;
    } catch {
      // Soft failure: keep serving a stale localized overview if we have one,
      // otherwise let the caller fall back to the base-language text.
      return cached?.overview ?? null;
    }
  }
}
