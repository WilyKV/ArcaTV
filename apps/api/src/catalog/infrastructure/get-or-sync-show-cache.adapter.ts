import { Injectable } from '@nestjs/common';

import { PrismaCatalogCacheRepository } from './prisma-catalog-cache.repository.js';

/**
 * Bridges the Prisma-backed cache repository (flat-field upserts) to the
 * `{ ..., data: unknown }`-shaped cache port GetOrSyncShowUseCase expects.
 * `data` is opaque at that port's boundary (GetOrSyncShowUseCase itself never
 * reads it); this adapter is the one place that knows it's really a TMDB
 * fiche (ShowFiche/SeasonFiche/EpisodeFiche) and safely reads the fields it
 * needs to persist, without ever assuming a field is present (a malformed or
 * partial payload degrades to `null`/a placeholder rather than throwing).
 */

function readString(bag: Record<string, unknown>, key: string): string | undefined {
  const value = bag[key];
  return typeof value === 'string' ? value : undefined;
}

function readNullableString(bag: Record<string, unknown>, key: string): string | null {
  return readString(bag, key) ?? null;
}

function readNullableNumber(bag: Record<string, unknown>, key: string): number | null {
  const value = bag[key];
  return typeof value === 'number' ? value : null;
}

function readNullableDate(bag: Record<string, unknown>, key: string): Date | null {
  const raw = readString(bag, key);
  return raw === undefined ? null : new Date(raw);
}

function asBag(data: unknown): Record<string, unknown> {
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
}

@Injectable()
export class GetOrSyncShowCacheAdapter {
  constructor(private readonly repository: PrismaCatalogCacheRepository) {}

  findByTmdbId(tmdbId: number) {
    return this.repository.findByTmdbId(tmdbId);
  }

  upsertShow(input: { tmdbId: number; data: unknown }) {
    const data = asBag(input.data);
    return this.repository.upsertShow({
      tmdbId: input.tmdbId,
      tvdbId: readNullableNumber(data, 'tvdbId'),
      imdbId: readNullableString(data, 'imdbId'),
      title: readString(data, 'title') ?? 'Unknown title',
      originalTitle: readNullableString(data, 'originalTitle'),
      overview: readNullableString(data, 'overview'),
      posterPath: readNullableString(data, 'posterPath'),
      firstAirDate: readNullableDate(data, 'firstAirDate'),
    });
  }

  upsertSeason(input: { showId: string; seasonNumber: number; data: unknown }) {
    const data = asBag(input.data);
    return this.repository.upsertSeason({
      showId: input.showId,
      seasonNumber: input.seasonNumber,
      tmdbId: readNullableNumber(data, 'tmdbId'),
      title: readNullableString(data, 'title'),
      overview: readNullableString(data, 'overview'),
      posterPath: readNullableString(data, 'posterPath'),
      airDate: readNullableDate(data, 'airDate'),
    });
  }

  upsertEpisode(input: { seasonId: string; episodeNumber: number; data: unknown }) {
    const data = asBag(input.data);
    return this.repository.upsertEpisode({
      seasonId: input.seasonId,
      episodeNumber: input.episodeNumber,
      tmdbId: readNullableNumber(data, 'tmdbId'),
      title: readNullableString(data, 'title'),
      overview: readNullableString(data, 'overview'),
      airDate: readNullableDate(data, 'airDate'),
      runtimeMinutes: readNullableNumber(data, 'runtimeMinutes'),
    });
  }

  deleteSeason(seasonId: string): Promise<void> {
    return this.repository.deleteSeason(seasonId);
  }

  deleteEpisode(episodeId: string): Promise<void> {
    return this.repository.deleteEpisode(episodeId);
  }
}
