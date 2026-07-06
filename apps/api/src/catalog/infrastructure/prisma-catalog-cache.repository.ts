import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../common/prisma/prisma.service.js';

/**
 * Prisma-backed metadata cache repository (InitialPrompt.md §5/§8): every
 * write is an idempotent upsert keyed on the DB's own unique constraints
 * (tmdbId on Show/Movie; [showId, seasonNumber] on Season; [seasonId,
 * episodeNumber] on Episode) so re-syncing never creates a duplicate row.
 * External-id lookups (tvdbId/imdbId/tmdbId) all resolve to the same Show/
 * Movie row a prior upsert created.
 */

export interface CachedShowRecord {
  id: string;
  tmdbId: number;
  tvdbId: number | null;
  imdbId: string | null;
  title: string;
  metadataSyncedAt: Date | null;
}

export interface CachedMovieRecord {
  id: string;
  tmdbId: number;
  imdbId: string | null;
  title: string;
}

export interface UpsertShowInput {
  tmdbId: number;
  tvdbId?: number | null;
  imdbId?: string | null;
  title: string;
  originalTitle?: string | null;
  overview?: string | null;
  posterPath?: string | null;
  firstAirDate?: Date | null;
}

export interface UpsertMovieInput {
  tmdbId: number;
  imdbId?: string | null;
  title: string;
  originalTitle?: string | null;
  overview?: string | null;
  posterPath?: string | null;
  releaseDate?: Date | null;
  runtimeMinutes?: number | null;
}

export interface UpsertSeasonInput {
  showId: string;
  seasonNumber: number;
  tmdbId?: number | null;
  title?: string | null;
  overview?: string | null;
  posterPath?: string | null;
  airDate?: Date | null;
}

export interface UpsertEpisodeInput {
  seasonId: string;
  episodeNumber: number;
  tmdbId?: number | null;
  title?: string | null;
  overview?: string | null;
  airDate?: Date | null;
  runtimeMinutes?: number | null;
}

function toShowRecord(row: {
  id: string;
  tmdbId: number;
  tvdbId: number | null;
  imdbId: string | null;
  title: string;
  metadataSyncedAt: Date | null;
}): CachedShowRecord {
  return {
    id: row.id,
    tmdbId: row.tmdbId,
    tvdbId: row.tvdbId,
    imdbId: row.imdbId,
    title: row.title,
    metadataSyncedAt: row.metadataSyncedAt,
  };
}

function toMovieRecord(row: {
  id: string;
  tmdbId: number;
  imdbId: string | null;
  title: string;
}): CachedMovieRecord {
  return { id: row.id, tmdbId: row.tmdbId, imdbId: row.imdbId, title: row.title };
}

@Injectable()
export class PrismaCatalogCacheRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Stamps `metadataSyncedAt` with the current time: calling this always
   * means "sync just happened". Declared as an arrow-function class field
   * (rather than a method) so it can be referenced unbound (e.g.
   * `expect(repository.upsertShow).toHaveBeenCalledWith(...)`) without
   * tripping `@typescript-eslint/unbound-method` — it never relies on
   * dynamic `this` binding.
   */
  upsertShow = async (input: UpsertShowInput): Promise<CachedShowRecord> => {
    const { tmdbId, ...rest } = input;
    const data = { ...rest, metadataSyncedAt: new Date() };
    const row = await this.prisma.show.upsert({
      where: { tmdbId },
      create: { tmdbId, ...data },
      update: data,
    });
    return toShowRecord(row);
  };

  /** Arrow-function class field for the same unbound-reference reason as `upsertShow`. */
  upsertMovie = async (input: UpsertMovieInput): Promise<CachedMovieRecord> => {
    const { tmdbId, ...data } = input;
    const row = await this.prisma.movie.upsert({
      where: { tmdbId },
      create: { tmdbId, ...data },
      update: data,
    });
    return toMovieRecord(row);
  };

  async upsertSeason(input: UpsertSeasonInput): Promise<{ id: string }> {
    const { showId, seasonNumber, ...data } = input;
    const row = await this.prisma.season.upsert({
      where: { showId_seasonNumber: { showId, seasonNumber } },
      create: { showId, seasonNumber, ...data },
      update: data,
    });
    return { id: row.id };
  }

  async upsertEpisode(input: UpsertEpisodeInput): Promise<{ id: string }> {
    const { seasonId, episodeNumber, ...data } = input;
    const row = await this.prisma.episode.upsert({
      where: { seasonId_episodeNumber: { seasonId, episodeNumber } },
      create: { seasonId, episodeNumber, ...data },
      update: data,
    });
    return { id: row.id };
  }

  /** Alias of findShowByTmdbId — the name GetOrSyncShowUseCase's cache port expects. */
  async findByTmdbId(tmdbId: number): Promise<CachedShowRecord | null> {
    return this.findShowByTmdbId(tmdbId);
  }

  async findShowByTmdbId(tmdbId: number): Promise<CachedShowRecord | null> {
    const row = await this.prisma.show.findUnique({ where: { tmdbId } });
    return row === null ? null : toShowRecord(row);
  }

  async findShowByTvdbId(tvdbId: number): Promise<CachedShowRecord | null> {
    const row = await this.prisma.show.findFirst({ where: { tvdbId } });
    return row === null ? null : toShowRecord(row);
  }

  async findShowByImdbId(imdbId: string): Promise<CachedShowRecord | null> {
    const row = await this.prisma.show.findFirst({ where: { imdbId } });
    return row === null ? null : toShowRecord(row);
  }

  async findMovieByTmdbId(tmdbId: number): Promise<CachedMovieRecord | null> {
    const row = await this.prisma.movie.findUnique({ where: { tmdbId } });
    return row === null ? null : toMovieRecord(row);
  }

  async findMovieByImdbId(imdbId: string): Promise<CachedMovieRecord | null> {
    const row = await this.prisma.movie.findFirst({ where: { imdbId } });
    return row === null ? null : toMovieRecord(row);
  }

  /**
   * Exposed for completeness (e.g. a future admin cleanup job) — never
   * called by GetOrSyncShowUseCase itself: a season removed upstream on TMDB
   * must not cascade into deleting a local user relation.
   */
  async deleteSeason(seasonId: string): Promise<void> {
    await this.prisma.season.delete({ where: { id: seasonId } });
  }

  async deleteEpisode(episodeId: string): Promise<void> {
    await this.prisma.episode.delete({ where: { id: episodeId } });
  }
}
