import { Injectable } from '@nestjs/common';
import {
  episodeFicheSchema,
  movieFicheSchema,
  movieSummarySchema,
  seasonFicheSchema,
  showFicheSchema,
  showSummarySchema,
  type EpisodeFiche,
  type MovieFiche,
  type MovieSummary,
  type ShowSeasonAggregate,
  type ShowSummary,
} from '@arcatv/shared';

import { PrismaService } from '../../common/prisma/prisma.service.js';
import type {
  CatalogAggregateReaderPort,
  ShowAggregateRecord,
} from '../application/ports/catalog-aggregate-reader.port.js';
import type { CatalogMediaType } from '../application/ports/catalog-media-type.js';
import type {
  CachedOverviewRecord,
  CatalogOverviewCachePort,
} from '../application/ports/catalog-overview-cache.port.js';
import type { CatalogSummaryReaderPort } from '../application/ports/catalog-summary-reader.port.js';
import type { CatalogTargetLocatorPort } from '../application/ports/catalog-target-locator.port.js';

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
  metadataSyncedAt: Date | null;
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
  /**
   * Whether this write should stamp `metadataSyncedAt` (defaults to `true`).
   * `GetOrSyncShowCacheAdapter` (a genuine full show+seasons+episodes sync)
   * relies on the default. `CatalogMatchCacheAdapter` — which writes only a
   * `{tmdbId, title}` identity pointer learned from an external-id/title
   * match, never season/episode data — passes `false`, so
   * `GetOrSyncShowUseCase`'s freshness check (immediately called right after,
   * inside `ResolveSeriesUseCase`) is never fooled into skipping the real
   * sync it still needs to perform.
   */
  markMetadataSynced?: boolean;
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
  /** See `UpsertShowInput.markMetadataSynced` — same reasoning for movies. */
  markMetadataSynced?: boolean;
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
  metadataSyncedAt: Date | null;
}): CachedMovieRecord {
  return {
    id: row.id,
    tmdbId: row.tmdbId,
    imdbId: row.imdbId,
    title: row.title,
    metadataSyncedAt: row.metadataSyncedAt,
  };
}

/** `YYYY-MM-DD` — the wire shape every `*FicheSchema` date field expects. */
function toDateOnlyString(value: Date | null): string | null {
  return value === null ? null : value.toISOString().slice(0, 10);
}

@Injectable()
export class PrismaCatalogCacheRepository
  implements CatalogAggregateReaderPort, CatalogSummaryReaderPort, CatalogOverviewCachePort, CatalogTargetLocatorPort
{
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
    const { tmdbId, markMetadataSynced = true, ...rest } = input;
    const data = { ...rest, ...(markMetadataSynced ? { metadataSyncedAt: new Date() } : {}) };
    const row = await this.prisma.show.upsert({
      where: { tmdbId },
      create: { tmdbId, ...data },
      update: data,
    });
    return toShowRecord(row);
  };

  /** Arrow-function class field for the same unbound-reference reason as `upsertShow`. */
  upsertMovie = async (input: UpsertMovieInput): Promise<CachedMovieRecord> => {
    const { tmdbId, markMetadataSynced = true, ...rest } = input;
    const data = { ...rest, ...(markMetadataSynced ? { metadataSyncedAt: new Date() } : {}) };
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
   * Full `MovieFiche` read path backing `GetMovieAggregateUseCase`
   * (`CatalogAggregateReaderPort`) for `GET /catalog/movies/:tmdbId`'s
   * response assembly (movieAggregateSchema) — keyed by the movie's own
   * internal id (the id `GetMovieDetailsUseCase.execute()` just returned as
   * `{ status: 'synced', movieId }`), not `tmdbId`. Distinct from
   * `findMovieByTmdbId`, which only returns the freshness-check fields
   * `GetMovieDetailsUseCase`'s cache port needs.
   *
   * review m5 (double Zod parsing — assumed defense-in-depth):
   * `movieFicheSchema.parse` here guards against a migration/column drift
   * ever producing a malformed row; `CatalogController.getMovie` separately
   * re-validates the full response envelope right before serialization.
   * See that controller method's doc comment for the full rationale.
   */
  async findMovieFicheById(movieId: string): Promise<MovieFiche | null> {
    const row = await this.prisma.movie.findUnique({ where: { id: movieId } });
    if (row === null) {
      return null;
    }
    return movieFicheSchema.parse({
      tmdbId: row.tmdbId,
      imdbId: row.imdbId,
      title: row.title,
      originalTitle: row.originalTitle,
      overview: row.overview,
      posterPath: row.posterPath,
      releaseDate: toDateOnlyString(row.releaseDate),
      runtimeMinutes: row.runtimeMinutes,
    });
  }

  /**
   * Full show + seasons + episodes tree backing `GetShowAggregateUseCase`
   * (`CatalogAggregateReaderPort`) for `GET /catalog/shows/:tmdbId`'s
   * response assembly (showAggregateSchema) — keyed by the show's own
   * internal id (the id `GetOrSyncShowUseCase.execute()` just returned as
   * `{ status: 'synced', showId }`), not `tmdbId`; the read-side counterpart
   * of `GetOrSyncShowUseCase`'s write path.
   *
   * review m5 (double Zod parsing — assumed defense-in-depth): each show/
   * season/episode row is validated against its own Fiche schema right
   * here, while assembling the aggregate; `CatalogController.getShow`
   * separately re-validates the full response envelope right before
   * serialization. See that controller method's doc comment for the full
   * rationale.
   */
  async findShowAggregateById(showId: string): Promise<ShowAggregateRecord | null> {
    const row = await this.prisma.show.findUnique({
      where: { id: showId },
      include: { seasons: { include: { episodes: { orderBy: { episodeNumber: 'asc' } } }, orderBy: { seasonNumber: 'asc' } } },
    });
    if (row === null) {
      return null;
    }
    return {
      show: showFicheSchema.parse({
        tmdbId: row.tmdbId,
        tvdbId: row.tvdbId,
        imdbId: row.imdbId,
        title: row.title,
        originalTitle: row.originalTitle,
        overview: row.overview,
        posterPath: row.posterPath,
        firstAirDate: toDateOnlyString(row.firstAirDate),
      }),
      seasons: row.seasons.map((season) => this.toShowSeasonAggregate(season)),
    };
  }

  /**
   * Batch cache-only read backing `POST /catalog/summary`
   * (`CatalogSummaryReaderPort`): every cached show among `tmdbIds`, with its
   * seasons/episodes flattened into the lean `ShowSummary` shape. ONE
   * `findMany` (no per-id round-trip, no TMDB sync) — the whole point of the
   * route. Ids not in the cache are simply absent from the result. An empty
   * input short-circuits to `[]` so `IN ()` never reaches Postgres.
   */
  async findShowSummariesByTmdbIds(tmdbIds: readonly number[]): Promise<ShowSummary[]> {
    if (tmdbIds.length === 0) return [];
    const rows = await this.prisma.show.findMany({
      where: { tmdbId: { in: [...tmdbIds] } },
      include: {
        seasons: {
          include: { episodes: { orderBy: { episodeNumber: 'asc' } } },
          orderBy: { seasonNumber: 'asc' },
        },
      },
    });
    return rows.map((row) =>
      showSummarySchema.parse({
        tmdbId: row.tmdbId,
        title: row.title,
        posterPath: row.posterPath,
        episodes: row.seasons.flatMap((season) =>
          season.episodes.map((episode) => ({
            seasonNumber: season.seasonNumber,
            episodeNumber: episode.episodeNumber,
            title: episode.title,
            airDate: toDateOnlyString(episode.airDate),
            runtimeMinutes: episode.runtimeMinutes,
          })),
        ),
      }),
    );
  }

  /** Movie counterpart of `findShowSummariesByTmdbIds` — see its doc comment. */
  async findMovieSummariesByTmdbIds(tmdbIds: readonly number[]): Promise<MovieSummary[]> {
    if (tmdbIds.length === 0) return [];
    const rows = await this.prisma.movie.findMany({
      where: { tmdbId: { in: [...tmdbIds] } },
    });
    return rows.map((row) =>
      movieSummarySchema.parse({
        tmdbId: row.tmdbId,
        title: row.title,
        posterPath: row.posterPath,
        runtimeMinutes: row.runtimeMinutes,
      }),
    );
  }

  // --- Per-language overview overlay (CatalogOverviewCachePort) ------------

  async findOverview(
    mediaType: CatalogMediaType,
    tmdbId: number,
    language: string,
  ): Promise<CachedOverviewRecord | null> {
    const row = await this.prisma.mediaOverview.findUnique({
      where: { mediaType_tmdbId_language: { mediaType, tmdbId, language } },
      select: { overview: true, syncedAt: true },
    });
    return row === null ? null : { overview: row.overview, syncedAt: row.syncedAt };
  }

  async upsertOverview(
    mediaType: CatalogMediaType,
    tmdbId: number,
    language: string,
    overview: string | null,
    syncedAt: Date,
  ): Promise<void> {
    await this.prisma.mediaOverview.upsert({
      where: { mediaType_tmdbId_language: { mediaType, tmdbId, language } },
      create: { mediaType, tmdbId, language, overview, syncedAt },
      update: { overview, syncedAt },
    });
  }

  private toShowSeasonAggregate(season: {
    tmdbId: number | null;
    seasonNumber: number;
    title: string | null;
    overview: string | null;
    posterPath: string | null;
    airDate: Date | null;
    episodes: Array<{
      tmdbId: number | null;
      episodeNumber: number;
      title: string | null;
      overview: string | null;
      airDate: Date | null;
      runtimeMinutes: number | null;
    }>;
  }): ShowSeasonAggregate {
    return {
      season: seasonFicheSchema.parse({
        tmdbId: season.tmdbId,
        seasonNumber: season.seasonNumber,
        title: season.title,
        overview: season.overview,
        posterPath: season.posterPath,
        airDate: toDateOnlyString(season.airDate),
      }),
      episodes: season.episodes.map((episode) => this.toEpisodeFiche(episode)),
    };
  }

  private toEpisodeFiche(episode: {
    tmdbId: number | null;
    episodeNumber: number;
    title: string | null;
    overview: string | null;
    airDate: Date | null;
    runtimeMinutes: number | null;
  }): EpisodeFiche {
    return episodeFicheSchema.parse({
      tmdbId: episode.tmdbId,
      episodeNumber: episode.episodeNumber,
      title: episode.title,
      overview: episode.overview,
      airDate: toDateOnlyString(episode.airDate),
      runtimeMinutes: episode.runtimeMinutes,
    });
  }

  /**
   * Resolves a season addressed the way ratings/tracking clients address it
   * on the wire — `(showTmdbId, seasonNumber)` — down to the internal id
   * `Rating.seasonId` needs. Returns `null` on ANY kind of miss (no such show
   * at all, or the show exists but that season number doesn't); never
   * throws — the caller (e.g. `UpsertRatingUseCase`) decides what a `null`
   * means for its own domain.
   */
  async findSeasonByShowTmdbAndNumber(showTmdbId: number, seasonNumber: number): Promise<{ id: string } | null> {
    const row = await this.prisma.season.findFirst({
      where: { seasonNumber, show: { tmdbId: showTmdbId } },
      select: { id: true },
    });
    return row === null ? null : { id: row.id };
  }

  /** Episode counterpart of `findSeasonByShowTmdbAndNumber` — see its doc comment. */
  async findEpisodeByShowTmdbSeasonEpisode(
    showTmdbId: number,
    seasonNumber: number,
    episodeNumber: number,
  ): Promise<{ id: string } | null> {
    const row = await this.prisma.episode.findFirst({
      where: { episodeNumber, season: { seasonNumber, show: { tmdbId: showTmdbId } } },
      select: { id: true },
    });
    return row === null ? null : { id: row.id };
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
