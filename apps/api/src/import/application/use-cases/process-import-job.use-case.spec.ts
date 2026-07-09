import { describe, expect, it, jest } from '@jest/globals';

import { mapTvTimeStatusToTrackStatus } from '../../domain/tvtime-status-to-track-status.js';
import { CLOCK, type ClockPort } from '../ports/clock.port.js';
import { EPISODE_LOCATOR, type EpisodeLocatorPort } from '../ports/episode-locator.port.js';
import { IMPORT_JOB_REPOSITORY, type ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import {
  IMPORT_RECORD_REPOSITORY,
  type ImportRecordRepositoryPort,
  type ImportRecordRow,
} from '../ports/import-record-repository.port.js';
import { IMPORT_WATCH_WRITER, type ImportWatchWriterPort } from '../ports/import-watch-writer.port.js';
import { SERIES_RESOLVER, type SeriesResolution, type SeriesResolverPort } from '../ports/series-resolver.port.js';
import { ProcessImportJobUseCase } from './process-import-job.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * `ProcessImportJobUseCase` is the T-c4 orchestrator: it assembles T-c1
 * (`ResolveSeriesUseCase` behind `SeriesResolverPort`), T-c2
 * (`CatalogEpisodeLocatorAdapter` behind `EpisodeLocatorPort`) and T-c3
 * (`PrismaImportWatchWriterRepository` behind `ImportWatchWriterPort`) into
 * a single pass over one job's `PENDING` `ImportRecord` rows. Pure use-case
 * unit test, every collaborator mocked — no Prisma, no network, no
 * integration DB (that is already covered by T-c1/T-c3's own specs and by
 * `apps/api/test/import-watch-writer.integration-spec.ts`).
 *
 * `ProcessImportJobUseCase` DOES NOT EXIST YET. Neither does the `ClockPort`
 * this file imports from `../ports/clock.port.js`. Both are genuinely red
 * right now — this file will not even type-check until the green-phase
 * developer creates them. Everything below is the exact contract these
 * tests pin down.
 *
 * ----------------------------------------------------------------------------
 * 1. NEW FILE: apps/api/src/import/application/ports/clock.port.ts
 * ----------------------------------------------------------------------------
 * No `ClockPort` currently exists inside the `import` module (confirmed:
 * `tracking` and `catalog` each have their own local copy at
 * `application/ports/clock.port.ts` — `{ now(): Date }`, no DI token, since
 * neither module's clock is wired through Nest DI). This module's own
 * convention (see every OTHER port file in `application/ports/`) is: every
 * port gets its own `Symbol` DI token exported alongside the interface. To
 * stay consistent, add a token here too:
 *
 *   export interface ClockPort {
 *     now(): Date;
 *   }
 *   export const CLOCK = Symbol('CLOCK');
 *
 * Implemented by a new `apps/api/src/import/infrastructure/system-clock.ts`
 * (`class SystemClock implements ClockPort { now(): Date { return new
 * Date(); } }`) — do NOT reach across module boundaries to reuse
 * `tracking`'s or `catalog`'s `SystemClock`; each module owns its own copy,
 * matching the existing pattern.
 *
 * ----------------------------------------------------------------------------
 * 2. NEW FILE: apps/api/src/import/application/use-cases/process-import-job.use-case.ts
 * ----------------------------------------------------------------------------
 *   export interface ProcessImportJobDeps {
 *     jobRepository: Pick<ImportJobRepositoryPort, 'markProcessing' | 'finalize'>;
 *     recordRepository: Pick<ImportRecordRepositoryPort, 'findByJobAndStatus' | 'updateStatus'>;
 *     seriesResolver: SeriesResolverPort;
 *     episodeLocator: EpisodeLocatorPort;
 *     watchWriter: ImportWatchWriterPort;
 *     clock: ClockPort;
 *   }
 *   export class ProcessImportJobUseCase {
 *     constructor(private readonly deps: ProcessImportJobDeps) {}
 *     async execute(jobId: string, userId: string): Promise<void> { ... }
 *   }
 *
 * ----------------------------------------------------------------------------
 * 3. ALGORITHM (single pass, no re-querying `findByJobAndStatus` mid-run)
 * ----------------------------------------------------------------------------
 *   a. `startedAt = deps.clock.now()`; `await jobRepository.markProcessing(jobId, startedAt.toISOString())`.
 *      This MUST happen before `findByJobAndStatus` is called (see the
 *      ordering test below) — it is what makes the job visible as
 *      "in flight" to a concurrent status poll.
 *   b. `records = await recordRepository.findByJobAndStatus(jobId, 'PENDING')`.
 *      Only PENDING rows are ever read — RESOLVED/UNRESOLVED/IGNORED rows
 *      from a prior partial run are never touched again.
 *   c. Initialize `let processedRecords = 0`, `let unresolvedRecords = 0`,
 *      `let pendingRemaining = 0` (see finalize gating, §5), and a batch
 *      buffer keyed by `` `${showTvdbId}:${seasonNumber}:${episodeNumber}` ``
 *      → `{ episodeId: string; watchedAt: Date; recordIds: string[] }` for
 *      the dedup described in §4.
 *   d. For each `record` of `records`:
 *      - Narrow `record.rawPayload` (typed `unknown`) to
 *        `{ fileTag: string; columns: Record<string, string> }` at runtime.
 *        A payload that doesn't match this shape is a defensive-only branch
 *        (every row was written by `CreateImportJobUseCase` — see
 *        create-import-job.use-case.ts line ~53 — so it should be
 *        unreachable in practice, but do not throw: treat it the same as an
 *        out-of-scope fileTag, see below).
 *      - **fileTag dispatch (R5 — validated decision):** if
 *        `rawPayload.fileTag !== 'tracking-prod-records-v2.csv'`, the record
 *        belongs to a file outside T-c's scope (movies, favorites, ratings,
 *        lists — tranches T-d/T-e/T-f). Leave it **untouched** — no
 *        `updateStatus` call — and increment `pendingRemaining`. It stays
 *        `PENDING` for a later tranche to pick up.
 *        (The literal string `'tracking-prod-records-v2.csv'` is currently a
 *        private `const` in both `domain/parsing/source-format.ts`
 *        (`V2_CONSOLIDATED_FILE_NAME`) and
 *        `infrastructure/zip-archive.reader.ts`. Consider exporting ONE of
 *        them and importing it here instead of re-declaring the literal a
 *        third time — your call, but do not silently let the three copies
 *        drift.)
 *      - Otherwise, call the real (not mocked — it's a pure domain function,
 *        not a port) `parseTrackingV2Row({ rowNumber: record.rowNumber ?? 0, columns: rawPayload.columns })`
 *        from `../../domain/parsing/tracking-v2.parser.js` and dispatch on
 *        `item.kind`:
 *
 *        - `'invalid'` → `updateStatus(record.id, 'UNRESOLVED', item.reason)`;
 *          `unresolvedRecords += 1`. Never calls the resolver.
 *        - `'ignored'` → `updateStatus(record.id, 'IGNORED', item.reason)`.
 *          NOT counted in `unresolvedRecords`.
 *        - `'unknown'` → `updateStatus(record.id, 'IGNORED', <note mentioning item.keyPrefix>)`.
 *          NOT counted in `unresolvedRecords`.
 *        - `'followed-series'`:
 *            `resolution = await seriesResolver.resolveByTvdbId(item.showTvdbId)`.
 *            - `'resolved'` → `await watchWriter.upsertTrackedShow(userId, resolution.showId, mapTvTimeStatusToTrackStatus(item.status))`;
 *              `updateStatus(record.id, 'RESOLVED', null)`; `processedRecords += 1`.
 *            - `'unresolved'` → `updateStatus(record.id, 'UNRESOLVED', resolution.reason)`;
 *              `unresolvedRecords += 1`. `upsertTrackedShow` is NOT called.
 *            - `'transient'` → do nothing terminal: no `updateStatus` call,
 *              `pendingRemaining += 1`. The record stays `PENDING` for a
 *              retried run (R5).
 *        - `'watched-episode'`:
 *            `resolution = await seriesResolver.resolveByTvdbId(item.showTvdbId)`.
 *            - `'transient'` → same as above: leave `PENDING`,
 *              `pendingRemaining += 1`, and `episodeLocator.findEpisodeId` is
 *              NEVER called (short-circuit before the locate step).
 *            - `'unresolved'` → `updateStatus(record.id, 'UNRESOLVED', resolution.reason)`;
 *              `unresolvedRecords += 1`; `episodeLocator.findEpisodeId` is
 *              NEVER called either.
 *            - `'resolved'` →
 *              `episodeId = await episodeLocator.findEpisodeId(resolution.showTmdbId, item.seasonNumber, item.episodeNumber)`.
 *              - `null` → `updateStatus(record.id, 'UNRESOLVED', <note mentioning the show/season/episode>)`;
 *                `unresolvedRecords += 1`. No batch entry.
 *              - a real `episodeId` → buffer the watch (§4 dedup), then
 *                `updateStatus(record.id, 'RESOLVED', null)`; `processedRecords += 1`.
 *                Season `0` (TV Time "specials") is passed through with NO
 *                special-casing — it is just another `seasonNumber` value.
 *
 *   e. After the loop, if the batch buffer is non-empty, flush it with
 *      EXACTLY ONE `await watchWriter.markManyWatched(userId, watches)` call
 *      (ADR-0010: batched, never per-row) where `watches` is
 *      `Array<{ episodeId: string; watchedAt: Date }>` built from the
 *      deduped buffer (one entry per distinct `(showTvdbId, seasonNumber,
 *      episodeNumber)` key, in any order). Every record that contributed to
 *      a bucket still gets its OWN `updateStatus(id, 'RESOLVED', null)` call
 *      — dedup only affects the WRITE, never the per-record bookkeeping.
 *   f. Finalize gating (R5, validated decision): if `pendingRemaining === 0`
 *      (i.e. no out-of-scope-fileTag record and no transient-resolution
 *      record was left behind this pass), call
 *      `jobRepository.finalize(jobId, { status: unresolvedRecords > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED', processedRecords, unresolvedRecords, completedAt: deps.clock.now().toISOString() })`.
 *      Otherwise `finalize` is NOT called at all — the job simply stays
 *      `PROCESSING`, ready to be picked up again by a later
 *      `execute(jobId, userId)` call (out-of-scope records) or a retry
 *      (transient records).
 *
 * ----------------------------------------------------------------------------
 * 4. DEDUP — "keep the oldest watchedAt"
 * ----------------------------------------------------------------------------
 * TV Time can export multiple `watch-episode-*` rows for the same episode
 * (rewatches). The writer (`ImportWatchWriterPort.markManyWatched`) is
 * "dumb" — first-write-wins via `createMany({ skipDuplicates: true })` — so
 * it is the ORCHESTRATOR's job to pre-merge same-episode rows within one
 * pass and pick a single, deterministic `watchedAt` before ever calling the
 * writer. Per the decision recorded in `todo.md`: keep the OLDEST
 * (minimum) `watchedAt` — i.e. the first time the user watched it, not the
 * most recent rewatch. When `item.watchedAt` is `null` for a row that ends
 * up in the SAME bucket as a row with a real date, the row with the real
 * date wins (null never "wins" a dedup comparison). See §6 for what happens
 * when `item.watchedAt` is `null` for every row in a bucket.
 *
 * ----------------------------------------------------------------------------
 * 5. FINALIZATION RULE — zero PENDING remaining
 * ----------------------------------------------------------------------------
 * `finalize` is gated on `pendingRemaining === 0` for THIS PASS, computed
 * locally while iterating (no second `findByJobAndStatus` round-trip).
 * `pendingRemaining` increments for: (a) records whose `fileTag` is not the
 * tracking-v2 file (out of scope for T-c), and (b) records whose series
 * resolution came back `'transient'`. Both leave the record `PENDING` with
 * no `updateStatus` call. This is intentionally conservative: a job with
 * ANY leftover PENDING record (whatever the reason) stays `PROCESSING`
 * forever until something calls `execute()` again — there is no
 * "COMPLETED but some rows were skipped as out-of-scope" status in this
 * tranche. A later tranche (T-d/T-e/T-f, once movies/favorites/notes/lists
 * get their own dispatch branches inside this same loop) will shrink the
 * out-of-scope set to zero for a fully-processed v2-consolidated export.
 *
 * ----------------------------------------------------------------------------
 * 6. OPEN DESIGN QUESTION — watchedAt fallback (flagged, not fully settled)
 * ----------------------------------------------------------------------------
 * `ImportItem.watchedAt` (for `kind: 'watched-episode'`) is `string | null`:
 * it is `null` when the source row's `created_at` CSV column is missing or
 * unparseable (see `domain/parsing/tracking-v2.parser.ts` /
 * `domain/parsing/date.util.ts` — `parseTvTimeDate` never throws, it
 * reports `null`). The test below
 * ("falls back to the ImportRecord row's own createdAt...") specifies a
 * fallback to the `ImportRecord` DATABASE row's own `createdAt` audit
 * timestamp (the moment the row was persisted at upload time) — NOT
 * `clock.now()` (the moment it happens to be *processed*, which could be
 * much later on a resumed job) and NOT dropping the row as UNRESOLVED
 * (InitialPrompt.md §5: never silently drop, and a missing historical date
 * is not really a resolution failure — the show/episode IS known).
 *
 * THIS REQUIRES A PORT EXTENSION you have not been asked for anywhere else
 * in this module: `ImportRecordRow` (application/ports/import-record-repository.port.ts)
 * currently has only `{ id, rowNumber, rawPayload }` — no `createdAt`. To
 * make this fallback real, add:
 *   `createdAt: string` (ISO, matching every other date field's shape in
 *   this module's application layer) to `ImportRecordRow`, and update
 *   `PrismaImportRepository.findByJobAndStatus` to select/map it (the
 *   Prisma `ImportRecord` model almost certainly already has a `createdAt`
 *   column as a standard audit field — verify in `schema.prisma`; if it
 *   doesn't, this becomes a migration too).
 *
 * If, on reflection, you (or the user) decide `clock.now()` is an
 * acceptable/simpler fallback instead, that is a legitimate alternative —
 * but it changes observable behavior (the fallback timestamp becomes
 * "processing time" instead of "upload time"), so re-open and adjust the
 * one test below accordingly; do not silently pick a different fallback
 * than what it currently asserts. This is flagged, not hidden.
 * ============================================================================
 */

const JOB_ID = 'import-job-1';
const USER_ID = 'user-1';
const TRACKING_V2_TAG = 'tracking-prod-records-v2.csv';
const OUT_OF_SCOPE_TAG = 'user_tv_show_data.csv';

const NOW_ISO = '2026-07-09T10:00:00.000Z';

const DEFAULT_SHOW_TVDB_ID = 111;
const DEFAULT_SHOW_ID = 'catalog-show-1';
const DEFAULT_SHOW_TMDB_ID = 222;
const DEFAULT_EPISODE_ID = 'catalog-episode-1';

function episodeKey(showTmdbId: number, seasonNumber: number, episodeNumber: number): string {
  return `${showTmdbId}:${seasonNumber}:${episodeNumber}`;
}

function watchEpisodeColumns(overrides: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    key: 'watch-episode-show1-ep1',
    s_id: String(DEFAULT_SHOW_TVDB_ID),
    series_name: 'Breaking Bad',
    season_number: '2',
    episode_number: '5',
    episode_id: '999',
    created_at: '2020-01-01 10:00:00',
    ...overrides,
  };
}

function followedSeriesColumns(overrides: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    key: 'user-series-show1',
    s_id: String(DEFAULT_SHOW_TVDB_ID),
    series_name: 'Breaking Bad',
    is_archived: 'false',
    is_for_later: 'false',
    followed_at: '2020-01-01 10:00:00',
    ...overrides,
  };
}

function buildRecordRow(overrides: Partial<ImportRecordRow> = {}): ImportRecordRow {
  return {
    id: 'record-1',
    rowNumber: 1,
    rawPayload: { fileTag: TRACKING_V2_TAG, columns: watchEpisodeColumns() },
    ...overrides,
  };
}

/**
 * PROPOSED port extension (see NOTE §6) — `ImportRecordRow` does not yet
 * carry `createdAt` in production. Declared locally here purely to type the
 * one fixture that exercises the fallback, without touching
 * `application/ports/import-record-repository.port.ts` (a production file
 * this spec must never modify).
 */
interface ImportRecordRowWithCreatedAt extends ImportRecordRow {
  createdAt: string;
}

function createDeps() {
  const seriesResolutions = new Map<number, SeriesResolution>();
  seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, {
    outcome: 'resolved',
    showId: DEFAULT_SHOW_ID,
    showTmdbId: DEFAULT_SHOW_TMDB_ID,
  });

  const episodeIds = new Map<string, string | null>();
  episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 2, 5), DEFAULT_EPISODE_ID);

  const jobRepository = {
    markProcessing: jest.fn<ImportJobRepositoryPort['markProcessing']>((_jobId: string, _startedAt: string) =>
      Promise.resolve(),
    ),
    finalize: jest.fn<ImportJobRepositoryPort['finalize']>((_jobId, _input) => Promise.resolve()),
  };

  const recordRepository = {
    findByJobAndStatus: jest.fn<ImportRecordRepositoryPort['findByJobAndStatus']>((_jobId, _status) =>
      Promise.resolve([]),
    ),
    updateStatus: jest.fn<ImportRecordRepositoryPort['updateStatus']>((_recordId, _status, _note) =>
      Promise.resolve(),
    ),
  };

  const seriesResolver = {
    resolveByTvdbId: jest.fn<SeriesResolverPort['resolveByTvdbId']>((tvdbId: number) =>
      Promise.resolve(
        seriesResolutions.get(tvdbId) ?? {
          outcome: 'unresolved',
          reason: `No configured resolution for TVDB id ${tvdbId} in this test.`,
        },
      ),
    ),
  };

  const episodeLocator = {
    findEpisodeId: jest.fn<EpisodeLocatorPort['findEpisodeId']>(
      (showTmdbId: number, seasonNumber: number, episodeNumber: number) => {
        const key = episodeKey(showTmdbId, seasonNumber, episodeNumber);
        const configured = episodeIds.has(key) ? episodeIds.get(key) : DEFAULT_EPISODE_ID;
        return Promise.resolve(configured ?? null);
      },
    ),
  };

  const watchWriter = {
    markManyWatched: jest.fn<ImportWatchWriterPort['markManyWatched']>((_userId, _watches) => Promise.resolve()),
    upsertTrackedShow: jest.fn<ImportWatchWriterPort['upsertTrackedShow']>((_userId, _showId, _status) =>
      Promise.resolve(),
    ),
  };

  const clock = {
    now: jest.fn<ClockPort['now']>(() => new Date(NOW_ISO)),
  };

  return { jobRepository, recordRepository, seriesResolver, episodeLocator, watchWriter, clock, seriesResolutions, episodeIds };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ProcessImportJobUseCase {
  return new ProcessImportJobUseCase(deps);
}

describe('ProcessImportJobUseCase', () => {
  describe('orchestration basics', () => {
    it('marks the job PROCESSING with the current time BEFORE reading any PENDING records', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.markProcessing).toHaveBeenCalledWith(JOB_ID, NOW_ISO);
      const markProcessingOrder = deps.jobRepository.markProcessing.mock.invocationCallOrder[0]!;
      const findByStatusOrder = deps.recordRepository.findByJobAndStatus.mock.invocationCallOrder[0]!;
      expect(markProcessingOrder).toBeLessThan(findByStatusOrder);
    });

    it('reads only PENDING records for the given job — never re-processes records already RESOLVED/UNRESOLVED/IGNORED', async () => {
      const deps = createDeps();
      const pendingOnly = buildRecordRow({ id: 'record-pending-only' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([pendingOnly]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledWith(JOB_ID, 'PENDING');
      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledTimes(1);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledTimes(1);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-pending-only', 'RESOLVED', null);
    });
  });

  describe('dispatch — followed-series items', () => {
    it('resolves the series and upserts the tracked show with the mapped TrackStatus, then marks the record RESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-followed',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.seriesResolver.resolveByTvdbId).toHaveBeenCalledWith(DEFAULT_SHOW_TVDB_ID);
      expect(deps.watchWriter.upsertTrackedShow).toHaveBeenCalledWith(
        USER_ID,
        DEFAULT_SHOW_ID,
        mapTvTimeStatusToTrackStatus('following'),
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-followed', 'RESOLVED', null);
    });

    it('maps is_archived=true to the PAUSED TrackStatus via mapTvTimeStatusToTrackStatus', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-archived',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns({ is_archived: 'true' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.upsertTrackedShow).toHaveBeenCalledWith(USER_ID, DEFAULT_SHOW_ID, 'PAUSED');
    });
  });

  describe('dispatch — watched-episode items', () => {
    it('resolves the series, locates the episode, flushes a single batched markManyWatched call, then marks the record RESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({ id: 'record-watched' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.seriesResolver.resolveByTvdbId).toHaveBeenCalledWith(DEFAULT_SHOW_TVDB_ID);
      expect(deps.episodeLocator.findEpisodeId).toHaveBeenCalledWith(DEFAULT_SHOW_TMDB_ID, 2, 5);
      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledTimes(1);
      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledWith(USER_ID, [
        { episodeId: DEFAULT_EPISODE_ID, watchedAt: new Date('2020-01-01T10:00:00.000Z') },
      ]);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-watched', 'RESOLVED', null);
    });

    it('treats season 0 (TV Time specials) like any other season number — no special-casing', async () => {
      const deps = createDeps();
      deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 0, 1), 'episode-special');
      const row = buildRecordRow({
        id: 'record-special',
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({ season_number: '0', episode_number: '1' }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.episodeLocator.findEpisodeId).toHaveBeenCalledWith(DEFAULT_SHOW_TMDB_ID, 0, 1);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-special', 'RESOLVED', null);
    });
  });

  describe('non-resolution (marked UNRESOLVED, counted towards unresolvedRecords)', () => {
    it('marks a followed-series record UNRESOLVED with an explicit resolutionNote when the resolver reports unresolved, and never upserts', async () => {
      const deps = createDeps();
      deps.seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, { outcome: 'unresolved', reason: 'No TMDB match found.' });
      const row = buildRecordRow({
        id: 'record-followed-unresolved',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-followed-unresolved',
        'UNRESOLVED',
        'No TMDB match found.',
      );
      expect(deps.watchWriter.upsertTrackedShow).not.toHaveBeenCalled();
    });

    it('marks a watched-episode record UNRESOLVED when the series resolves but the episode cannot be located (episodeLocator returns null / out-of-range season+episode)', async () => {
      const deps = createDeps();
      deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 99, 999), null);
      const row = buildRecordRow({
        id: 'record-episode-not-found',
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({ season_number: '99', episode_number: '999' }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-episode-not-found',
        'UNRESOLVED',
        expect.any(String),
      );
      expect(deps.watchWriter.markManyWatched).not.toHaveBeenCalled();
    });

    it('marks a watched-episode record UNRESOLVED without ever calling episodeLocator when the series itself is unresolved', async () => {
      const deps = createDeps();
      deps.seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, { outcome: 'unresolved', reason: 'No TMDB match found.' });
      const row = buildRecordRow({ id: 'record-series-unresolved' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.episodeLocator.findEpisodeId).not.toHaveBeenCalled();
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-series-unresolved',
        'UNRESOLVED',
        'No TMDB match found.',
      );
    });

    it('marks a structurally invalid tracking-v2 row (parser kind "invalid") UNRESOLVED with the parser\'s own reason, never touching the resolver', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-invalid',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: watchEpisodeColumns({ s_id: '' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.seriesResolver.resolveByTvdbId).not.toHaveBeenCalled();
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-invalid',
        'UNRESOLVED',
        'watch-episode row is missing a numeric s_id',
      );
    });
  });

  describe('ignored rows (never counted as unresolved)', () => {
    it('marks a `tracking-stats` aggregate row IGNORED, not UNRESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-stats',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: { key: 'tracking-stats-aggregate' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-stats', 'IGNORED', expect.any(String));
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, expect.objectContaining({ unresolvedRecords: 0 }));
    });

    it('marks a row with an unrecognized key prefix IGNORED, not UNRESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-unknown',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: { key: 'something-totally-unrecognized' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-unknown', 'IGNORED', expect.any(String));
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, expect.objectContaining({ unresolvedRecords: 0 }));
    });
  });

  describe('transient series resolution (retryable TMDB provider errors — R5 reprise decision)', () => {
    it('leaves a followed-series record PENDING (no updateStatus call) when the resolver reports transient, and withholds finalize', async () => {
      const deps = createDeps();
      deps.seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({
        id: 'record-transient-followed',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('leaves a watched-episode record PENDING and never calls episodeLocator when the resolver reports transient', async () => {
      const deps = createDeps();
      deps.seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({ id: 'record-transient-watched' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.episodeLocator.findEpisodeId).not.toHaveBeenCalled();
      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.watchWriter.markManyWatched).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('still processes other resolvable records in the same pass, but withholds finalize because one record stays transient/PENDING', async () => {
      const deps = createDeps();
      const TRANSIENT_TVDB_ID = 333;
      deps.seriesResolutions.set(TRANSIENT_TVDB_ID, {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 1, 1), 'episode-ok');

      const okRow = buildRecordRow({
        id: 'record-ok',
        rowNumber: 1,
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({ season_number: '1', episode_number: '1' }),
        },
      });
      const transientRow = buildRecordRow({
        id: 'record-transient',
        rowNumber: 2,
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({
            s_id: String(TRANSIENT_TVDB_ID),
            season_number: '1',
            episode_number: '2',
          }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([okRow, transientRow]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-ok', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledTimes(1);
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });
  });

  describe('batching (ADR-0010) and dedup — "keep the oldest watchedAt"', () => {
    it('flushes exactly ONE markManyWatched call for the whole pass, even with 50 distinct watched-episode records for the same series', async () => {
      const deps = createDeps();
      const rows: ImportRecordRow[] = [];
      for (let i = 1; i <= 50; i += 1) {
        deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 1, i), `episode-${i}`);
        rows.push(
          buildRecordRow({
            id: `record-${i}`,
            rowNumber: i,
            rawPayload: {
              fileTag: TRACKING_V2_TAG,
              columns: watchEpisodeColumns({ season_number: '1', episode_number: String(i) }),
            },
          }),
        );
      }
      deps.recordRepository.findByJobAndStatus.mockResolvedValue(rows);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledTimes(1);
      const [, watches] = deps.watchWriter.markManyWatched.mock.calls[0]!;
      expect(watches).toHaveLength(50);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledTimes(50);
    });

    it('deduplicates two records for the SAME (series, season, episode) into a single watch, keeping the OLDEST watchedAt', async () => {
      const deps = createDeps();
      deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 3, 7), 'episode-dedup');
      const laterRow = buildRecordRow({
        id: 'record-later',
        rowNumber: 1,
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({ season_number: '3', episode_number: '7', created_at: '2020-06-01 10:00:00' }),
        },
      });
      const earlierRow = buildRecordRow({
        id: 'record-earlier',
        rowNumber: 2,
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({ season_number: '3', episode_number: '7', created_at: '2019-01-01 10:00:00' }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([laterRow, earlierRow]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledTimes(1);
      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledWith(USER_ID, [
        { episodeId: 'episode-dedup', watchedAt: new Date('2019-01-01T10:00:00.000Z') },
      ]);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-later', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-earlier', 'RESOLVED', null);
    });

    it('falls back to the ImportRecord row\'s own createdAt timestamp when the CSV created_at column is missing/unparseable (PROPOSED port extension — see NOTE §6)', async () => {
      const deps = createDeps();
      deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 4, 9), 'episode-fallback');
      const row: ImportRecordRowWithCreatedAt = {
        ...buildRecordRow({
          id: 'record-fallback',
          rawPayload: {
            fileTag: TRACKING_V2_TAG,
            columns: watchEpisodeColumns({ created_at: '', season_number: '4', episode_number: '9' }),
          },
        }),
        createdAt: '2021-05-05T00:00:00.000Z',
      };
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledWith(USER_ID, [
        { episodeId: 'episode-fallback', watchedAt: new Date('2021-05-05T00:00:00.000Z') },
      ]);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-fallback', 'RESOLVED', null);
    });
  });

  describe('finalization & counters', () => {
    it('finalizes the job as COMPLETED when every fetched record ends up RESOLVED', async () => {
      const deps = createDeps();
      const rowA = buildRecordRow({ id: 'record-a', rowNumber: 1 });
      const rowB = buildRecordRow({
        id: 'record-b',
        rowNumber: 2,
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([rowA, rowB]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 2,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });

    it('finalizes the job as COMPLETED_WITH_ERRORS when at least one record ends UNRESOLVED and none remain PENDING', async () => {
      const deps = createDeps();
      const resolvedRow = buildRecordRow({ id: 'record-ok', rowNumber: 1 });
      const unresolvedRow = buildRecordRow({
        id: 'record-bad',
        rowNumber: 2,
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: watchEpisodeColumns({ s_id: '' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([resolvedRow, unresolvedRow]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED_WITH_ERRORS',
        processedRecords: 1,
        unresolvedRecords: 1,
        completedAt: NOW_ISO,
      });
    });

    it('never finalizes when a non-tracking-v2 record remains PENDING (R5: films/favorites/notes/lists are out of scope for T-c)', async () => {
      const deps = createDeps();
      const trackingRow = buildRecordRow({ id: 'record-in-scope', rowNumber: 1 });
      const outOfScopeRow = buildRecordRow({
        id: 'record-out-of-scope',
        rowNumber: 2,
        rawPayload: { fileTag: OUT_OF_SCOPE_TAG, columns: { some: 'movie-or-favorite-data' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([trackingRow, outOfScopeRow]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledTimes(1);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-in-scope', 'RESOLVED', null);
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });
  });

  describe('isolation — userId passed to execute() is used verbatim for every write', () => {
    it('scopes upsertTrackedShow and markManyWatched to the exact userId given to execute(), never something derived from the record/job', async () => {
      const deps = createDeps();
      const followedRow = buildRecordRow({
        id: 'record-followed',
        rowNumber: 1,
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      const watchedRow = buildRecordRow({ id: 'record-watched', rowNumber: 2 });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([followedRow, watchedRow]);
      const useCase = createUseCase(deps);

      const DISTINCT_USER_ID = 'user-distinct-42';
      await useCase.execute(JOB_ID, DISTINCT_USER_ID);

      expect(deps.watchWriter.upsertTrackedShow).toHaveBeenCalledWith(DISTINCT_USER_ID, DEFAULT_SHOW_ID, 'WATCHING');
      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledWith(DISTINCT_USER_ID, expect.any(Array));
    });
  });

  describe('DI tokens (application/ports)', () => {
    it('exposes a distinct, defined Symbol CLOCK token alongside the other five ports this use-case depends on', () => {
      const tokens = [SERIES_RESOLVER, EPISODE_LOCATOR, IMPORT_WATCH_WRITER, IMPORT_RECORD_REPOSITORY, IMPORT_JOB_REPOSITORY, CLOCK];

      tokens.forEach((token) => {
        expect(typeof token).toBe('symbol');
      });
      expect(new Set(tokens).size).toBe(tokens.length);
    });
  });
});
