import { Injectable } from '@nestjs/common';
import type { EpisodeFiche, SeasonFiche, ShowFiche } from '@bingelog/shared';

import { PrismaCatalogCacheRepository } from './prisma-catalog-cache.repository.js';

/**
 * Bridges the Prisma-backed cache repository (flat-field upserts) to the
 * `ShowFiche`/`SeasonFiche`/`EpisodeFiche`-typed cache port
 * GetOrSyncShowUseCase expects (get-or-sync-show.use-case.ts). Now that the
 * port carries a concrete, Zod-inferred fiche instead of an opaque `unknown`
 * bag, this is a direct field-by-field mapping — no more re-reading each
 * field by magic string key out of a `Record<string, unknown>`.
 */

/**
 * TMDB dates are plain `YYYY-MM-DD` strings; `firstAirDate`/`airDate` map to
 * `Date | null` for Prisma. Guards against `new Date(value)` producing an
 * `Invalid Date` (e.g. a malformed non-ISO string slipping through a future
 * `GetOrSyncShowTmdbProviderPort` implementation that doesn't validate its
 * output against `@bingelog/shared`'s `*FicheSchema` the way `TmdbHttpClient`
 * does) — an `Invalid Date` would otherwise be written to Postgres as-is
 * rather than being rejected, silently corrupting the cached row. Degrades to
 * `null`, the same "unknown value" this field already uses for a genuinely
 * absent date.
 */
function toDate(value: string | null): Date | null {
  if (value === null) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

@Injectable()
export class GetOrSyncShowCacheAdapter {
  constructor(private readonly repository: PrismaCatalogCacheRepository) {}

  findByTmdbId(tmdbId: number) {
    return this.repository.findByTmdbId(tmdbId);
  }

  upsertShow(input: { tmdbId: number; data: ShowFiche }) {
    const { data } = input;
    return this.repository.upsertShow({
      tmdbId: input.tmdbId,
      tvdbId: data.tvdbId,
      imdbId: data.imdbId,
      title: data.title,
      originalTitle: data.originalTitle,
      overview: data.overview,
      posterPath: data.posterPath,
      firstAirDate: toDate(data.firstAirDate),
    });
  }

  upsertSeason(input: { showId: string; seasonNumber: number; data: SeasonFiche }) {
    const { data } = input;
    return this.repository.upsertSeason({
      showId: input.showId,
      seasonNumber: input.seasonNumber,
      tmdbId: data.tmdbId,
      title: data.title,
      overview: data.overview,
      posterPath: data.posterPath,
      airDate: toDate(data.airDate),
    });
  }

  upsertEpisode(input: { seasonId: string; episodeNumber: number; data: EpisodeFiche }) {
    const { data } = input;
    return this.repository.upsertEpisode({
      seasonId: input.seasonId,
      episodeNumber: input.episodeNumber,
      tmdbId: data.tmdbId,
      title: data.title,
      overview: data.overview,
      airDate: toDate(data.airDate),
      runtimeMinutes: data.runtimeMinutes,
    });
  }

  deleteSeason(seasonId: string): Promise<void> {
    return this.repository.deleteSeason(seasonId);
  }

  deleteEpisode(episodeId: string): Promise<void> {
    return this.repository.deleteEpisode(episodeId);
  }
}
