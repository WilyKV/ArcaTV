import { Injectable } from '@nestjs/common';

import type { CatalogMediaType } from '../application/match-result.js';
import { PrismaCatalogCacheRepository } from './prisma-catalog-cache.repository.js';

/**
 * Bridges the Prisma-backed cache repository to the shape
 * ResolveMediaByExternalIdUseCase and ResolveMediaByTitleUseCase's cache
 * ports expect (`findByExternalId` / `upsertByTmdbId`, mediaType-aware —
 * dispatching to the Show or Movie table).
 */

export interface CachedMediaRecord {
  entityId: string;
  tmdbId: number;
  mediaType: CatalogMediaType;
}

function extractTitleFrom(candidate: unknown): string | null {
  if (typeof candidate === 'object' && candidate !== null && 'title' in candidate && typeof candidate.title === 'string') {
    return candidate.title;
  }
  return null;
}

/**
 * Mirrors extractTmdbId in resolve-media-by-external-id.use-case.ts: the
 * TMDB provider returns a nested `ShowDetails` shape (`{ show: { title,
 * ... }, seasons: [...] }`) for a SHOW, but a flat `{ title, ... }` for a
 * MOVIE.
 */
function extractTitle(mediaType: CatalogMediaType, data: unknown): string {
  const source =
    mediaType === 'SHOW' && typeof data === 'object' && data !== null && 'show' in data ? data.show : data;
  const title = extractTitleFrom(source);
  if (title === null) {
    throw new Error('TMDB provider payload is missing a title.');
  }
  return title;
}

@Injectable()
export class CatalogMatchCacheAdapter {
  constructor(private readonly repository: PrismaCatalogCacheRepository) {}

  async findByExternalId(query: { tvdbId?: number; imdbId?: string }): Promise<CachedMediaRecord | null> {
    if (query.tvdbId !== undefined) {
      const show = await this.repository.findShowByTvdbId(query.tvdbId);
      if (show !== null) {
        return { entityId: show.id, tmdbId: show.tmdbId, mediaType: 'SHOW' };
      }
    }
    if (query.imdbId !== undefined) {
      const show = await this.repository.findShowByImdbId(query.imdbId);
      if (show !== null) {
        return { entityId: show.id, tmdbId: show.tmdbId, mediaType: 'SHOW' };
      }
      const movie = await this.repository.findMovieByImdbId(query.imdbId);
      if (movie !== null) {
        return { entityId: movie.id, tmdbId: movie.tmdbId, mediaType: 'MOVIE' };
      }
    }
    return null;
  }

  /**
   * Writes only an identity POINTER (`{tmdbId, title}`) learned from a
   * title/external-id match — never full metadata (no season/episode sync
   * for shows, no runtime/overview fetch for movies). `markMetadataSynced:
   * false` is required here: `ResolveSeriesUseCase`/`ResolveMovieUseCase`
   * call `GetOrSyncShowUseCase`/`GetMovieDetailsUseCase` right after this
   * resolves, and those use-cases gate a real sync on `metadataSyncedAt`
   * freshness. Stamping it here (as a plain `upsertShow`/`upsertMovie` call
   * would) makes that immediately-following freshness check see a
   * just-written "fresh" row and skip the real sync entirely, so a
   * first-time match would never actually fetch season/episode (or movie)
   * data.
   */
  async upsertByTmdbId(input: {
    tmdbId: number;
    mediaType: CatalogMediaType;
    data: unknown;
  }): Promise<CachedMediaRecord> {
    const title = extractTitle(input.mediaType, input.data);
    if (input.mediaType === 'SHOW') {
      const show = await this.repository.upsertShow({ tmdbId: input.tmdbId, title, markMetadataSynced: false });
      return { entityId: show.id, tmdbId: show.tmdbId, mediaType: 'SHOW' };
    }
    const movie = await this.repository.upsertMovie({ tmdbId: input.tmdbId, title, markMetadataSynced: false });
    return { entityId: movie.id, tmdbId: movie.tmdbId, mediaType: 'MOVIE' };
  }
}
