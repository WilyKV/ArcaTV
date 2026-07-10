import { assertNever } from '../../domain/assert-never.js';
import { ImportJobNotFoundError } from '../../domain/errors.js';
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
import { parseListsRow } from '../../domain/parsing/lists.parser.js';
import { parseMovieRow } from '../../domain/parsing/movie.parser.js';
import { parseEpisodeRatingRow } from '../../domain/parsing/ratings-episode.parser.js';
import { parseMovieRatingRow } from '../../domain/parsing/ratings-movie.parser.js';
import { parseTrackingV2Row } from '../../domain/parsing/tracking-v2.parser.js';
import { parseUserTvShowDataRow } from '../../domain/parsing/user-tv-show-data.parser.js';
import type { ImportItem } from '../../domain/model/import-item.js';
import { mapTvTimeMovieToTrackStatus } from '../../domain/tvtime-movie-to-track-status.js';
import { mapTvTimeStatusToTrackStatus } from '../../domain/tvtime-status-to-track-status.js';
import type { ClockPort } from '../ports/clock.port.js';
import type { EpisodeLocatorPort } from '../ports/episode-locator.port.js';
import type { ImportFavoriteWriterPort } from '../ports/import-favorite-writer.port.js';
import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import type { ImportListWriterPort } from '../ports/import-list-writer.port.js';
import type { ImportRatingWriterPort } from '../ports/import-rating-writer.port.js';
import type { ImportRecordRepositoryPort, ImportRecordRow } from '../ports/import-record-repository.port.js';
import type { ImportWatchWriterPort } from '../ports/import-watch-writer.port.js';
import type { ListItemResolverPort } from '../ports/list-item-resolver.port.js';
import type { MovieResolverPort } from '../ports/movie-resolver.port.js';
import type { SeriesResolverPort } from '../ports/series-resolver.port.js';

type FollowedSeriesItem = Extract<ImportItem, { kind: 'followed-series' }>;
type WatchedEpisodeItem = Extract<ImportItem, { kind: 'watched-episode' }>;
type WatchedMovieItem = Extract<ImportItem, { kind: 'watched-movie' }>;
type FavoritedSeriesItem = Extract<ImportItem, { kind: 'favorited-series' }>;
type RatedMovieItem = Extract<ImportItem, { kind: 'rated-movie' }>;
type ListCollectionItem = Extract<ImportItem, { kind: 'list-collection' }>;

/**
 * Shared shape of `SeriesResolution` / `MovieResolution` / `ListItemResolution`:
 * a 'resolved' variant (whose extra fields are resolver-specific and opaque
 * here) plus 'unresolved'/'transient' variants that both carry a `reason`.
 * `resolveThenPersist` is generic over this so it can drive all three
 * resolver kinds without knowing their resolved-variant fields.
 */
type OutcomeResolution =
  | { outcome: 'resolved' }
  | { outcome: 'unresolved'; reason: string }
  | { outcome: 'transient'; reason: string };

const EPISODE_RATING_NOT_RESOLVABLE_REASON =
  'episode ratings not resolvable in M1: ratings-3-prod-episode_votes.csv has no show identifier';

/**
 * FIX 3: only a job in one of these statuses may still legitimately be
 * advanced by a call to `execute()`. Every other status short-circuits as a
 * complete no-op (see the ADDENDUM in this use-case's spec).
 */
const RUNNABLE_JOB_STATUSES: ReadonlySet<ImportJobRecord['status']> = new Set(['PENDING', 'PROCESSING']);

/**
 * T-f4: bounded page size for the keyset-paginated resolution loop —
 * `execute()` never loads more than this many `PENDING` records into memory
 * at once, regardless of how large the import is.
 */
export const RESOLUTION_CHUNK_SIZE = 1000;

export interface ProcessImportJobDeps {
  jobRepository: Pick<ImportJobRepositoryPort, 'findById' | 'markProcessing' | 'finalize' | 'refreshCounters'>;
  recordRepository: Pick<ImportRecordRepositoryPort, 'findByJobAndStatus' | 'updateStatus'>;
  seriesResolverFactory: () => SeriesResolverPort;
  movieResolverFactory: () => MovieResolverPort;
  episodeLocator: EpisodeLocatorPort;
  watchWriter: Pick<ImportWatchWriterPort, 'markManyWatched' | 'upsertTrackedShow' | 'upsertTrackedMovie'>;
  favoriteWriter: ImportFavoriteWriterPort;
  ratingWriter: ImportRatingWriterPort;
  listItemResolverFactory: () => ListItemResolverPort;
  listWriter: ImportListWriterPort;
  clock: ClockPort;
}

interface TrackingV2Payload {
  fileTag: string;
  columns: Record<string, string>;
}

interface WatchBucket {
  episodeId: string;
  watchedAt: Date;
  recordIds: string[];
}

/** Running totals/side-buffers for one `execute()` pass — never persisted itself. */
interface PassState {
  processedRecords: number;
  unresolvedRecords: number;
  pendingRemaining: number;
  watchBuckets: Map<string, WatchBucket>;
}

function isTrackingV2Payload(value: unknown): value is TrackingV2Payload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as { fileTag?: unknown; columns?: unknown };
  return typeof candidate.fileTag === 'string' && typeof candidate.columns === 'object' && candidate.columns !== null;
}

/**
 * T-c4 orchestrator: assembles T-c1 (`SeriesResolverPort`), T-c2
 * (`EpisodeLocatorPort`) and T-c3 (`ImportWatchWriterPort`) into a single
 * pass over one job's `PENDING` `ImportRecord` rows. See this use-case's
 * spec file for the full algorithm this implementation pins down.
 */
export class ProcessImportJobUseCase {
  constructor(private readonly deps: ProcessImportJobDeps) {}

  async execute(jobId: string, userId: string): Promise<void> {
    const job = await this.deps.jobRepository.findById(jobId, userId);
    if (job === null) {
      throw new ImportJobNotFoundError();
    }
    if (!RUNNABLE_JOB_STATUSES.has(job.status)) {
      return;
    }

    const startedAt = this.deps.clock.now();
    await this.deps.jobRepository.markProcessing(jobId, startedAt.toISOString());

    const seriesResolver = this.deps.seriesResolverFactory();
    const movieResolver = this.deps.movieResolverFactory();
    const listItemResolver = this.deps.listItemResolverFactory();
    const state: PassState = {
      processedRecords: 0,
      unresolvedRecords: 0,
      pendingRemaining: 0,
      watchBuckets: new Map(),
    };

    let cursor: string | undefined;
    for (;;) {
      const options =
        cursor === undefined ? { take: RESOLUTION_CHUNK_SIZE } : { afterId: cursor, take: RESOLUTION_CHUNK_SIZE };
      const chunk = await this.deps.recordRepository.findByJobAndStatus(jobId, 'PENDING', options);
      for (const record of chunk) {
        await this.processRecordSafely(record, userId, seriesResolver, movieResolver, listItemResolver, state);
      }
      await this.flushWatches(userId, state);
      await this.deps.jobRepository.refreshCounters(jobId);

      if (chunk.length === 0 || chunk.length < RESOLUTION_CHUNK_SIZE) {
        break;
      }
      cursor = chunk[chunk.length - 1]!.id;
    }

    await this.finalizeIfComplete(jobId, state);
  }

  /**
   * T-f4: per-record error isolation. Wraps `processRecord` so a genuinely
   * unexpected exception (bug in a resolver/writer, malformed payload, a
   * synchronously-throwing client) marks ONLY the offending record
   * UNRESOLVED and lets the chunk/pass continue, instead of aborting the
   * entire `execute()` call. Modeled outcomes (`'transient'`/`'unresolved'`)
   * are ordinary return values from `processRecord`'s collaborators, never
   * exceptions, so they never reach this `catch`.
   */
  private async processRecordSafely(
    record: ImportRecordRow,
    userId: string,
    seriesResolver: SeriesResolverPort,
    movieResolver: MovieResolverPort,
    listItemResolver: ListItemResolverPort,
    state: PassState,
  ): Promise<void> {
    try {
      await this.processRecord(record, userId, seriesResolver, movieResolver, listItemResolver, state);
    } catch (err) {
      await this.markUnresolvedUnexpected(record.id, err, state);
    }
  }

  /**
   * PII-safe: persists only the error's CLASS NAME, never `err.message` or
   * `err.stack` — a raw exception message from a third-party client could
   * echo request payload fragments or internals into a field the importing
   * user can read via the per-record import report.
   */
  private async markUnresolvedUnexpected(recordId: string, err: unknown, state: PassState): Promise<void> {
    const errorClassName = err instanceof Error ? err.constructor.name : 'UnknownError';
    await this.markUnresolved(recordId, `Unexpected error during processing: ${errorClassName}`, state);
  }

  private async processRecord(
    record: ImportRecordRow,
    userId: string,
    seriesResolver: SeriesResolverPort,
    movieResolver: MovieResolverPort,
    listItemResolver: ListItemResolverPort,
    state: PassState,
  ): Promise<void> {
    const payload = record.rawPayload;
    if (!isTrackingV2Payload(payload)) {
      state.pendingRemaining += 1;
      return;
    }

    const item = this.parseRecord(record, payload, state);
    if (item === null) {
      return;
    }
    await this.dispatchItem(item, record, userId, seriesResolver, movieResolver, listItemResolver, state);
  }

  private parseRecord(record: ImportRecordRow, payload: TrackingV2Payload, state: PassState): ImportItem | null {
    switch (payload.fileTag) {
      case V2_CONSOLIDATED_FILE_NAME:
        return parseTrackingV2Row({ rowNumber: record.rowNumber ?? 0, columns: payload.columns });
      case LEGACY_FILE_NAME:
        return parseMovieRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns });
      case USER_TV_SHOW_DATA_FILE_NAME:
        return parseUserTvShowDataRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns });
      case RATINGS_MOVIE_FILE_NAME:
        return parseMovieRatingRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns });
      case RATINGS_EPISODE_FILE_NAME:
        return parseEpisodeRatingRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns });
      case LISTS_FILE_NAME:
        return parseListsRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns });
      case FOLLOWED_TV_SHOW_FILE_NAME:
      case SHOW_SEEN_EPISODE_LATEST_FILE_NAME:
      case FOLLOWED_TV_SHOW_SOURCE_FILE_NAME:
        return {
          kind: 'ignored',
          rowNumber: record.rowNumber ?? 0,
          reason: `${payload.fileTag} is metadata, not imported in M1`,
        };
      default:
        state.pendingRemaining += 1;
        return null;
    }
  }

  private async dispatchItem(
    item: ImportItem,
    record: ImportRecordRow,
    userId: string,
    seriesResolver: SeriesResolverPort,
    movieResolver: MovieResolverPort,
    listItemResolver: ListItemResolverPort,
    state: PassState,
  ): Promise<void> {
    switch (item.kind) {
      case 'invalid':
        await this.markUnresolved(record.id, item.reason, state);
        return;
      case 'ignored':
        await this.deps.recordRepository.updateStatus(record.id, 'IGNORED', item.reason);
        return;
      case 'unknown':
        await this.deps.recordRepository.updateStatus(
          record.id,
          'IGNORED',
          `Unrecognized tracking-v2 key prefix: ${item.keyPrefix}`,
        );
        return;
      case 'followed-series':
        await this.processFollowedSeries(item, record, userId, seriesResolver, state);
        return;
      case 'watched-episode':
        await this.processWatchedEpisode(item, record, seriesResolver, state);
        return;
      case 'watched-movie':
        await this.processWatchedMovie(item, record, movieResolver, userId, state);
        return;
      case 'favorited-series':
        await this.processFavoritedSeries(item, record, userId, seriesResolver, state);
        return;
      case 'rated-movie':
        await this.processRatedMovie(item, record, movieResolver, userId, state);
        return;
      case 'rated-episode':
        await this.markUnresolved(record.id, EPISODE_RATING_NOT_RESOLVABLE_REASON, state);
        return;
      case 'list-collection':
        await this.processListCollection(item, record, userId, listItemResolver, state);
        return;
      default:
        return assertNever(item);
    }
  }

  private async processListCollection(
    item: ListCollectionItem,
    record: ImportRecordRow,
    userId: string,
    listItemResolver: ListItemResolverPort,
    state: PassState,
  ): Promise<void> {
    let anyTransient = false;
    let resolvedItems = 0;
    let unresolvedItems = 0;

    for (const list of item.lists) {
      const { listId } = await this.deps.listWriter.findOrCreateListByName(userId, list.name);
      for (const listItem of list.items) {
        const resolution = await listItemResolver.resolveByTvdbId(listItem.tvdbId);
        if (resolution.outcome === 'transient') {
          anyTransient = true;
          continue;
        }
        if (resolution.outcome === 'unresolved') {
          unresolvedItems += 1;
          continue;
        }
        if (resolution.mediaType === 'show') {
          await this.deps.listWriter.upsertShowListItem(listId, resolution.targetId);
        } else {
          await this.deps.listWriter.upsertMovieListItem(listId, resolution.targetId);
        }
        resolvedItems += 1;
      }
    }

    if (anyTransient) {
      state.pendingRemaining += 1;
      return;
    }
    if (unresolvedItems > 0) {
      await this.markUnresolved(
        record.id,
        `Imported ${resolvedItems} item(s); ${unresolvedItems} unresolved.`,
        state,
      );
      return;
    }
    await this.markResolved(record.id, state);
  }

  /**
   * Template method (MAJEUR-1) for the four resolve-then-persist item kinds:
   * try to resolve, then either buffer as still-pending (transient), mark
   * UNRESOLVED with the resolver's reason, or run the caller's write and
   * mark RESOLVED. `processWatchedEpisode` (buffer/flush across the whole
   * pass) and `processListCollection` (N-item aggregation) do NOT fit this
   * shape and are intentionally left out.
   */
  private async resolveThenPersist<R extends OutcomeResolution>(
    record: ImportRecordRow,
    state: PassState,
    resolve: () => Promise<R>,
    write: (resolution: Extract<R, { outcome: 'resolved' }>) => Promise<void>,
  ): Promise<void> {
    const resolution = await resolve();
    if (resolution.outcome === 'transient') {
      state.pendingRemaining += 1;
      return;
    }
    if (resolution.outcome === 'unresolved') {
      await this.markUnresolved(record.id, resolution.reason, state);
      return;
    }

    await write(resolution as Extract<R, { outcome: 'resolved' }>);
    await this.markResolved(record.id, state);
  }

  private async processRatedMovie(
    item: RatedMovieItem,
    record: ImportRecordRow,
    movieResolver: MovieResolverPort,
    userId: string,
    state: PassState,
  ): Promise<void> {
    await this.resolveThenPersist(
      record,
      state,
      () => movieResolver.resolveByTitle(item.movieName, null),
      (resolution) => this.deps.ratingWriter.upsertMovieRating(userId, resolution.movieId, item.score),
    );
  }

  private async processWatchedMovie(
    item: WatchedMovieItem,
    record: ImportRecordRow,
    movieResolver: MovieResolverPort,
    userId: string,
    state: PassState,
  ): Promise<void> {
    await this.resolveThenPersist(
      record,
      state,
      () => movieResolver.resolveByTitle(item.movieName, item.releaseYear),
      (resolution) =>
        this.deps.watchWriter.upsertTrackedMovie(userId, resolution.movieId, mapTvTimeMovieToTrackStatus(item.watchCount)),
    );
  }

  private async processFavoritedSeries(
    item: FavoritedSeriesItem,
    record: ImportRecordRow,
    userId: string,
    seriesResolver: SeriesResolverPort,
    state: PassState,
  ): Promise<void> {
    await this.resolveThenPersist(
      record,
      state,
      () => seriesResolver.resolveByTvdbId(item.showTvdbId),
      (resolution) => this.deps.favoriteWriter.upsertFavoriteShow(userId, resolution.showId),
    );
  }

  private async processFollowedSeries(
    item: FollowedSeriesItem,
    record: ImportRecordRow,
    userId: string,
    seriesResolver: SeriesResolverPort,
    state: PassState,
  ): Promise<void> {
    await this.resolveThenPersist(
      record,
      state,
      () => seriesResolver.resolveByTvdbId(item.showTvdbId),
      (resolution) =>
        this.deps.watchWriter.upsertTrackedShow(userId, resolution.showId, mapTvTimeStatusToTrackStatus(item.status)),
    );
  }

  private async processWatchedEpisode(
    item: WatchedEpisodeItem,
    record: ImportRecordRow,
    seriesResolver: SeriesResolverPort,
    state: PassState,
  ): Promise<void> {
    const resolution = await seriesResolver.resolveByTvdbId(item.showTvdbId);
    if (resolution.outcome === 'transient') {
      state.pendingRemaining += 1;
      return;
    }
    if (resolution.outcome === 'unresolved') {
      await this.markUnresolved(record.id, resolution.reason, state);
      return;
    }

    const episodeId = await this.deps.episodeLocator.findEpisodeId(
      resolution.showTmdbId,
      item.seasonNumber,
      item.episodeNumber,
    );
    if (episodeId === null) {
      const note = `No catalog episode found for TVDB show ${item.showTvdbId} S${item.seasonNumber}E${item.episodeNumber}.`;
      await this.markUnresolved(record.id, note, state);
      return;
    }

    // FIX 1: buffering only — bookkeeping (updateStatus/processedRecords)
    // moves to flushWatches, AFTER markManyWatched succeeds.
    this.bufferWatch(item, record, episodeId, state);
  }

  private async markUnresolved(recordId: string, reason: string, state: PassState): Promise<void> {
    await this.deps.recordRepository.updateStatus(recordId, 'UNRESOLVED', reason);
    state.unresolvedRecords += 1;
  }

  /** Symmetric to `markUnresolved`: terminal RESOLVED status + processed-count bump. */
  private async markResolved(recordId: string, state: PassState): Promise<void> {
    await this.deps.recordRepository.updateStatus(recordId, 'RESOLVED', null);
    state.processedRecords += 1;
  }

  /** Dedup: keeps the OLDEST `watchedAt` for a given (show, season, episode) key. */
  private bufferWatch(item: WatchedEpisodeItem, record: ImportRecordRow, episodeId: string, state: PassState): void {
    const watchedAt = this.resolveWatchedAt(item, record);
    const key = `${item.showTvdbId}:${item.seasonNumber}:${item.episodeNumber}`;
    const existing = state.watchBuckets.get(key);
    if (existing === undefined) {
      state.watchBuckets.set(key, { episodeId, watchedAt, recordIds: [record.id] });
      return;
    }
    existing.recordIds.push(record.id);
    if (watchedAt.getTime() < existing.watchedAt.getTime()) {
      existing.watchedAt = watchedAt;
    }
  }

  /** Falls back to the `ImportRecord` row's own `createdAt` when the CSV `created_at` is unparseable. */
  private resolveWatchedAt(item: WatchedEpisodeItem, record: ImportRecordRow): Date {
    if (item.watchedAt !== null) {
      return new Date(item.watchedAt);
    }
    if (record.createdAt !== undefined) {
      return new Date(record.createdAt);
    }
    throw new Error(
      `Cannot determine watchedAt for import record ${record.id}: no CSV created_at value and no ImportRecord.createdAt fallback available.`,
    );
  }

  /**
   * FIX 1: the write happens BEFORE the bookkeeping. `markManyWatched` is
   * awaited first; only once it resolves do contributing records get marked
   * `RESOLVED`. If it rejects, the error propagates uncaught — no
   * `updateStatus` call happens for any contributing record, and they stay
   * `PENDING` for a safe retry.
   */
  private async flushWatches(userId: string, state: PassState): Promise<void> {
    if (state.watchBuckets.size === 0) {
      return;
    }
    const buckets = Array.from(state.watchBuckets.values());
    const watches = buckets.map(({ episodeId, watchedAt }) => ({ episodeId, watchedAt }));
    await this.deps.watchWriter.markManyWatched(userId, watches);

    for (const bucket of buckets) {
      for (const recordId of bucket.recordIds) {
        await this.markResolved(recordId, state);
      }
    }
    state.watchBuckets.clear();
  }

  /**
   * T-f4: counters are sourced from `refreshCounters` (authoritative,
   * DB-computed across every pass), not from the local `state` tally —
   * closes the cross-pass accumulation gap flagged in FIX 3. The
   * `pendingRemaining` gate stays local/per-pass (R5): it is the only signal
   * that distinguishes "this pass finished everything it could" from "this
   * pass left something behind" (transient outcomes, out-of-scope fileTags).
   */
  private async finalizeIfComplete(jobId: string, state: PassState): Promise<void> {
    if (state.pendingRemaining > 0) {
      return;
    }
    const { processedRecords, unresolvedRecords } = await this.deps.jobRepository.refreshCounters(jobId);
    await this.deps.jobRepository.finalize(jobId, {
      status: unresolvedRecords > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED',
      processedRecords,
      unresolvedRecords,
      completedAt: this.deps.clock.now().toISOString(),
    });
  }
}
