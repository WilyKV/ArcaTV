import type {
  ResolveLocalEpisodeWatch,
  ResolveLocalFavorite,
  ResolveLocalImportResponse,
  ResolveLocalList,
  ResolveLocalRating,
  ResolveLocalTrackedMovie,
  ResolveLocalTrackedShow,
  ResolveLocalUnresolved,
} from '@arcatv/shared';

import { assertNever } from '../../domain/assert-never.js';
import type { ImportItem } from '../../domain/model/import-item.js';
import { parseListsRow } from '../../domain/parsing/lists.parser.js';
import { parseMovieRow } from '../../domain/parsing/movie.parser.js';
import { parseEpisodeRatingRow } from '../../domain/parsing/ratings-episode.parser.js';
import { parseMovieRatingRow } from '../../domain/parsing/ratings-movie.parser.js';
import {
  FOLLOWED_TV_SHOW_FILE_NAME,
  FOLLOWED_TV_SHOW_SOURCE_FILE_NAME,
  LEGACY_FILE_NAME,
  LISTS_FILE_NAME,
  RATINGS_EPISODE_FILE_NAME,
  RATINGS_MOVIE_FILE_NAME,
  SHOW_SEEN_EPISODE_LATEST_FILE_NAME,
  USER_TV_SHOW_DATA_FILE_NAME,
  V2_CONSOLIDATED_FILE_NAME,
} from '../../domain/parsing/source-format.js';
import { parseTrackingV2Row } from '../../domain/parsing/tracking-v2.parser.js';
import { parseUserTvShowDataRow } from '../../domain/parsing/user-tv-show-data.parser.js';
import { mapTvTimeMovieToTrackStatus } from '../../domain/tvtime-movie-to-track-status.js';
import { mapTvTimeStatusToTrackStatus } from '../../domain/tvtime-status-to-track-status.js';
import type { ArchiveReaderPort, ArchiveRow } from '../ports/archive-reader.port.js';
import type { ClockPort } from '../ports/clock.port.js';
import type { ListItemResolverPort } from '../ports/list-item-resolver.port.js';
import type { MovieResolverPort } from '../ports/movie-resolver.port.js';
import type { SeriesResolverPort } from '../ports/series-resolver.port.js';

const EPISODE_RATING_NOT_RESOLVABLE_REASON =
  'episode ratings not resolvable: ratings-3-prod-episode_votes.csv has no show identifier';

export interface ResolveImportLocalDeps {
  archiveReader: Pick<ArchiveReaderPort, 'readRelevantRows'>;
  seriesResolverFactory: () => SeriesResolverPort;
  movieResolverFactory: () => MovieResolverPort;
  listItemResolverFactory: () => ListItemResolverPort;
  clock: ClockPort;
}

export interface ResolveImportLocalInput {
  fileBuffer: Buffer;
}

/**
 * Local-First counterpart of the async cloud pipeline
 * (CreateImportJobUseCase + ProcessImportJobUseCase). Runs the SAME archive
 * reading, parsing and TMDB resolution in a single synchronous pass, but
 * instead of persisting into the user's DB tables it COLLECTS a tmdbId-keyed
 * payload the browser can write into its own on-device stores. Nothing
 * user-scoped is persisted server-side; resolution still populates the shared
 * public catalog (get-or-sync), exactly as it does on the cloud path.
 *
 * Reuses the exact same domain parsers and ACL resolvers as
 * ProcessImportJobUseCase, so parsing/matching behaviour stays identical. A
 * fresh resolver instance is built per run (per-run memoization). `transient`
 * resolver outcomes (retryable provider errors) are reported as unresolved in
 * this single-pass model — there is no retry loop as on the cloud path.
 */
export class ResolveImportLocalUseCase {
  constructor(private readonly deps: ResolveImportLocalDeps) {}

  async execute(input: ResolveImportLocalInput): Promise<ResolveLocalImportResponse> {
    const rows = await this.deps.archiveReader.readRelevantRows(input.fileBuffer);
    const seriesResolver = this.deps.seriesResolverFactory();
    const movieResolver = this.deps.movieResolverFactory();
    const listItemResolver = this.deps.listItemResolverFactory();
    const nowIso = this.deps.clock.now().toISOString();

    const trackedShows: ResolveLocalTrackedShow[] = [];
    const trackedMovies: ResolveLocalTrackedMovie[] = [];
    const favorites: ResolveLocalFavorite[] = [];
    const ratings: ResolveLocalRating[] = [];
    const lists: ResolveLocalList[] = [];
    const unresolved: ResolveLocalUnresolved[] = [];
    const watchBuckets = new Map<string, ResolveLocalEpisodeWatch>();

    for (const row of rows) {
      const item = this.parseRow(row);
      if (item === null) continue;
      await this.dispatch(item, {
        seriesResolver,
        movieResolver,
        listItemResolver,
        nowIso,
        trackedShows,
        trackedMovies,
        favorites,
        ratings,
        lists,
        unresolved,
        watchBuckets,
      });
    }

    const episodeWatches = [...watchBuckets.values()];
    return {
      summary: {
        shows: trackedShows.length,
        episodesWatched: episodeWatches.length,
        movies: trackedMovies.length,
        favorites: favorites.length,
        ratings: ratings.length,
        lists: lists.length,
        unresolved: unresolved.length,
      },
      trackedShows,
      trackedMovies,
      episodeWatches,
      favorites,
      ratings,
      lists,
      unresolved,
    };
  }

  private parseRow(row: ArchiveRow): ImportItem | null {
    const input = { rowNumber: row.rowNumber, columns: row.columns };
    switch (row.fileTag) {
      case V2_CONSOLIDATED_FILE_NAME:
        return parseTrackingV2Row(input);
      case LEGACY_FILE_NAME:
        return parseMovieRow(input);
      case USER_TV_SHOW_DATA_FILE_NAME:
        return parseUserTvShowDataRow(input);
      case RATINGS_MOVIE_FILE_NAME:
        return parseMovieRatingRow(input);
      case RATINGS_EPISODE_FILE_NAME:
        return parseEpisodeRatingRow(input);
      case LISTS_FILE_NAME:
        return parseListsRow(input);
      case FOLLOWED_TV_SHOW_FILE_NAME:
      case SHOW_SEEN_EPISODE_LATEST_FILE_NAME:
      case FOLLOWED_TV_SHOW_SOURCE_FILE_NAME:
        return null; // metadata files: not imported
      default:
        return null;
    }
  }

  private async dispatch(item: ImportItem, ctx: DispatchContext): Promise<void> {
    switch (item.kind) {
      case 'ignored':
      case 'unknown':
        return;
      case 'invalid':
        ctx.unresolved.push({ title: null, mediaType: null, reason: item.reason });
        return;
      case 'followed-series': {
        const res = await ctx.seriesResolver.resolveByTvdbId(item.showTvdbId);
        if (res.outcome === 'resolved') {
          ctx.trackedShows.push({ tmdbId: res.showTmdbId, status: mapTvTimeStatusToTrackStatus(item.status) });
        } else {
          ctx.unresolved.push({ title: item.seriesName, mediaType: 'show', reason: res.reason });
        }
        return;
      }
      case 'watched-episode': {
        const res = await ctx.seriesResolver.resolveByTvdbId(item.showTvdbId);
        if (res.outcome !== 'resolved') {
          ctx.unresolved.push({ title: item.seriesName, mediaType: 'show', reason: res.reason });
          return;
        }
        this.bufferWatch(ctx, res.showTmdbId, item.seasonNumber, item.episodeNumber, item.watchedAt ?? ctx.nowIso);
        return;
      }
      case 'watched-movie': {
        const res = await ctx.movieResolver.resolveByTitle(item.movieName, item.releaseYear);
        if (res.outcome === 'resolved') {
          ctx.trackedMovies.push({ tmdbId: res.movieTmdbId, status: mapTvTimeMovieToTrackStatus(item.movieType) });
        } else {
          ctx.unresolved.push({ title: item.movieName, mediaType: 'movie', reason: res.reason });
        }
        return;
      }
      case 'favorited-series': {
        const res = await ctx.seriesResolver.resolveByTvdbId(item.showTvdbId);
        if (res.outcome === 'resolved') {
          ctx.favorites.push({ tmdbId: res.showTmdbId, mediaType: 'show' });
        } else {
          ctx.unresolved.push({ title: item.seriesName, mediaType: 'show', reason: res.reason });
        }
        return;
      }
      case 'rated-movie': {
        const res = await ctx.movieResolver.resolveByTitle(item.movieName, null);
        if (res.outcome === 'resolved') {
          ctx.ratings.push({ targetType: 'movie', tmdbId: res.movieTmdbId, score: item.score });
        } else {
          ctx.unresolved.push({ title: item.movieName, mediaType: 'movie', reason: res.reason });
        }
        return;
      }
      case 'rated-episode':
        ctx.unresolved.push({ title: item.seriesName, mediaType: 'show', reason: EPISODE_RATING_NOT_RESOLVABLE_REASON });
        return;
      case 'list-collection':
        await this.dispatchListCollection(item, ctx);
        return;
      default:
        return assertNever(item);
    }
  }

  private async dispatchListCollection(
    item: Extract<ImportItem, { kind: 'list-collection' }>,
    ctx: DispatchContext,
  ): Promise<void> {
    for (const list of item.lists) {
      const resolvedItems: ResolveLocalList['items'] = [];
      for (const listItem of list.items) {
        const res = await ctx.listItemResolver.resolveByTvdbId(listItem.tvdbId);
        if (res.outcome === 'resolved') {
          resolvedItems.push({ tmdbId: res.tmdbId, mediaType: res.mediaType });
        } else {
          ctx.unresolved.push({ title: list.name, mediaType: null, reason: res.reason });
        }
      }
      ctx.lists.push({ name: list.name, items: resolvedItems });
    }
  }

  /** Dedups (show, season, episode); keeps the OLDEST watchedAt — mirrors ProcessImportJobUseCase.bufferWatch. */
  private bufferWatch(
    ctx: DispatchContext,
    showTmdbId: number,
    seasonNumber: number,
    episodeNumber: number,
    watchedAt: string,
  ): void {
    const key = `${showTmdbId}:${seasonNumber}:${episodeNumber}`;
    const existing = ctx.watchBuckets.get(key);
    if (existing === undefined) {
      ctx.watchBuckets.set(key, { showTmdbId, seasonNumber, episodeNumber, watchedAt });
      return;
    }
    if (new Date(watchedAt).getTime() < new Date(existing.watchedAt).getTime()) {
      ctx.watchBuckets.set(key, { showTmdbId, seasonNumber, episodeNumber, watchedAt });
    }
  }
}

interface DispatchContext {
  seriesResolver: SeriesResolverPort;
  movieResolver: MovieResolverPort;
  listItemResolver: ListItemResolverPort;
  nowIso: string;
  trackedShows: ResolveLocalTrackedShow[];
  trackedMovies: ResolveLocalTrackedMovie[];
  favorites: ResolveLocalFavorite[];
  ratings: ResolveLocalRating[];
  lists: ResolveLocalList[];
  unresolved: ResolveLocalUnresolved[];
  watchBuckets: Map<string, ResolveLocalEpisodeWatch>;
}
