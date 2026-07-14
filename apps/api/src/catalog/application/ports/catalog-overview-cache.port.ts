import type { CatalogMediaType } from './catalog-media-type.js';

export interface CachedOverviewRecord {
  overview: string | null;
  syncedAt: Date;
}

/**
 * Side cache for per-language show/movie synopses (the fiche description in the
 * user's language). Separate from the base catalog cache so the main
 * sync/aggregate path stays untouched. Backed by `MediaOverview`
 * (`PrismaCatalogCacheRepository`), consumed by `GetLocalizedOverviewUseCase`.
 */
export interface CatalogOverviewCachePort {
  findOverview(mediaType: CatalogMediaType, tmdbId: number, language: string): Promise<CachedOverviewRecord | null>;
  upsertOverview(
    mediaType: CatalogMediaType,
    tmdbId: number,
    language: string,
    overview: string | null,
    syncedAt: Date,
  ): Promise<void>;
}
