import { describe, expect, it, jest } from '@jest/globals';

import { ImportJobNotFoundError } from '../../domain/errors.js';
import { mapTvTimeMovieToTrackStatus } from '../../domain/tvtime-movie-to-track-status.js';
import { mapTvTimeStatusToTrackStatus } from '../../domain/tvtime-status-to-track-status.js';
import { CLOCK, type ClockPort } from '../ports/clock.port.js';
import { EPISODE_LOCATOR, type EpisodeLocatorPort } from '../ports/episode-locator.port.js';
import { IMPORT_FAVORITE_WRITER, type ImportFavoriteWriterPort } from '../ports/import-favorite-writer.port.js';
// T-e3 (RED): neither of these two modules exists yet — see the NOTE block
// ahead of the "T-e3" describe blocks below. Same deliberate red-until-
// created pattern as every other new port import in this file
// (`ImportRatingWriterPort`, `MovieResolverPort`, ...).
import type { ImportListWriterPort } from '../ports/import-list-writer.port.js';
// T-e2 (RED): `../ports/import-rating-writer.port.ts` does not exist yet —
// see the NOTE block ahead of the "T-e2" describe blocks below. Same
// deliberate red-until-created pattern as every other new port import in
// this file (`ImportFavoriteWriterPort`, `MovieResolverPort`, ...).
import type { ImportRatingWriterPort } from '../ports/import-rating-writer.port.js';
import {
  IMPORT_JOB_REPOSITORY,
  type ImportJobRecord,
  type ImportJobRepositoryPort,
} from '../ports/import-job-repository.port.js';
import {
  IMPORT_RECORD_REPOSITORY,
  type ImportRecordRepositoryPort,
  type ImportRecordRow,
  type ImportRecordStatus,
} from '../ports/import-record-repository.port.js';
import { IMPORT_WATCH_WRITER, type ImportWatchWriterPort } from '../ports/import-watch-writer.port.js';
// T-e3 (RED): `../ports/list-item-resolver.port.ts` does not exist yet —
// same convention as `ImportListWriterPort` above.
import type { ListItemResolution, ListItemResolverPort } from '../ports/list-item-resolver.port.js';
import { MOVIE_RESOLVER, type MovieResolution, type MovieResolverPort } from '../ports/movie-resolver.port.js';
import { SERIES_RESOLVER, type SeriesResolution, type SeriesResolverPort } from '../ports/series-resolver.port.js';
import { ProcessImportJobUseCase, RESOLUTION_CHUNK_SIZE } from './process-import-job.use-case.js';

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

/**
 * ============================================================================
 * ADDENDUM — POST-REVIEW FIXES (T-c4 code review verdict: "GO merge / NO-GO
 * before T-d exposure" — 4 majors, fixed here before any HTTP trigger exists)
 * ============================================================================
 * `ProcessImportJobUseCase` and its spec ALREADY EXIST (see the NOTE block
 * above — that tranche is green). This addendum documents FOUR breaking
 * contract changes the review requires before T-d can safely call
 * `execute()` from a controller. All four are RED right now: the current
 * `process-import-job.use-case.ts` does not implement any of them, so the
 * new/changed assertions below fail until the green-phase developer adapts
 * it. Existing tests above this addendum are adapted in-place (mock
 * `createDeps()`/`buildRecordRow()` fixtures below) to keep passing under
 * the new contract — read this addendum FIRST if any of those look
 * unfamiliar (`jobRepository.findById`, `seriesResolverFactory`).
 *
 * ----------------------------------------------------------------------------
 * FIX 1 — flush-before-mark ordering (anti data-loss, MAJOR — fiabilité #1)
 * ----------------------------------------------------------------------------
 * TODAY'S BUG: `processWatchedEpisode` (process-import-job.use-case.ts
 * lines ~140-169) calls `updateStatus(record.id, 'RESOLVED', null)`
 * SYNCHRONOUSLY INSIDE the per-record loop, right after `bufferWatch`, while
 * the actual `EpisodeWatch` rows are only written ONCE, OUTSIDE the loop, by
 * `flushWatches` (lines ~199-205) — with NO transaction tying the two
 * together. If `markManyWatched` throws (DB error, connection drop,
 * constraint violation), every contributing `ImportRecord` has ALREADY been
 * flipped to `RESOLVED`, but not a single `EpisodeWatch` row exists. A retry
 * of `execute()` only re-reads `PENDING` records (`findByJobAndStatus(jobId,
 * 'PENDING')`) — these records are no longer `PENDING`, so they are silently
 * skipped forever. Data loss, no error surfaced to the user beyond the one
 * failed request.
 *
 * REQUIRED FIX: reorder so the WRITE happens before the BOOKKEEPING.
 *   - `WatchBucket` (currently `{ episodeId: string; watchedAt: Date }`)
 *     gains a third field: `recordIds: string[]` — every `ImportRecord.id`
 *     that contributed a row to this bucket (there can be more than one:
 *     see the existing dedup test, two records for the same
 *     show/season/episode collapse into one bucket).
 *   - `bufferWatch` (currently lines ~177-184) pushes the contributing
 *     `record.id` onto the bucket's `recordIds` array instead of the
 *     orchestrator eagerly calling `updateStatus`/incrementing
 *     `processedRecords` for that record right there.
 *   - `processWatchedEpisode` (lines ~140-169) must NO LONGER call
 *     `updateStatus(record.id, 'RESOLVED', null)` or increment
 *     `state.processedRecords` itself for the `episodeId !== null` branch —
 *     that bookkeeping moves into the (new) post-flush step below. The
 *     `episodeId === null` (`markUnresolved`) branch is untouched — it never
 *     buffers a watch, so there is nothing to defer.
 *   - `flushWatches` (lines ~199-205), AFTER a successful (awaited, not
 *     swallowed) `markManyWatched` call, iterates every bucket and, for each
 *     `recordId` in `bucket.recordIds`, calls
 *     `recordRepository.updateStatus(recordId, 'RESOLVED', null)` and
 *     increments `state.processedRecords` by 1 per recordId (NOT per
 *     bucket — a deduped bucket with 2 contributing records still yields 2
 *     `processedRecords` and 2 `updateStatus` calls, matching the existing
 *     "deduplicates two records..." test's expectation that BOTH
 *     `record-later` and `record-earlier` end up `RESOLVED`).
 *   - If `markManyWatched` REJECTS, do NOT catch it here — let it propagate
 *     out of `flushWatches`, out of `execute()`. No `updateStatus` call for
 *     any contributing record ever happens (they stay whatever they were —
 *     `PENDING`, since `processWatchedEpisode` no longer touches them
 *     eagerly), and `finalizeIfComplete` is never reached (it is the very
 *     next line after `await this.flushWatches(...)` in `execute()`), so the
 *     job stays `PROCESSING` — safe to retry via a later `execute()` call
 *     (T-e/T-f/T-g will wire the actual retry trigger; this tranche only
 *     needs the invariant to hold).
 *   - `followed-series` records (`processFollowedSeries`, lines ~119-138)
 *     are NOT touched by this fix — they already `upsertTrackedShow` then
 *     `updateStatus` synchronously per record, with no batching, so there is
 *     no ordering hazard there. A mixed pass (one followed-series record +
 *     one watched-episode record) must still mark the followed-series
 *     record `RESOLVED` even when the SAME pass's `markManyWatched` later
 *     rejects — see the dedicated test below.
 *
 * ----------------------------------------------------------------------------
 * FIX 2 — job ownership check (IDOR/BOLA, ADR-0009, MAJOR — sécurité #2)
 * ----------------------------------------------------------------------------
 * TODAY'S BUG: `execute(jobId, userId)` (lines ~59-77) never verifies the
 * job identified by `jobId` actually belongs to `userId` — it calls
 * `markProcessing(jobId, ...)` and reads/writes records for ANY `jobId`
 * string a caller supplies, regardless of ownership. Once T-d wires a
 * controller route around this use-case, any authenticated user could drive
 * another user's import job to completion (or churn its counters) just by
 * guessing/enumerating job ids — textbook BOLA (OWASP API1).
 *
 * REQUIRED FIX (mirrors `GetImportJobUseCase`, this module's own precedent —
 * see get-import-job.use-case.ts — and `assertOwnedTrackedItem` in
 * `tracking/application/assert-owned-tracked-item.ts`):
 *   - `ProcessImportJobDeps['jobRepository']` widens from
 *     `Pick<ImportJobRepositoryPort, 'markProcessing' | 'finalize'>` to
 *     `Pick<ImportJobRepositoryPort, 'findById' | 'markProcessing' | 'finalize'>`.
 *   - `execute()`'s FIRST statement (before `clock.now()`, before
 *     `markProcessing`, before `findByJobAndStatus`) becomes
 *     `const job = await this.deps.jobRepository.findById(jobId, userId);`.
 *     `findById`'s existing contract (import-job-repository.port.ts line 47,
 *     already used verbatim by `GetImportJobUseCase`) scopes the query by
 *     BOTH `jobId` AND `userId` and returns `null` for "doesn't exist" and
 *     "belongs to someone else" alike — this use-case does not need to
 *     re-check `job.userId` itself, just the `null` branch.
 *   - `if (job === null) { throw new ImportJobNotFoundError(); }` — same
 *     anti-enumeration error already defined in `domain/errors.ts`, byte-for
 *     -byte identical regardless of WHY the job wasn't found. Thrown BEFORE
 *     any other repository call — see the "no side effects" test below.
 *
 * ----------------------------------------------------------------------------
 * FIX 3 — idempotent/safe re-run guard (ADR-0010, MAJOR — fiabilité #1)
 * ----------------------------------------------------------------------------
 * TODAY'S BUG: nothing stops `execute()` from being called again on a job
 * that already reached a terminal state. Replaying it calls `markProcessing`
 * (harmless-ish) then, because `findByJobAndStatus(jobId, 'PENDING')` now
 * legitimately returns `[]` (every record was already resolved in the prior
 * run), `pendingRemaining` stays `0` and `finalizeIfComplete` unconditionally
 * calls `jobRepository.finalize(jobId, { processedRecords: 0,
 * unresolvedRecords: 0, ... })` — OVERWRITING the job's real, already-correct
 * totals with zero. A second accidental/racing trigger (double-click, retry
 * button, at-least-once queue redelivery) silently corrupts a completed
 * job's stats.
 *
 * REQUIRED FIX — GUARD CHOSEN (documented decision, not the only valid one):
 * an ALLOW-LIST on `job.status` (the SAME `job` fetched for FIX 2 — one
 * `findById` call serves both checks), not a block-list. Only `'PENDING'`
 * and `'PROCESSING'` are treated as "this job may still legitimately be
 * advanced by a call to execute()"; every other status in
 * `ImportJobRecord['status']` (`'COMPLETED' | 'COMPLETED_WITH_ERRORS' |
 * 'FAILED'` — see import-job-repository.port.ts lines 10, 38) short-circuits
 * `execute()` as a complete no-op: NO `markProcessing`, NO
 * `findByJobAndStatus`, NO `flushWatches`/`finalize` — nothing. This is
 * deliberately an allow-list rather than `status !== 'COMPLETED' &&
 * status !== 'COMPLETED_WITH_ERRORS'`: it also protects `FAILED` jobs (not
 * explicitly called out by the review, but the same "never silently
 * overwrite/advance a terminal job" reasoning applies — a `FAILED` job needs
 * an explicit, deliberate retry/reset pathway from a LATER tranche, not an
 * accidental `execute()` replay) without needing a fifth status to be added
 * to the block-list by hand later. Green-phase developer: place this check
 * immediately after the FIX 2 ownership check (same `job` value, no second
 * `findById` round-trip) and before `clock.now()`/`markProcessing`.
 *
 * A legitimately empty PENDING batch on a `PENDING`/`PROCESSING` job (e.g. a
 * fresh job whose file happened to contain zero parseable rows) is NOT
 * guarded against and SHOULD still call `finalize` with
 * `processedRecords: 0, unresolvedRecords: 0` — there are no prior counters
 * to protect in that case (the job was never finalized before, so `0` is the
 * truthful total). See the dedicated test below distinguishing this from
 * the COMPLETED-re-run case. NOTE (flagged, out of scope for this tranche,
 * same spirit as open-question §6 above): this use-case's `PassState`
 * counters are LOCAL to one `execute()` call and are never merged with a
 * job's previously-persisted `processedRecords`/`unresolvedRecords` — a job
 * resumed across TWO separate non-empty passes (pass 1 processes some
 * records but leaves others `PENDING` via a transient resolver error, pass 2
 * picks up only the still-`PENDING` remainder) would currently have pass
 * 2's `finalize` call report ONLY pass 2's counts, not the cumulative total
 * across both passes. That cross-pass accumulation gap is real but is a
 * separate, deeper concern than the 4 majors this addendum fixes — it is
 * flagged here, not silently ignored, and left for a later tranche.
 *
 * ----------------------------------------------------------------------------
 * FIX 4 — per-run series resolver scope (memoization leak, fiabilité/ressources)
 * ----------------------------------------------------------------------------
 * TODAY'S BUG: `import.module.ts` currently registers `ResolveSeriesUseCase`
 * as an ordinary Nest provider (default singleton scope) and injects THAT
 * SAME long-lived instance into `ProcessImportJobUseCase`'s `seriesResolver`
 * dependency (see import.module.ts lines ~83-89 and ~97-114). But
 * `ResolveSeriesUseCase`'s own `cache` field (resolve-series.use-case.ts
 * line 36, `private readonly cache = new Map<number, SeriesResolution>()`)
 * is an INSTANCE field, deliberately un-bounded, documented as "run-scoped"
 * in that class's own spec (see resolve-series.use-case.spec.ts's
 * "memoization within a single run" describe block) — but with a singleton
 * provider, "the run" is actually the ENTIRE NestJS process lifetime, not
 * one `execute()` call. Two consequences: (a) unbounded memory growth, one
 * entry per distinct `tvdbId` ever imported by ANY user for as long as the
 * process stays up; (b) STALE `unresolved` results survive forever — a show
 * that failed to resolve during user A's import in January (e.g. TMDB was
 * briefly down and the error was miscategorized, or the show simply wasn't
 * in TMDB's catalog yet) stays cached as `unresolved` for user B's import of
 * the exact same show in July, even though a fresh resolution would now
 * succeed.
 *
 * REQUIRED FIX — OPTION CHOSEN (documented decision): "cache per run", NOT
 * "stop memoizing at the singleton level". `ResolveSeriesUseCase` itself is
 * UNCHANGED (its per-instance memoization is correct and already fully
 * pinned down by its own spec) — the fix is entirely in how
 * `ProcessImportJobUseCase` OBTAINS an instance:
 *   - `ProcessImportJobDeps['seriesResolver']: SeriesResolverPort` is
 *     REPLACED (not added to) by
 *     `seriesResolverFactory: () => SeriesResolverPort`.
 *   - `execute()` calls `this.deps.seriesResolverFactory()` EXACTLY ONCE per
 *     invocation (e.g. right after the FIX 2/3 ownership+status guard,
 *     before the record loop) and uses the returned resolver for every
 *     `resolveByTvdbId` call made during that one pass. A resolver obtained
 *     by one `execute()` call is never reused by another.
 *   - WIRING IMPACT (import.module.ts — not part of this spec file, but
 *     required for the fix to be real): the `ProcessImportJobUseCase`
 *     factory provider must stop injecting the singleton
 *     `ResolveSeriesUseCase` instance and instead inject
 *     `ResolveMediaByExternalIdUseCase`/`GetOrSyncShowUseCase` directly
 *     (exactly what the CURRENT `ResolveSeriesUseCase` provider already
 *     injects, lines ~83-89) so it can build the closure:
 *     `seriesResolverFactory: () => new ResolveSeriesUseCase({
 *     resolveMediaByExternalId, getOrSyncShow })`. Whether the now-possibly-
 *     unused standalone `ResolveSeriesUseCase` Nest provider (lines ~82-89)
 *     is deleted or left registered for potential reuse elsewhere is the
 *     green-phase developer's call — grep the module for other injectors of
 *     `ResolveSeriesUseCase` first.
 *   - This is deliberately unit-testable WITHOUT booting Nest DI: the tests
 *     below mock `seriesResolverFactory` directly and assert the INVARIANT
 *     ("no resolution result survives from one `execute()` call to the
 *     next"), not any particular Nest `Scope` decorator.
 * ============================================================================
 */

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — T-d4 "Orchestrateur : brancher films
 * + favoris" (integration point of tranches T-d1/T-d2/T-d3 into T-c4's loop)
 * ============================================================================
 * Everything above this block (the two earlier NOTE/ADDENDUM comments) is the
 * ALREADY-GREEN T-c4 contract. This block documents ONLY the delta this
 * tranche adds. Every test below this point is RED right now: it will not
 * even type-check until `ProcessImportJobDeps`, `dispatchItem` and the two
 * new `process*` methods described here exist. Do NOT touch any assertion
 * above this block except the two explicitly called out in "ADAPTED EXISTING
 * TESTS" below — those adaptations are required because the SCOPE of
 * `user_tv_show_data.csv` genuinely changes (it moves from "out of scope for
 * T-c" to "in scope, dispatched as `favorited-series`, T-d").
 *
 * ----------------------------------------------------------------------------
 * 1. FINAL SHAPE OF `ProcessImportJobDeps`
 * ----------------------------------------------------------------------------
 *   export interface ProcessImportJobDeps {
 *     jobRepository: Pick<ImportJobRepositoryPort, 'findById' | 'markProcessing' | 'finalize'>;
 *     recordRepository: Pick<ImportRecordRepositoryPort, 'findByJobAndStatus' | 'updateStatus'>;
 *     seriesResolverFactory: () => SeriesResolverPort;
 *     movieResolverFactory: () => MovieResolverPort;               // NEW
 *     episodeLocator: EpisodeLocatorPort;
 *     watchWriter: Pick<ImportWatchWriterPort, 'markManyWatched' | 'upsertTrackedShow' | 'upsertTrackedMovie'>; // widened
 *     favoriteWriter: ImportFavoriteWriterPort;                    // NEW
 *     clock: ClockPort;
 *   }
 * `movieResolverFactory` mirrors `seriesResolverFactory` EXACTLY (FIX 4's
 * "cache per run" reasoning applies identically to `ResolveMovieUseCase`'s
 * own per-instance memoization — see resolve-movie.use-case.spec.ts §4): call
 * it EXACTLY ONCE per `execute()` invocation, right alongside the existing
 * `seriesResolverFactory()` call, before the record loop. `ImportWatchWriterPort`
 * ALREADY HAS `upsertTrackedMovie(userId, movieId, status)` on its full
 * interface (confirmed in import-watch-writer.port.ts, T-d3) — only the
 * `Pick<...>` in `ProcessImportJobDeps` needed widening to expose it here.
 * `ImportFavoriteWriterPort` (`upsertFavoriteShow(userId, showId)`,
 * import-favorite-writer.port.ts, T-d3) is taken WHOLE (single method, no
 * `Pick` needed).
 *
 * ----------------------------------------------------------------------------
 * 2. NEW DISPATCH — `processRecord`'s fileTag gate widens from a single
 *    `=== V2_CONSOLIDATED_FILE_NAME` check to a three-way dispatch:
 * ----------------------------------------------------------------------------
 *   - `fileTag === V2_CONSOLIDATED_FILE_NAME` ('tracking-prod-records-v2.csv')
 *     → `parseTrackingV2Row(...)` (UNCHANGED — this is the T-c behavior, do
 *     not touch it).
 *   - `fileTag === <legacy movie file name>` ('tracking-prod-records.csv' —
 *     currently the PRIVATE, unexported `LEGACY_FILE_NAME` const in
 *     `domain/parsing/source-format.ts`; export it, or export a fresh
 *     dedicated constant, your call, but stop re-declaring the literal a
 *     fourth time — it already appears in `source-format.ts`,
 *     `zip-archive.reader.ts`, and now here in the test fixtures)
 *     → `parseMovieRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns })`
 *     (pure domain function, T-d1, NOT mocked — same pattern as
 *     `parseTrackingV2Row`).
 *   - `fileTag === <user_tv_show_data file name>` ('user_tv_show_data.csv' —
 *     currently only an inline literal, appears in `zip-archive.reader.ts`'s
 *     whitelist; consider exporting a `USER_TV_SHOW_DATA_FILE_NAME` const
 *     from `source-format.ts` alongside `V2_CONSOLIDATED_FILE_NAME` for the
 *     same "don't re-declare a fourth time" reason)
 *     → `parseUserTvShowDataRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns })`
 *     (pure domain function, T-d1, NOT mocked).
 *   - Any OTHER fileTag (ratings, lists, notes — still genuinely out of scope
 *     for T-d, reserved for T-e/T-f) → UNCHANGED R5 behavior: leave the
 *     record untouched, `pendingRemaining += 1`, no `updateStatus` call. The
 *     spec below uses a placeholder tag `STILL_OUT_OF_SCOPE_TAG` for this —
 *     it is NOT a confirmed real TV Time export filename (no ratings/lists
 *     CSV name has been pinned down against a real export yet), it only
 *     needs to differ from the three now-handled tags.
 *
 * `dispatchItem`'s `switch (item.kind)` gains two new cases, `'watched-movie'`
 * and `'favorited-series'`, alongside the five existing ones
 * (`invalid`/`ignored`/`unknown`/`followed-series`/`watched-episode`) — see
 * §3/§4 below for their bodies. The `switch` is exhaustive over `ImportItem`
 * (7 variants total after T-d1 added `watched-movie`/`favorited-series` to
 * the union) — TypeScript enforces this at compile time with NO `default`
 * case needed for exhaustiveness checking. Add one anyway:
 *   `default: return assertNever(item);`
 * — a defensive-only runtime guard (see `domain/assert-never.ts`, T-d1,
 * currently unused in production code anywhere in this module). Rationale:
 * `record.rawPayload` is stored as JSON (Prisma `Json` column) and read back
 * as `unknown`, narrowed only by the structural `isTrackingV2Payload` check —
 * a future schema drift, a manually-edited DB row, or a payload written by a
 * FUTURE parser version this code doesn't know about yet could in principle
 * produce an `item.kind` value outside the 7 known literals despite the
 * type-checker's confidence. `assertNever` turns that into a loud, immediate
 * `throw` instead of a silent fallthrough (InitialPrompt.md §5
 * "robustesse" — never silently swallow an unrecognized shape). THIS IS NOT
 * SEPARATELY UNIT-TESTED HERE: forging an `ImportItem` with an invalid `kind`
 * requires an `as` cast that defeats the exhaustiveness check this note just
 * described, and `dispatchItem` is a private method not exported for direct
 * invocation — there is no type-safe way to reach the `default` branch from
 * this spec's public surface (`execute()`), since every code path that
 * produces an `ImportItem` goes through the four exhaustive, well-tested
 * parsers (`parseTrackingV2Row`/`parseMovieRow`/`parseUserTvShowDataRow`).
 * Green-phase developer: implement the `assertNever` call anyway — it is
 * cheap, correct defensive coding, and its OWN unit behavior (throws with a
 * message containing the offending value) is already fully pinned down by
 * `domain/assert-never.spec.ts`; this file only requires the switch to
 * dispatch to it in the `default` position.
 *
 * ----------------------------------------------------------------------------
 * 3. `processWatchedMovie` — mirrors `processFollowedSeries` structurally
 * ----------------------------------------------------------------------------
 *   `resolution = await this.deps.movieResolverFactory-obtained-resolver
 *     .resolveByTitle(item.movieName, item.releaseYear)`
 *   (the resolver instance is obtained ONCE in `execute()`, same object used
 *   for every `watched-movie` item in the pass — exactly like
 *   `seriesResolver`).
 *   - `'transient'` → no `updateStatus` call, `pendingRemaining += 1`. NOT
 *     batched/buffered — there is no movie equivalent of `bufferWatch`.
 *   - `'unresolved'` → `updateStatus(record.id, 'UNRESOLVED', resolution.reason)`;
 *     `unresolvedRecords += 1`. `upsertTrackedMovie` NOT called.
 *   - `'resolved'` → `await watchWriter.upsertTrackedMovie(userId,
 *     resolution.movieId, mapTvTimeMovieToTrackStatus(item.watchCount))`;
 *     `updateStatus(record.id, 'RESOLVED', null)`; `processedRecords += 1`.
 *     THIS PATH IS **NOT BATCHED** (ADR-0010 batching only applies to the
 *     `EpisodeWatch` bulk-insert path — `upsertTrackedMovie` is already an
 *     idempotent per-row UPSERT at the repository level, T-d3, so per-record
 *     synchronous writes carry no data-loss risk analogous to FIX 1's
 *     `EpisodeWatch` bug: a partial failure mid-pass simply leaves the
 *     un-upserted records `PENDING` for a safe retry, and every
 *     ALREADY-upserted movie is genuinely already correct in the DB — see
 *     the dedicated "flush-before-mark still holds with movies in the mix"
 *     test below, which pins down this exact "movies stay RESOLVED even when
 *     a LATER watched-episode flush in the same pass rejects" behavior,
 *     deliberately asymmetric with `followed-series`'s pre-existing identical
 *     behavior from FIX 1).
 *
 * ----------------------------------------------------------------------------
 * 4. `processFavoritedSeries` — reuses the SAME `seriesResolver` as
 *    `processFollowedSeries`/`processWatchedEpisode` (decision, not a new
 *    resolver/factory)
 * ----------------------------------------------------------------------------
 *   `resolution = await seriesResolver.resolveByTvdbId(item.showTvdbId)`
 *   (the exact same `seriesResolver` parameter already threaded through
 *   `dispatchItem` → `processFollowedSeries`/`processWatchedEpisode` — thread
 *   it into `processFavoritedSeries` too; do NOT call `seriesResolverFactory()`
 *   a second time for favorited-series items. This is what makes the
 *   "cross-kind memoization" test below meaningful: a `favorited-series` item
 *   and a `followed-series`/`watched-episode` item referencing the SAME
 *   `showTvdbId` in the SAME pass must hit the SAME resolver instance, so
 *   that instance's own internal memoization — a property of the REAL
 *   `ResolveSeriesUseCase`, simulated in this spec's dedicated test via a
 *   hand-rolled memoizing mock, since the ordinary `seriesResolver` mock used
 *   everywhere else in this file has no memoization of its own — only
 *   attempts the underlying resolution once).
 *   - `'transient'` → no `updateStatus` call, `pendingRemaining += 1`.
 *   - `'unresolved'` → `updateStatus(record.id, 'UNRESOLVED', resolution.reason)`;
 *     `unresolvedRecords += 1`. `upsertFavoriteShow` NOT called.
 *   - `'resolved'` → `await favoriteWriter.upsertFavoriteShow(userId,
 *     resolution.showId)`; `updateStatus(record.id, 'RESOLVED', null)`;
 *     `processedRecords += 1`. Also NOT batched — a single-method port, per-
 *     record upsert, no analogous FIX-1-style hazard.
 *
 * ----------------------------------------------------------------------------
 * 5. ADAPTED EXISTING TESTS (both required by the widened scope, not new bugs)
 * ----------------------------------------------------------------------------
 *   - The module-level `OUT_OF_SCOPE_TAG` constant (previously
 *     `'user_tv_show_data.csv'`) is RENAMED to `STILL_OUT_OF_SCOPE_TAG` and
 *     repointed to a placeholder ratings/lists tag, because
 *     `user_tv_show_data.csv` is no longer out of scope as of this tranche —
 *     it is now actively dispatched as `favorited-series`. The
 *     "never finalizes when a non-tracking-v2 record remains PENDING" test
 *     (§ finalization & counters) is updated in place to use the new
 *     constant; its assertions are otherwise unchanged (R5's rule that ANY
 *     leftover PENDING record withholds `finalize` still holds — it just
 *     now takes a genuinely-still-unhandled fileTag to demonstrate it).
 *   - `createDeps()`/`createUseCase()` are extended, not replaced: every
 *     PRE-EXISTING test in this file that never touches movies/favorites
 *     continues to pass unmodified, because the new `movieResolverFactory`/
 *     `favoriteWriter` mocks default to harmless, unexercised stand-ins (no
 *     PENDING record in those tests ever has a movie/favorite fileTag, so
 *     the new collaborators are simply never called).
 *
 * ----------------------------------------------------------------------------
 * 6. DI WIRING (import.module.ts — NOT part of this spec file, but required
 *    for the fix to be real; noted here per T-d4's own scope)
 * ----------------------------------------------------------------------------
 *   - `movieResolverFactory: () => MovieResolverPort` — mirrors the
 *     `seriesResolverFactory` factory-provider shape already used for
 *     `SERIES_RESOLVER`/`ResolveSeriesUseCase` (FIX 4): inject
 *     `ResolveMediaByTitleUseCase` + `GetMovieDetailsUseCase` (both already
 *     exported by `CatalogModule`, confirmed in resolve-movie.use-case.spec.ts)
 *     directly into the `ProcessImportJobUseCase` provider factory and build
 *     `() => new ResolveMovieUseCase({ resolveMediaByTitle, getMovieDetails })`
 *     inside the closure — NOT a long-lived singleton `ResolveMovieUseCase`
 *     instance (same per-run memoization-leak reasoning as FIX 4).
 *   - `favoriteWriter: ImportFavoriteWriterPort` — register/reuse
 *     `PrismaImportFavoriteWriterRepository` (T-d3, `IMPORT_FAVORITE_WRITER`
 *     token) as an ordinary singleton provider (unlike the resolvers, it has
 *     no per-run memoization state, so singleton scope is fine — same as the
 *     existing `watchWriter`/`IMPORT_WATCH_WRITER` wiring) and inject it into
 *     the `ProcessImportJobUseCase` provider factory.
 *   - `watchWriter` — no new provider needed, `PrismaImportWatchWriterRepository`
 *     already implements the widened `ImportWatchWriterPort` (T-d3 already
 *     added `upsertTrackedMovie` there); only the `Pick<...>` type in
 *     `ProcessImportJobDeps` needed widening.
 * ============================================================================
 */

const JOB_ID = 'import-job-1';
const USER_ID = 'user-1';
const TRACKING_V2_TAG = 'tracking-prod-records-v2.csv';
const MOVIE_TAG = 'tracking-prod-records.csv';
const FAVORITE_TAG = 'user_tv_show_data.csv';
/**
 * T-e2 — the two real TV Time GDPR-export ratings files (confirmed exact
 * literals, copied verbatim from `RELEVANT_FILE_NAMES` in
 * `infrastructure/zip-archive.reader.ts` — do not retype either from
 * memory). See the dedicated "T-e2 — dispatch: rated-movie / rated-episode
 * items" describe block below for the full contract these constants back.
 */
const RATINGS_MOVIE_TAG = 'ratings-live-votes.csv';
const RATINGS_EPISODE_TAG = 'ratings-3-prod-episode_votes.csv';
/**
 * T-e3 — the real TV Time GDPR-export lists file (confirmed exact literal,
 * copied verbatim from `LISTS_FILE_NAME` in
 * `../../domain/parsing/source-format.ts` — do not retype from memory).
 * RENAMED from the former `STILL_OUT_OF_SCOPE_TAG` (which pointed at this
 * exact same literal): lists move IN scope this tranche (dispatched as
 * `list-collection` via `parseListsRow`), same rename discipline T-d4
 * applied to this constant for favorites, then T-e2 for ratings — see the
 * dedicated "T-e3 — dispatch: list-collection items" describe block below
 * for the full contract this constant backs. `FUTURE_UNKNOWN_TAG` below now
 * carries the generic "leave an unhandled fileTag PENDING" R5 assertions
 * this constant previously backed (there is no other REAL, confirmed TV
 * Time filename left out of scope after this tranche — T-f/T-g are report/
 * progression/UI concerns, not new fileTag families).
 */
const LISTS_TAG = 'lists-prod-lists.csv';

/**
 * T-e0 — the three GDPR-export files confirmed complementary/metadata-only
 * for M1 (see `RELEVANT_FILE_NAMES` in `infrastructure/zip-archive.reader.ts`,
 * where these three exact literals are ALREADY whitelisted for extraction —
 * they DO reach `ImportRecord` rows via `readRelevantRows`, they are just
 * never resolved into any tracked-item write in M1). See the dedicated
 * "T-e0 — complementary metadata files" describe block below for the full
 * contract these constants back.
 */
const FOLLOWED_TV_SHOW_TAG = 'followed_tv_show.csv';
const SHOW_SEEN_EPISODE_LATEST_TAG = 'show_seen_episode_latest.csv';
const FOLLOWED_TV_SHOW_SOURCE_TAG = 'followed_tv_show_source.csv';
/**
 * Deliberately NOT one of the 9 filenames whitelisted by
 * `RELEVANT_FILE_NAMES` in `zip-archive.reader.ts` — this simulates a
 * fileTag genuinely unknown to the whole pipeline (as opposed to
 * `STILL_OUT_OF_SCOPE_TAG`/`FOLLOWED_TV_SHOW_TAG`/etc., which ARE
 * whitelisted extraction-side, only some of them handled dispatch-side as
 * of this tranche). Used by the T-e0 non-regression test below to pin down
 * that an unrecognized fileTag still falls into the `default` branch
 * (PENDING, `pendingRemaining += 1`) and must NEVER be silently
 * reclassified as IGNORED — only the three named complementary files above
 * get that treatment.
 */
const FUTURE_UNKNOWN_TAG = 'some-future-file.csv';

const NOW_ISO = '2026-07-09T10:00:00.000Z';

const DEFAULT_SHOW_TVDB_ID = 111;
const DEFAULT_SHOW_ID = 'catalog-show-1';
const DEFAULT_SHOW_TMDB_ID = 222;
const DEFAULT_EPISODE_ID = 'catalog-episode-1';
const DEFAULT_MOVIE_TITLE = 'Dune';
const DEFAULT_MOVIE_YEAR = 2021;
const DEFAULT_MOVIE_ID = 'catalog-movie-1';
const DEFAULT_MOVIE_TMDB_ID = 438631;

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

function movieColumns(overrides: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    movie_name: DEFAULT_MOVIE_TITLE,
    uuid: 'movie-uuid-dune-2021',
    watch_count: '1',
    rewatch_count: '0',
    type: 'follow',
    runtime: '155',
    release_date: `${DEFAULT_MOVIE_YEAR}-01-15`,
    country: 'US',
    created_at: '2020-01-01 10:00:00',
    updated_at: '2020-01-01 10:00:00',
    ...overrides,
  };
}

function favoriteColumns(overrides: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    user_id: '99999999',
    tv_show_id: String(DEFAULT_SHOW_TVDB_ID),
    tv_show_name: 'Breaking Bad',
    is_followed: '0',
    is_favorited: '1',
    nb_episodes_seen: '0',
    ...overrides,
  };
}

/** Mirrors `resolve-movie.use-case.spec.ts`'s recommended cache key shape (title + an explicit null token for year). */
function movieResolutionKey(title: string, year: number | null): string {
  return `${title}::${year === null ? 'null' : String(year)}`;
}

/**
 * T-e2 — `ratings-live-votes.csv` columns (docs/import-schema.md, confirmed
 * against a real export): `uuid, episode_id, movie_name, user_id, vote_key`.
 * NO release-year column — this is why `resolveByTitle` must be called with
 * an explicit `null` year for every `rated-movie` item (see the dedicated
 * test below).
 */
function ratingMovieColumns(overrides: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    uuid: 'rating-uuid-1',
    episode_id: '',
    movie_name: DEFAULT_MOVIE_TITLE,
    user_id: '99999999',
    vote_key: 'rating-uuid-1-99999999-8',
    ...overrides,
  };
}

/**
 * T-e2 — `ratings-3-prod-episode_votes.csv` columns (docs/import-schema.md,
 * confirmed against a real export): `episode_id, vote_key, series_name,
 * season_number, episode_number, user_id`. NO show-TVDB-id column at all —
 * this is why every `rated-episode` item is unconditionally UNRESOLVED in
 * M1 (see the dedicated describe block below).
 */
function ratingEpisodeColumns(overrides: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    episode_id: '999',
    vote_key: 'rating-uuid-2-99999999-6',
    series_name: 'Breaking Bad',
    season_number: '2',
    episode_number: '5',
    user_id: '99999999',
    ...overrides,
  };
}

/**
 * T-e3 — real-shaped TVDB ids reused from the sample fixture referenced by
 * `lists.parser.spec.ts` (`docs/import-schema.md` §3.9's anonymized-in-place
 * `lists-prod-lists.csv` sample: 79175 is a real "series" id, 132598 a real
 * "movie" id under `/banners/.../movies/132598/...`).
 */
const DEFAULT_LIST_SHOW_TVDB_ID = 79175;
const DEFAULT_LIST_MOVIE_TVDB_ID = 132598;
const UNCONFIGURED_LIST_TVDB_ID = 999999;
const DEFAULT_LIST_NAME = 'Favorite Movies';

function tvdbArtworkUrl(kind: 'series' | 'movies', tvdbId: number): string {
  return `https://artworks.thetvdb.com/banners/${kind}/${tvdbId}/backgrounds/${tvdbId}.jpg`;
}

/**
 * T-e3 — `lists-prod-lists.csv` Path A ("collection" meta-row) columns
 * (docs/import-schema.md §3.9, `lists.parser.ts`'s own dual-path contract —
 * NOT re-derived here, the REAL `parseListsRow` parses these columns, same
 * "pure domain function, not mocked" discipline as `parseMovieRow`/
 * `parseTrackingV2Row`/`parseMovieRatingRow`). `artworkUrls` are joined
 * space-separated inside the Go-map-array `fanart:[...]` bracket — one
 * `list-collection` ImportItem, ONE named list, with one `ListItem` per
 * artwork URL (via `extractTvdbRefFromArtworkUrl`, `/series/` -> show,
 * `/movies/` -> movie).
 */
function listsCollectionColumns(
  listName: string,
  artworkUrls: string[],
  overrides: Partial<Record<string, string>> = {},
): Record<string, string> {
  return {
    lists: `[map[name:${listName} fanart:[${artworkUrls.join(' ')}]]]`,
    user_id: '61668359',
    ...overrides,
  };
}

/** Same Path A shape as `listsCollectionColumns`, but with TWO named lists in one row's `lists` column. */
function listsTwoCollectionsColumns(
  listA: { name: string; artworkUrls: string[] },
  listB: { name: string; artworkUrls: string[] },
): Record<string, string> {
  return {
    lists: `[map[name:${listA.name} fanart:[${listA.artworkUrls.join(' ')}]] map[name:${listB.name} fanart:[${listB.artworkUrls.join(' ')}]]]`,
    user_id: '61668359',
  };
}

function buildRecordRow(overrides: Partial<ImportRecordRow> = {}): ImportRecordRow {
  return {
    id: 'record-1',
    rowNumber: 1,
    rawPayload: { fileTag: TRACKING_V2_TAG, columns: watchEpisodeColumns() },
    createdAt: NOW_ISO,
    resolutionNote: null,
    ...overrides,
  };
}

/**
 * Default status is `'PENDING'` — the retryable/legitimate state assumed by
 * every pre-existing test in this file (FIX 2/FIX 3's `findById` guard must
 * let a `PENDING` job owned by `USER_ID` through unchanged). Individual FIX
 * 2/FIX 3 tests override `status`/`userId`/counters as needed.
 */
function buildJobRecord(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: JOB_ID,
    userId: USER_ID,
    status: 'PENDING',
    sourceFormat: 'v2-consolidated',
    fileName: 'tvtime-export.zip',
    fileChecksum: 'sha256-checksum-abc123',
    totalRecords: 1,
    processedRecords: 0,
    unresolvedRecords: 0,
    startedAt: null,
    completedAt: null,
    createdAt: NOW_ISO,
    ...overrides,
  };
}

/**
 * T-f4 — builds `count` distinct followed-series `ImportRecordRow`s, ids
 * `${idPrefix}-${startIndex}` .. `${idPrefix}-${startIndex + count - 1}`.
 * followed-series is the cheapest resolvable dispatch kind in this file (one
 * resolver call + one unbatched upsert, no per-item buffering) — ideal filler
 * for chunk-boundary tests that need `RESOLUTION_CHUNK_SIZE`-sized pages
 * without dragging in batching/dedup concerns that belong to
 * `buildWatchedEpisodeRows` below instead.
 */
function buildFollowedSeriesRows(count: number, startIndex: number, idPrefix: string): ImportRecordRow[] {
  return Array.from({ length: count }, (_, offset) => {
    const index = startIndex + offset;
    return buildRecordRow({
      id: `${idPrefix}-${index}`,
      rowNumber: index,
      rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
    });
  });
}

/**
 * T-f4 — builds `count` distinct watched-episode `ImportRecordRow`s, all for
 * `DEFAULT_SHOW_TVDB_ID`/season 1, with a distinct `episode_number` per row
 * (`startIndex` .. `startIndex + count - 1`) so they do NOT dedup into a
 * single watch bucket (`bufferWatch`'s key is `showTvdbId:season:episode`).
 * Relies on `createDeps()`'s `episodeLocator` mock default fallback
 * (`DEFAULT_EPISODE_ID` for any (showTmdbId, season, episode) combo not
 * explicitly seeded into `episodeIds`) — every row here resolves without any
 * per-test `deps.episodeIds.set(...)` bookkeeping. Used by the T-f4
 * flush-per-chunk tests, which need `RESOLUTION_CHUNK_SIZE`-sized batches of
 * genuinely-batchable (markManyWatched) records.
 */
function buildWatchedEpisodeRows(count: number, startIndex: number, idPrefix: string): ImportRecordRow[] {
  return Array.from({ length: count }, (_, offset) => {
    const index = startIndex + offset;
    return buildRecordRow({
      id: `${idPrefix}-${index}`,
      rowNumber: index,
      rawPayload: {
        fileTag: TRACKING_V2_TAG,
        columns: watchEpisodeColumns({ season_number: '1', episode_number: String(index) }),
      },
    });
  });
}

function createDeps() {
  // T-f4: tracks the LATEST status written for each recordId via
  // recordRepository.updateStatus below, so jobRepository.refreshCounters can
  // compute {processedRecords, unresolvedRecords} the same way the REAL
  // Prisma-backed `refreshCounters` does (COUNT of RESOLVED / UNRESOLVED rows
  // for the job — PENDING and IGNORED excluded from both counts, matching
  // import-job-repository.port.ts's own doc comment on `refreshCounters`).
  // This dynamic computation — not a static `{processedRecords:0,
  // unresolvedRecords:0}` default — is what keeps EVERY PRE-EXISTING
  // `finalize` assertion in this file passing unmodified even though
  // `finalizeIfComplete` now sources its counters from `refreshCounters`
  // instead of from `PassState` (see the T-f4 NOTE block near the end of
  // this file, §6, for the full rationale). Individual T-f4 tests override
  // `jobRepository.refreshCounters`'s return value directly (via
  // `mockResolvedValueOnce`/`mockResolvedValue`) whenever they need to prove
  // `finalizeIfComplete` actually uses THIS call's result rather than
  // recomputing something itself.
  const recordStatuses = new Map<string, ImportRecordStatus>();

  const seriesResolutions = new Map<number, SeriesResolution>();
  seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, {
    outcome: 'resolved',
    showId: DEFAULT_SHOW_ID,
    showTmdbId: DEFAULT_SHOW_TMDB_ID,
  });

  const episodeIds = new Map<string, string | null>();
  episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 2, 5), DEFAULT_EPISODE_ID);

  const jobRepository = {
    // FIX 2/FIX 3: defaults to a job OWNED by USER_ID in the retryable
    // 'PENDING' status, so every pre-existing test below (which never
    // overrides findById) keeps exercising the normal processing flow.
    findById: jest.fn<ImportJobRepositoryPort['findById']>((_jobId: string, _userId: string) =>
      Promise.resolve(buildJobRecord()),
    ),
    // T-f1 (RED): `ImportJobRepositoryPort.markProcessing` widens from
    // `Promise<void>` to `Promise<boolean>` (conditional `updateMany` —
    // `true` only when the job was PENDING and actually transitioned). The
    // use-case's own call site discards the return value (fire-and-forget),
    // so `true` here is just "the guard let this test's run through" — it
    // has no bearing on any assertion in this file. Once the Green-phase
    // developer widens the port, this mock's resolved value must satisfy the
    // new `Promise<boolean>` return type (`Promise.resolve()` no longer
    // type-checks against it).
    markProcessing: jest.fn<ImportJobRepositoryPort['markProcessing']>((_jobId: string, _startedAt: string) =>
      Promise.resolve(true),
    ),
    finalize: jest.fn<ImportJobRepositoryPort['finalize']>((_jobId, _input) => Promise.resolve()),
    // T-f4 (RED): new member of `ImportJobRepositoryPort` this use-case now
    // depends on (see `ProcessImportJobDeps['jobRepository']`'s `Pick` in the
    // T-f4 NOTE block below — it widens to include `'refreshCounters'`).
    // Dynamic default: recomputes from `recordStatuses` above on every call,
    // so it always reflects exactly what `recordRepository.updateStatus` has
    // recorded so far in THIS test — see the comment on `recordStatuses`
    // above for why.
    refreshCounters: jest.fn<ImportJobRepositoryPort['refreshCounters']>((_jobId: string) => {
      let processedRecords = 0;
      let unresolvedRecords = 0;
      for (const status of recordStatuses.values()) {
        if (status === 'RESOLVED') {
          processedRecords += 1;
        } else if (status === 'UNRESOLVED') {
          unresolvedRecords += 1;
        }
      }
      return Promise.resolve({ processedRecords, unresolvedRecords });
    }),
  };

  const recordRepository = {
    // T-f4 (RED): third `options` parameter (`{ afterId?, take }`) is new —
    // the default here still resolves `[]` regardless of `options`, matching
    // every pre-T-f4 test's expectation of an empty PENDING batch by default.
    findByJobAndStatus: jest.fn<ImportRecordRepositoryPort['findByJobAndStatus']>((_jobId, _status, _options) =>
      Promise.resolve([]),
    ),
    updateStatus: jest.fn<ImportRecordRepositoryPort['updateStatus']>((recordId, status, _note) => {
      // T-f4: side effect feeds `recordStatuses` (see above), which
      // `jobRepository.refreshCounters`'s dynamic default reads from.
      recordStatuses.set(recordId, status);
      return Promise.resolve();
    }),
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

  // FIX 4: `seriesResolverFactory` is what ProcessImportJobUseCaseDeps now
  // requires (see the ADDENDUM note). By default it always returns the SAME
  // `seriesResolver` mock object, so every pre-existing assertion against
  // `deps.seriesResolver.resolveByTvdbId` keeps working unchanged. Only the
  // dedicated "per-run series resolver scope" tests below override this
  // mock's return value per call to prove the orchestrator asks for (and
  // uses) a fresh resolver on every `execute()`.
  const seriesResolverFactory = jest.fn<() => SeriesResolverPort>(() => seriesResolver);

  const movieResolutions = new Map<string, MovieResolution>();
  movieResolutions.set(movieResolutionKey(DEFAULT_MOVIE_TITLE, DEFAULT_MOVIE_YEAR), {
    outcome: 'resolved',
    movieId: DEFAULT_MOVIE_ID,
    movieTmdbId: DEFAULT_MOVIE_TMDB_ID,
  });
  // T-e2: `ratings-live-votes.csv` carries no release year at all, so every
  // rated-movie resolution attempt uses an explicit `null` year — a SEPARATE
  // cache entry from the `DEFAULT_MOVIE_YEAR` one above (movieResolutionKey
  // discriminates on year), configured here so the T-e2 dispatch tests below
  // resolve successfully by default without each test re-seeding it.
  movieResolutions.set(movieResolutionKey(DEFAULT_MOVIE_TITLE, null), {
    outcome: 'resolved',
    movieId: DEFAULT_MOVIE_ID,
    movieTmdbId: DEFAULT_MOVIE_TMDB_ID,
  });

  const movieResolver = {
    resolveByTitle: jest.fn<MovieResolverPort['resolveByTitle']>((title: string, year: number | null) =>
      Promise.resolve(
        movieResolutions.get(movieResolutionKey(title, year)) ?? {
          outcome: 'unresolved',
          reason: `No configured resolution for movie "${title}" (${year ?? 'no year'}) in this test.`,
        },
      ),
    ),
  };

  // T-d4 mirror of FIX 4's seriesResolverFactory: per-run factory, defaults
  // to always returning the SAME movieResolver mock so pre-existing
  // (T-c-era) tests that never touch movies stay unaffected.
  const movieResolverFactory = jest.fn<() => MovieResolverPort>(() => movieResolver);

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
    // T-d4: widened Pick<ImportWatchWriterPort, ...> gains upsertTrackedMovie.
    upsertTrackedMovie: jest.fn<ImportWatchWriterPort['upsertTrackedMovie']>((_userId, _movieId, _status) =>
      Promise.resolve(),
    ),
  };

  // T-d4: new ProcessImportJobDeps member, single-method port.
  const favoriteWriter = {
    upsertFavoriteShow: jest.fn<ImportFavoriteWriterPort['upsertFavoriteShow']>((_userId, _showId) =>
      Promise.resolve(),
    ),
  };

  // T-e2: new ProcessImportJobDeps member, single-method port — mirrors
  // `favoriteWriter` exactly (no per-run memoization state, singleton-safe,
  // no factory needed).
  const ratingWriter = {
    upsertMovieRating: jest.fn<ImportRatingWriterPort['upsertMovieRating']>((_userId, _movieId, _score) =>
      Promise.resolve(),
    ),
  };

  // T-e3: mirrors `seriesResolutions`/`movieResolutions` above — a plain
  // Map the test can pre-seed/override per tvdbId. Unlike `seriesResolver`/
  // `movieResolver`, this mock deliberately does NOT itself memoize calls
  // (same "dumb lookup" style as the other two resolver mocks in this file):
  // per-tvdbId memoization is `ResolveListItemUseCase`'s OWN responsibility
  // (see resolve-list-item.use-case.spec.ts's dedicated memoization tests),
  // not something `ProcessImportJobUseCase` needs to re-implement — this
  // file only needs to prove it obtains ONE resolver instance per
  // `execute()` call (see the "T-e3 — per-run list-item resolver scope"
  // describe block below), which is what makes that real memoization
  // effective end-to-end in production.
  const listItemResolutions = new Map<number, ListItemResolution>();
  listItemResolutions.set(DEFAULT_LIST_SHOW_TVDB_ID, {
    outcome: 'resolved',
    mediaType: 'show',
    targetId: DEFAULT_SHOW_ID,
    tmdbId: 1396,
  });
  listItemResolutions.set(DEFAULT_LIST_MOVIE_TVDB_ID, {
    outcome: 'resolved',
    mediaType: 'movie',
    targetId: DEFAULT_MOVIE_ID,
    tmdbId: 438631,
  });

  const listItemResolver = {
    resolveByTvdbId: jest.fn<ListItemResolverPort['resolveByTvdbId']>((tvdbId: number) =>
      Promise.resolve(
        listItemResolutions.get(tvdbId) ?? {
          outcome: 'unresolved',
          reason: `No configured list-item resolution for TVDB id ${tvdbId} in this test.`,
        },
      ),
    ),
  };

  // T-e3 mirror of FIX 4 / T-d4's seriesResolverFactory/movieResolverFactory:
  // per-run factory, defaults to always returning the SAME listItemResolver
  // mock so tests that never touch lists stay unaffected.
  const listItemResolverFactory = jest.fn<() => ListItemResolverPort>(() => listItemResolver);

  // T-e3: new ProcessImportJobDeps member. `findOrCreateListByName` defaults
  // to a deterministic, name-derived listId so assertions in different
  // tests can predict it without each test wiring its own mockResolvedValue.
  const listWriter = {
    findOrCreateListByName: jest.fn<ImportListWriterPort['findOrCreateListByName']>((_userId, name) =>
      Promise.resolve({ listId: `list-${name}` }),
    ),
    upsertShowListItem: jest.fn<ImportListWriterPort['upsertShowListItem']>((_listId, _showId) => Promise.resolve()),
    upsertMovieListItem: jest.fn<ImportListWriterPort['upsertMovieListItem']>((_listId, _movieId) =>
      Promise.resolve(),
    ),
  };

  const clock = {
    now: jest.fn<ClockPort['now']>(() => new Date(NOW_ISO)),
  };

  return {
    jobRepository,
    recordRepository,
    seriesResolver,
    seriesResolverFactory,
    movieResolver,
    movieResolverFactory,
    episodeLocator,
    watchWriter,
    favoriteWriter,
    ratingWriter,
    listItemResolver,
    listItemResolverFactory,
    listWriter,
    clock,
    seriesResolutions,
    episodeIds,
    movieResolutions,
    listItemResolutions,
    // T-f4: exposed so a test can directly inspect what refreshCounters'
    // dynamic default would compute, without re-deriving it from
    // updateStatus.mock.calls by hand.
    recordStatuses,
  };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ProcessImportJobUseCase {
  return new ProcessImportJobUseCase({
    jobRepository: deps.jobRepository,
    recordRepository: deps.recordRepository,
    seriesResolverFactory: deps.seriesResolverFactory,
    movieResolverFactory: deps.movieResolverFactory,
    episodeLocator: deps.episodeLocator,
    watchWriter: deps.watchWriter,
    favoriteWriter: deps.favoriteWriter,
    ratingWriter: deps.ratingWriter,
    listItemResolverFactory: deps.listItemResolverFactory,
    listWriter: deps.listWriter,
    clock: deps.clock,
  });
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

      // T-f4 (RED, adapted): `findByJobAndStatus` is now called with a third
      // keyset-pagination `options` argument — `afterId: undefined` on the
      // very first page, `take: RESOLUTION_CHUNK_SIZE`. A single short page
      // (below `RESOLUTION_CHUNK_SIZE`) still ends the pass after exactly one
      // call — see the dedicated "T-f4 — keyset chunk pagination" describe
      // block below for the multi-chunk cases this file's OLD two-argument
      // assertion (`toHaveBeenCalledWith(JOB_ID, 'PENDING')`) could not
      // express at all.
      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledWith(JOB_ID, 'PENDING', {
        afterId: undefined,
        take: RESOLUTION_CHUNK_SIZE,
      });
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

    it('falls back to the ImportRecord row\'s own createdAt timestamp when the CSV created_at column is missing/unparseable', async () => {
      const deps = createDeps();
      deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 4, 9), 'episode-fallback');
      const row: ImportRecordRow = buildRecordRow({
        id: 'record-fallback',
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({ created_at: '', season_number: '4', episode_number: '9' }),
        },
        createdAt: '2021-05-05T00:00:00.000Z',
      });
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

    it('never finalizes when a genuinely-unhandled-fileTag record remains PENDING (R5: films/favorites/ratings/lists are all IN scope as of T-e3 — only a not-yet-invented file family is left out of scope)', async () => {
      const deps = createDeps();
      const trackingRow = buildRecordRow({ id: 'record-in-scope', rowNumber: 1 });
      const outOfScopeRow = buildRecordRow({
        id: 'record-out-of-scope',
        rowNumber: 2,
        rawPayload: { fileTag: FUTURE_UNKNOWN_TAG, columns: { some: 'not-yet-invented-column' } },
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

    it('T-d4: also exposes distinct, defined Symbol tokens for MOVIE_RESOLVER and IMPORT_FAVORITE_WRITER', () => {
      const allTokens = [
        SERIES_RESOLVER,
        EPISODE_LOCATOR,
        IMPORT_WATCH_WRITER,
        IMPORT_RECORD_REPOSITORY,
        IMPORT_JOB_REPOSITORY,
        CLOCK,
        MOVIE_RESOLVER,
        IMPORT_FAVORITE_WRITER,
      ];

      allTokens.forEach((token) => {
        expect(typeof token).toBe('symbol');
      });
      expect(new Set(allTokens).size).toBe(allTokens.length);
    });
  });

  describe('FIX 2 — job ownership guard (IDOR/BOLA, ADR-0009)', () => {
    it('calls jobRepository.findById(jobId, userId) as the very FIRST call, before markProcessing', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.findById).toHaveBeenCalledWith(JOB_ID, USER_ID);
      expect(deps.jobRepository.findById).toHaveBeenCalledTimes(1);
      const findByIdOrder = deps.jobRepository.findById.mock.invocationCallOrder[0]!;
      const markProcessingOrder = deps.jobRepository.markProcessing.mock.invocationCallOrder[0]!;
      expect(findByIdOrder).toBeLessThan(markProcessingOrder);
    });

    it('throws ImportJobNotFoundError and performs NO other repository/writer call when findById returns null (job missing or owned by someone else)', async () => {
      const deps = createDeps();
      deps.jobRepository.findById.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(useCase.execute(JOB_ID, USER_ID)).rejects.toThrow(ImportJobNotFoundError);

      expect(deps.jobRepository.markProcessing).not.toHaveBeenCalled();
      expect(deps.recordRepository.findByJobAndStatus).not.toHaveBeenCalled();
      expect(deps.watchWriter.upsertTrackedShow).not.toHaveBeenCalled();
      expect(deps.watchWriter.markManyWatched).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('proceeds with the normal flow when findById returns a job owned by the exact userId given to execute()', async () => {
      const deps = createDeps();
      deps.jobRepository.findById.mockResolvedValue(buildJobRecord({ userId: USER_ID, status: 'PENDING' }));
      const row = buildRecordRow({ id: 'record-owned' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.markProcessing).toHaveBeenCalledTimes(1);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-owned', 'RESOLVED', null);
      expect(deps.jobRepository.finalize).toHaveBeenCalledTimes(1);
    });
  });

  describe('FIX 3 — idempotent re-run guard (ADR-0010: never overwrite a terminal job\'s counters)', () => {
    it.each(['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'] as const)(
      'is a complete no-op when the job status is already %s — no markProcessing, no record read, no finalize call',
      async (status) => {
        const deps = createDeps();
        deps.jobRepository.findById.mockResolvedValue(
          buildJobRecord({ status, processedRecords: 7, unresolvedRecords: 2 }),
        );
        const useCase = createUseCase(deps);

        await useCase.execute(JOB_ID, USER_ID);

        expect(deps.jobRepository.markProcessing).not.toHaveBeenCalled();
        expect(deps.recordRepository.findByJobAndStatus).not.toHaveBeenCalled();
        expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
      },
    );

    it('re-running execute() on an already-COMPLETED job never calls finalize with zero counters, leaving the job\'s true totals untouched', async () => {
      const deps = createDeps();
      deps.jobRepository.findById.mockResolvedValue(
        buildJobRecord({ status: 'COMPLETED', processedRecords: 42, unresolvedRecords: 3 }),
      );
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('still runs the normal flow (markProcessing + finalize) when the job status is PROCESSING (a resumed job being re-driven)', async () => {
      const deps = createDeps();
      deps.jobRepository.findById.mockResolvedValue(buildJobRecord({ status: 'PROCESSING' }));
      const row = buildRecordRow({ id: 'record-resume' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.markProcessing).toHaveBeenCalledTimes(1);
      expect(deps.jobRepository.finalize).toHaveBeenCalledTimes(1);
    });

    it('still finalizes with zero counters on a legitimately empty PENDING batch — there are no prior counters to protect for a job that was never finalized before', async () => {
      const deps = createDeps();
      deps.jobRepository.findById.mockResolvedValue(
        buildJobRecord({ status: 'PENDING', processedRecords: 0, unresolvedRecords: 0 }),
      );
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 0,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });
  });

  describe('FIX 1 — flush-before-mark ordering for watched-episode batches (anti data-loss)', () => {
    it('calls markManyWatched BEFORE marking any contributing watched-episode record RESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({ id: 'record-watched' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      const flushOrder = deps.watchWriter.markManyWatched.mock.invocationCallOrder[0]!;
      const updateStatusOrders = deps.recordRepository.updateStatus.mock.invocationCallOrder;
      expect(updateStatusOrders.length).toBeGreaterThan(0);
      expect(updateStatusOrders.every((order) => order > flushOrder)).toBe(true);
    });

    it('does NOT mark the contributing watched-episode record RESOLVED when markManyWatched rejects, and propagates the error out of execute()', async () => {
      const deps = createDeps();
      const flushError = new Error('simulated DB write failure during markManyWatched');
      deps.watchWriter.markManyWatched.mockRejectedValue(flushError);
      const row = buildRecordRow({ id: 'record-watched' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await expect(useCase.execute(JOB_ID, USER_ID)).rejects.toThrow(flushError);

      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('does NOT mark ANY contributing record RESOLVED across multiple watch buckets when the single batched markManyWatched flush rejects', async () => {
      const deps = createDeps();
      deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 1, 1), 'episode-a');
      deps.episodeIds.set(episodeKey(DEFAULT_SHOW_TMDB_ID, 1, 2), 'episode-b');
      deps.watchWriter.markManyWatched.mockRejectedValue(new Error('simulated flush failure'));
      const rowA = buildRecordRow({
        id: 'record-a',
        rowNumber: 1,
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({ season_number: '1', episode_number: '1' }),
        },
      });
      const rowB = buildRecordRow({
        id: 'record-b',
        rowNumber: 2,
        rawPayload: {
          fileTag: TRACKING_V2_TAG,
          columns: watchEpisodeColumns({ season_number: '1', episode_number: '2' }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([rowA, rowB]);
      const useCase = createUseCase(deps);

      await expect(useCase.execute(JOB_ID, USER_ID)).rejects.toThrow();

      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalledWith('record-a', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalledWith('record-b', 'RESOLVED', null);
    });

    it('marks BOTH contributing records RESOLVED, after the flush, when two records dedup into the SAME watch bucket and the flush succeeds', async () => {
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

      const flushOrder = deps.watchWriter.markManyWatched.mock.invocationCallOrder[0]!;
      const laterCallOrder = deps.recordRepository.updateStatus.mock.calls.findIndex(
        (call) => call[0] === 'record-later',
      );
      const earlierCallOrder = deps.recordRepository.updateStatus.mock.calls.findIndex(
        (call) => call[0] === 'record-earlier',
      );
      expect(laterCallOrder).toBeGreaterThanOrEqual(0);
      expect(earlierCallOrder).toBeGreaterThanOrEqual(0);
      expect(deps.recordRepository.updateStatus.mock.invocationCallOrder[laterCallOrder]!).toBeGreaterThan(flushOrder);
      expect(deps.recordRepository.updateStatus.mock.invocationCallOrder[earlierCallOrder]!).toBeGreaterThan(flushOrder);
    });

    it('still marks a followed-series record RESOLVED (unbatched upsert path) even when the SAME pass\'s markManyWatched flush later rejects', async () => {
      const deps = createDeps();
      deps.watchWriter.markManyWatched.mockRejectedValue(new Error('simulated flush failure'));
      const followedRow = buildRecordRow({
        id: 'record-followed',
        rowNumber: 1,
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      const watchedRow = buildRecordRow({ id: 'record-watched', rowNumber: 2 });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([followedRow, watchedRow]);
      const useCase = createUseCase(deps);

      await expect(useCase.execute(JOB_ID, USER_ID)).rejects.toThrow();

      expect(deps.watchWriter.upsertTrackedShow).toHaveBeenCalledWith(USER_ID, DEFAULT_SHOW_ID, 'WATCHING');
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-followed', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalledWith('record-watched', 'RESOLVED', null);
    });
  });

  describe('FIX 4 — per-run series resolver scope (no memoization leak across execute() calls)', () => {
    it('calls seriesResolverFactory exactly once per execute() call', async () => {
      const deps = createDeps();
      const row = buildRecordRow({ id: 'record-watched' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.seriesResolverFactory).toHaveBeenCalledTimes(1);
    });

    it('does NOT reuse a resolver result cached in a previous execute() pass — a tvdbId "unresolved" in run 1 can be "resolved" in run 2 because each run gets a freshly-obtained resolver instance', async () => {
      const deps = createDeps();
      const firstRunResolver = {
        resolveByTvdbId: jest.fn<SeriesResolverPort['resolveByTvdbId']>(() =>
          Promise.resolve({ outcome: 'unresolved', reason: 'No TMDB match found (run 1).' }),
        ),
      };
      const secondRunResolver = {
        resolveByTvdbId: jest.fn<SeriesResolverPort['resolveByTvdbId']>(() =>
          Promise.resolve({ outcome: 'resolved', showId: DEFAULT_SHOW_ID, showTmdbId: DEFAULT_SHOW_TMDB_ID }),
        ),
      };
      deps.seriesResolverFactory.mockReturnValueOnce(firstRunResolver).mockReturnValueOnce(secondRunResolver);

      const rowRunOne = buildRecordRow({
        id: 'record-run1',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      const rowRunTwo = buildRecordRow({
        id: 'record-run2',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      deps.recordRepository.findByJobAndStatus
        .mockResolvedValueOnce([rowRunOne])
        .mockResolvedValueOnce([rowRunTwo]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);
      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-run1',
        'UNRESOLVED',
        'No TMDB match found (run 1).',
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-run2', 'RESOLVED', null);
      expect(deps.seriesResolverFactory).toHaveBeenCalledTimes(2);
      expect(firstRunResolver.resolveByTvdbId).toHaveBeenCalledTimes(1);
      expect(secondRunResolver.resolveByTvdbId).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * ==========================================================================
   * RED PHASE — bug fix: movie status now driven by `item.movieType`, not
   * `item.watchCount` (import-integrity fix, CLAUDE.md priority #1)
   * ==========================================================================
   * WHY THIS IS RED RIGHT NOW: `process-import-job.use-case.ts` (line ~398)
   * still calls `mapTvTimeMovieToTrackStatus(item.watchCount)`. Every test
   * below that builds a row via `movieColumns({ type: '...' })` and asserts a
   * COMPLETED/PLANNED outcome is exercising the `type` column, which the
   * CURRENT production code never even reads for this decision — so these
   * assertions fail until the developer (a) adds `movieType` to
   * `ImportItem`'s `watched-movie` variant, (b) makes `parseMovieRow`
   * populate it from the `type` column, and (c) changes the call site to
   * `mapTvTimeMovieToTrackStatus(item.movieType)`.
   *
   * BUG BEING FIXED: a real `tracking-prod-records.csv` export NEVER
   * populates `watch_count` (always blank) — under the OLD mapping, every
   * imported movie therefore landed as PLANNED, even ones the user had
   * genuinely watched. The REAL signal is `type`: `'watch'` (97 rows in the
   * sample, all with a watch date) -> COMPLETED; `'towatch'` (71 rows,
   * explicit watchlist) -> PLANNED; `'follow'` (166 rows, no watch-date
   * signal at all) -> PLANNED, a PRODUCT DECISION (absence of a watch date is
   * never treated as "watched", however large a stale `watch_count`/
   * `rewatch_count` might otherwise suggest).
   * ==========================================================================
   */
  describe('T-d4 — dispatch: watched-movie items (tracking-prod-records.csv)', () => {
    it('resolves the movie by title+releaseYear, upserts a tracked movie with the mapped TrackStatus, then marks the record RESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.movieResolver.resolveByTitle).toHaveBeenCalledWith(DEFAULT_MOVIE_TITLE, DEFAULT_MOVIE_YEAR);
      // movieColumns()'s default `type` is 'follow' (mirrors the most common
      // real-export row) -> PLANNED under the NEW movieType-driven mapping.
      // RED: current production still derives this from watchCount, not
      // movieType, and item.movieType does not exist yet.
      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenCalledWith(
        USER_ID,
        DEFAULT_MOVIE_ID,
        mapTvTimeMovieToTrackStatus('follow'),
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-movie', 'RESOLVED', null);
    });

    it("maps movieType 'watch' to COMPLETED — the real TV Time signal for a genuinely-watched movie (watch_count is irrelevant/blank in a real export)", async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie-watched',
        // watch_count deliberately left blank, exactly like a real export
        // row — proves the decision no longer depends on it at all.
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ type: 'watch', watch_count: '' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenCalledWith(USER_ID, DEFAULT_MOVIE_ID, 'COMPLETED');
    });

    it("maps movieType 'towatch' to PLANNED — an explicit watchlist entry, never watched", async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie-towatch',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ type: 'towatch' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenCalledWith(USER_ID, DEFAULT_MOVIE_ID, 'PLANNED');
    });

    it("REGRESSION GUARD (the exact bug being fixed): maps movieType 'follow' to PLANNED even when watch_count/rewatch_count are non-zero — movieType alone drives the decision, never watchCount", async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie-follow-with-legacy-counts',
        rawPayload: {
          fileTag: MOVIE_TAG,
          // A 'follow' row with a suspiciously high watch_count/rewatch_count
          // — under the OLD (buggy) watchCount-based mapping this would have
          // incorrectly become COMPLETED. It must stay PLANNED: a 'follow'
          // row carries no watch-date signal, so it is never treated as
          // watched, regardless of any other legacy column.
          columns: movieColumns({ type: 'follow', watch_count: '12', rewatch_count: '5' }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenCalledWith(USER_ID, DEFAULT_MOVIE_ID, 'PLANNED');
    });

    it('maps an empty/unrecognized movieType to PLANNED — safe default, mirrors mapTvTimeMovieToTrackStatus\'s own contract', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie-unknown-type',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ type: '' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenCalledWith(USER_ID, DEFAULT_MOVIE_ID, 'PLANNED');
    });

    it('marks the record UNRESOLVED with the resolver reason, and never upserts, when the movie resolver reports unresolved', async () => {
      const deps = createDeps();
      deps.movieResolutions.set(movieResolutionKey(DEFAULT_MOVIE_TITLE, DEFAULT_MOVIE_YEAR), {
        outcome: 'unresolved',
        reason: 'No TMDB match found for title "Dune".',
      });
      const row = buildRecordRow({
        id: 'record-movie-unresolved',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-movie-unresolved',
        'UNRESOLVED',
        'No TMDB match found for title "Dune".',
      );
      expect(deps.watchWriter.upsertTrackedMovie).not.toHaveBeenCalled();
    });

    it('leaves a watched-movie record PENDING (no updateStatus call) when the movie resolver reports transient, and withholds finalize', async () => {
      const deps = createDeps();
      deps.movieResolutions.set(movieResolutionKey(DEFAULT_MOVIE_TITLE, DEFAULT_MOVIE_YEAR), {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({
        id: 'record-movie-transient',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.watchWriter.upsertTrackedMovie).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('marks the aggregate/total movie row (empty movie_name) IGNORED via the real parseMovieRow, never touching the movie resolver', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie-aggregate',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ movie_name: '', watch_count: '345' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-movie-aggregate',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.movieResolver.resolveByTitle).not.toHaveBeenCalled();
    });

    it('marks a type=list movie row IGNORED via the real parseMovieRow (handled by a later lists tranche)', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie-list',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ type: 'list' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-movie-list', 'IGNORED', expect.any(String));
      expect(deps.movieResolver.resolveByTitle).not.toHaveBeenCalled();
    });

    it('does not batch movies — upserts one-by-one (per-record, synchronous), unlike the watched-episode batching path', async () => {
      const deps = createDeps();
      deps.movieResolutions.set(movieResolutionKey('Film A', 2001), {
        outcome: 'resolved',
        movieId: 'movie-a',
        movieTmdbId: 1,
      });
      deps.movieResolutions.set(movieResolutionKey('Film B', 2002), {
        outcome: 'resolved',
        movieId: 'movie-b',
        movieTmdbId: 2,
      });
      const rowA = buildRecordRow({
        id: 'record-movie-a',
        rowNumber: 1,
        rawPayload: {
          fileTag: MOVIE_TAG,
          columns: movieColumns({ movie_name: 'Film A', release_date: '2001-01-01' }),
        },
      });
      const rowB = buildRecordRow({
        id: 'record-movie-b',
        rowNumber: 2,
        rawPayload: {
          fileTag: MOVIE_TAG,
          columns: movieColumns({ movie_name: 'Film B', release_date: '2002-01-01' }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([rowA, rowB]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenCalledTimes(2);
      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenNthCalledWith(1, USER_ID, 'movie-a', expect.any(String));
      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenNthCalledWith(2, USER_ID, 'movie-b', expect.any(String));
    });
  });

  describe('T-d4 — dispatch: favorited-series items (user_tv_show_data.csv)', () => {
    it('resolves the series via the shared seriesResolver, upserts a favorite show, then marks the record RESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-favorite',
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.seriesResolver.resolveByTvdbId).toHaveBeenCalledWith(DEFAULT_SHOW_TVDB_ID);
      expect(deps.favoriteWriter.upsertFavoriteShow).toHaveBeenCalledWith(USER_ID, DEFAULT_SHOW_ID);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-favorite', 'RESOLVED', null);
    });

    it('marks the record UNRESOLVED and never upserts a favorite when the series resolver reports unresolved', async () => {
      const deps = createDeps();
      deps.seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, { outcome: 'unresolved', reason: 'No TMDB match found.' });
      const row = buildRecordRow({
        id: 'record-favorite-unresolved',
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-favorite-unresolved',
        'UNRESOLVED',
        'No TMDB match found.',
      );
      expect(deps.favoriteWriter.upsertFavoriteShow).not.toHaveBeenCalled();
    });

    it('leaves a favorited-series record PENDING (no updateStatus call) when the series resolver reports transient, and withholds finalize', async () => {
      const deps = createDeps();
      deps.seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({
        id: 'record-favorite-transient',
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.favoriteWriter.upsertFavoriteShow).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('marks a non-favorited row (is_favorited != "1") IGNORED via the real parseUserTvShowDataRow, never touching the series resolver', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-not-favorite',
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns({ is_favorited: '0' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-not-favorite',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.seriesResolver.resolveByTvdbId).not.toHaveBeenCalled();
    });

    it('marks a favorited row with a non-numeric tv_show_id UNRESOLVED via the real parseUserTvShowDataRow (parser kind "invalid"), never touching the resolver', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-favorite-invalid',
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns({ tv_show_id: 'not-a-number' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.seriesResolver.resolveByTvdbId).not.toHaveBeenCalled();
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-favorite-invalid',
        'UNRESOLVED',
        'user_tv_show_data row is missing a numeric tv_show_id',
      );
    });

    it('cross-kind memoization: a favorited-series item and a followed-series item for the SAME showTvdbId in one pass share the SAME resolver instance (only one real resolution attempt)', async () => {
      const deps = createDeps();
      const cache = new Map<number, SeriesResolution>();
      const resolutionAttempt = jest.fn();
      const memoizingResolver = {
        resolveByTvdbId: jest.fn<SeriesResolverPort['resolveByTvdbId']>((tvdbId: number) => {
          const cached = cache.get(tvdbId);
          if (cached !== undefined) {
            return Promise.resolve(cached);
          }
          resolutionAttempt();
          const result: SeriesResolution = {
            outcome: 'resolved',
            showId: DEFAULT_SHOW_ID,
            showTmdbId: DEFAULT_SHOW_TMDB_ID,
          };
          cache.set(tvdbId, result);
          return Promise.resolve(result);
        }),
      };
      deps.seriesResolverFactory.mockReturnValue(memoizingResolver);

      const favoriteRow = buildRecordRow({
        id: 'record-favorite-shared',
        rowNumber: 1,
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns() },
      });
      const followedRow = buildRecordRow({
        id: 'record-followed-shared',
        rowNumber: 2,
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([favoriteRow, followedRow]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      // Only ONE seriesResolverFactory() call for the whole pass (FIX 4) —
      // both the favorited-series AND the followed-series item must have
      // used the SAME resolver instance returned by that single call.
      expect(deps.seriesResolverFactory).toHaveBeenCalledTimes(1);
      expect(memoizingResolver.resolveByTvdbId).toHaveBeenCalledTimes(2);
      expect(resolutionAttempt).toHaveBeenCalledTimes(1);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-favorite-shared', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-followed-shared', 'RESOLVED', null);
    });
  });

  describe('T-d4 — multi-fileTag dispatch (non-regression on T-c tracking-v2 dispatch)', () => {
    it('dispatches a tracking-prod-records.csv row through parseMovieRow, not parseTrackingV2Row', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie-dispatch',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.movieResolver.resolveByTitle).toHaveBeenCalledWith(DEFAULT_MOVIE_TITLE, DEFAULT_MOVIE_YEAR);
      expect(deps.seriesResolver.resolveByTvdbId).not.toHaveBeenCalled();
    });

    it('dispatches a user_tv_show_data.csv row through parseUserTvShowDataRow, not parseTrackingV2Row', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-favorite-dispatch',
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.seriesResolver.resolveByTvdbId).toHaveBeenCalledWith(DEFAULT_SHOW_TVDB_ID);
      expect(deps.favoriteWriter.upsertFavoriteShow).toHaveBeenCalledWith(USER_ID, DEFAULT_SHOW_ID);
      expect(deps.movieResolver.resolveByTitle).not.toHaveBeenCalled();
    });

    it('leaves a row whose fileTag is genuinely still unhandled PENDING, no updateStatus call — R5 out-of-scope rule now applies only to a not-yet-invented file family (lists are IN scope as of T-e3)', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-still-out-of-scope',
        rawPayload: { fileTag: FUTURE_UNKNOWN_TAG, columns: { some: 'not-yet-invented-column' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('still processes a tracking-v2 watched-episode row exactly as before (T-c non-regression) in a pass that also contains a movie and a favorite, and finalizes COMPLETED once every source is terminal', async () => {
      const deps = createDeps();
      const watchedRow = buildRecordRow({ id: 'record-watched-mixed', rowNumber: 1 });
      const movieRow = buildRecordRow({
        id: 'record-movie-mixed',
        rowNumber: 2,
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      const favoriteRow = buildRecordRow({
        id: 'record-favorite-mixed',
        rowNumber: 3,
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([watchedRow, movieRow, favoriteRow]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledTimes(1);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-watched-mixed', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-movie-mixed', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-favorite-mixed', 'RESOLVED', null);
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 3,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });
  });

  describe('T-d4 — per-run movie resolver scope (mirrors FIX 4 for movies)', () => {
    it('calls movieResolverFactory exactly once per execute() call', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-movie-factory',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.movieResolverFactory).toHaveBeenCalledTimes(1);
    });

    it('does NOT leak a resolver result cached in a previous run — a movie "unresolved" in run 1 can be "resolved" in run 2 because each run gets a freshly-obtained movieResolver instance', async () => {
      const deps = createDeps();
      const firstRunResolver = {
        resolveByTitle: jest.fn<MovieResolverPort['resolveByTitle']>(() =>
          Promise.resolve({ outcome: 'unresolved', reason: 'No TMDB match found (run 1).' }),
        ),
      };
      const secondRunResolver = {
        resolveByTitle: jest.fn<MovieResolverPort['resolveByTitle']>(() =>
          Promise.resolve({ outcome: 'resolved', movieId: DEFAULT_MOVIE_ID, movieTmdbId: DEFAULT_MOVIE_TMDB_ID }),
        ),
      };
      deps.movieResolverFactory.mockReturnValueOnce(firstRunResolver).mockReturnValueOnce(secondRunResolver);

      const rowRunOne = buildRecordRow({
        id: 'record-movie-run1',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      const rowRunTwo = buildRecordRow({
        id: 'record-movie-run2',
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([rowRunOne]).mockResolvedValueOnce([rowRunTwo]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);
      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-movie-run1',
        'UNRESOLVED',
        'No TMDB match found (run 1).',
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-movie-run2', 'RESOLVED', null);
      expect(deps.movieResolverFactory).toHaveBeenCalledTimes(2);
      expect(firstRunResolver.resolveByTitle).toHaveBeenCalledTimes(1);
      expect(secondRunResolver.resolveByTitle).toHaveBeenCalledTimes(1);
    });
  });

  describe('T-d4 — flush-before-mark still holds with movies in the mix (FIX 1 non-regression)', () => {
    it('rejects markManyWatched, propagates the error, leaves the watched-episode record PENDING, but the movie (unbatched upsert path) is already RESOLVED — acceptable because upsertTrackedMovie is idempotent', async () => {
      const deps = createDeps();
      deps.watchWriter.markManyWatched.mockRejectedValue(new Error('simulated flush failure'));
      const movieRow = buildRecordRow({
        id: 'record-movie-before-failure',
        rowNumber: 1,
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      const watchedRow = buildRecordRow({ id: 'record-watched-after-movie', rowNumber: 2 });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([movieRow, watchedRow]);
      const useCase = createUseCase(deps);

      await expect(useCase.execute(JOB_ID, USER_ID)).rejects.toThrow();

      // RED: movieRow uses movieColumns() with no `type` override, so its
      // default `type` is 'follow' (see the movieColumns() fixture). Once the
      // production call site (process-import-job.use-case.ts:~398) is fixed
      // to pass `item.movieType` instead of `item.watchCount`, this resolves
      // to mapTvTimeMovieToTrackStatus('follow') === 'PLANNED'.
      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenCalledWith(
        USER_ID,
        DEFAULT_MOVIE_ID,
        mapTvTimeMovieToTrackStatus('follow'),
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-movie-before-failure', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalledWith(
        'record-watched-after-movie',
        'RESOLVED',
        null,
      );
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });
  });

  describe('T-d4 — isolation: userId passed to execute() is used verbatim for movie/favorite writes', () => {
    it('scopes upsertTrackedMovie and upsertFavoriteShow to the exact userId given to execute(), never something derived from the record/job', async () => {
      const deps = createDeps();
      const movieRow = buildRecordRow({
        id: 'record-movie-isolation',
        rowNumber: 1,
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns() },
      });
      const favoriteRow = buildRecordRow({
        id: 'record-favorite-isolation',
        rowNumber: 2,
        rawPayload: { fileTag: FAVORITE_TAG, columns: favoriteColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([movieRow, favoriteRow]);
      const useCase = createUseCase(deps);

      const DISTINCT_USER_ID = 'user-distinct-99';
      await useCase.execute(JOB_ID, DISTINCT_USER_ID);

      expect(deps.watchWriter.upsertTrackedMovie).toHaveBeenCalledWith(
        DISTINCT_USER_ID,
        DEFAULT_MOVIE_ID,
        expect.any(String),
      );
      expect(deps.favoriteWriter.upsertFavoriteShow).toHaveBeenCalledWith(DISTINCT_USER_ID, DEFAULT_SHOW_ID);
    });
  });

  describe('T-d4 — FIX 2/FIX 3 guards still apply unchanged with movie/favorite dispatch present', () => {
    it('throws ImportJobNotFoundError and never touches movieResolverFactory/movieResolver/favoriteWriter when findById returns null', async () => {
      const deps = createDeps();
      deps.jobRepository.findById.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(useCase.execute(JOB_ID, USER_ID)).rejects.toThrow(ImportJobNotFoundError);

      expect(deps.movieResolverFactory).not.toHaveBeenCalled();
      expect(deps.movieResolver.resolveByTitle).not.toHaveBeenCalled();
      expect(deps.favoriteWriter.upsertFavoriteShow).not.toHaveBeenCalled();
    });

    it('is a complete no-op (no movie/favorite dispatch either) when the job is already terminal (COMPLETED)', async () => {
      const deps = createDeps();
      deps.jobRepository.findById.mockResolvedValue(buildJobRecord({ status: 'COMPLETED' }));
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.findByJobAndStatus).not.toHaveBeenCalled();
      expect(deps.movieResolverFactory).not.toHaveBeenCalled();
      expect(deps.favoriteWriter.upsertFavoriteShow).not.toHaveBeenCalled();
    });
  });

  /**
   * ============================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — T-e2 "Orchestrateur : brancher les
   * notes (ratings films + épisodes)" (integration point of the T-e1
   * (`convertTvTimeScore`/`extractScoreFromVoteKey`, ALREADY GREEN) and the
   * two new ratings parsers into T-c4/T-d4's dispatch loop)
   * ============================================================================
   * Everything above this block is the ALREADY-GREEN T-c4/T-d4/T-e0 contract.
   * This block documents ONLY the delta this tranche adds. Every test in the
   * two describe blocks below is RED right now: they will not even
   * type-check until `ProcessImportJobDeps`, `parseRecord`, `dispatchItem`
   * and a new `processRatedMovie` method exist as described here.
   *
   * ----------------------------------------------------------------------------
   * 1. TWO NEW PRODUCTION FILES REQUIRED BEFORE THIS FILE EVEN TYPE-CHECKS
   * ----------------------------------------------------------------------------
   *   - `apps/api/src/import/domain/parsing/ratings-movie.parser.ts`
   *     (`parseMovieRatingRow`) — see its own spec,
   *     `ratings-movie.parser.spec.ts`, for the full pinned-down contract.
   *   - `apps/api/src/import/domain/parsing/ratings-episode.parser.ts`
   *     (`parseEpisodeRatingRow`) — see its own spec,
   *     `ratings-episode.parser.spec.ts`.
   *   - `apps/api/src/import/domain/model/import-item.ts` gains TWO new
   *     `ImportItem` union members (append only, do not touch the existing
   *     seven):
   *       | { kind: 'rated-movie'; rowNumber: number; movieName: string; score: number }
   *       | {
   *           kind: 'rated-episode';
   *           rowNumber: number;
   *           seriesName: string;
   *           seasonNumber: number;
   *           episodeNumber: number;
   *           score: number;
   *         }
   *   - `apps/api/src/import/domain/parsing/source-format.ts` gains two more
   *     exported literal constants alongside the existing ones (same
   *     "do not re-declare a fourth time" discipline as every prior tranche):
   *       export const RATINGS_MOVIE_FILE_NAME = 'ratings-live-votes.csv';
   *       export const RATINGS_EPISODE_FILE_NAME = 'ratings-3-prod-episode_votes.csv';
   *     (Names verified character-for-character against this spec's
   *     `RATINGS_MOVIE_TAG`/`RATINGS_EPISODE_TAG` constants above, themselves
   *     copied verbatim from `zip-archive.reader.ts`'s `RELEVANT_FILE_NAMES`
   *     — do not retype either from memory.)
   *   - `apps/api/src/import/application/ports/import-rating-writer.port.ts`
   *     and `apps/api/src/import/infrastructure/prisma-import-rating-writer.repository.ts`
   *     — see `apps/api/test/import-rating-writer.integration-spec.ts` for
   *     the full pinned-down contract (`ImportRatingWriterPort.upsertMovieRating(userId, movieId, score): Promise<void>`,
   *     `IMPORT_RATING_WRITER` DI token).
   *
   * ----------------------------------------------------------------------------
   * 2. `ProcessImportJobDeps` GAINS ONE NEW MEMBER
   * ----------------------------------------------------------------------------
   *   export interface ProcessImportJobDeps {
   *     // ...unchanged from T-d4...
   *     ratingWriter: ImportRatingWriterPort;   // NEW — single method, no Pick needed, no factory (no per-run memoization state, same as favoriteWriter).
   *   }
   *
   * ----------------------------------------------------------------------------
   * 3. `parseRecord`'s fileTag switch gains two new cases
   * ----------------------------------------------------------------------------
   *   - `fileTag === RATINGS_MOVIE_FILE_NAME` ('ratings-live-votes.csv')
   *     -> `parseMovieRatingRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns })`
   *     (pure domain function, T-e2, NOT mocked — same pattern as
   *     `parseMovieRow`/`parseTrackingV2Row`).
   *   - `fileTag === RATINGS_EPISODE_FILE_NAME` ('ratings-3-prod-episode_votes.csv')
   *     -> `parseEpisodeRatingRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns })`
   *     (pure domain function, T-e2, NOT mocked).
   *   - Any OTHER fileTag (lists moved IN scope in T-e3, the very next
   *     tranche below — see its own dedicated NOTE block) -> UNCHANGED R5
   *     behavior: leave the record untouched, `pendingRemaining += 1`, no
   *     `updateStatus` call. See `FUTURE_UNKNOWN_TAG` above (a synthetic,
   *     not-yet-invented filename — the only family still genuinely out of
   *     scope once T-e3 lands).
   *
   * `dispatchItem`'s `switch (item.kind)` gains two new cases,
   * `'rated-movie'` and `'rated-episode'`, alongside the seven existing ones
   * — the union is now 9 variants total, still exhaustive at compile time,
   * `default: return assertNever(item);` untouched (same "defensive-only,
   * not separately unit-tested here" rationale already documented in the
   * T-d4 NOTE block above — forging an invalid `item.kind` still requires an
   * `as` cast that defeats the exhaustiveness check, and every code path
   * that produces an `ImportItem` still goes through an exhaustive,
   * well-tested parser).
   *
   * ----------------------------------------------------------------------------
   * 4. `processRatedMovie` — mirrors `processWatchedMovie` structurally,
   *    EXCEPT the resolution call always passes an explicit `null` year
   * ----------------------------------------------------------------------------
   *   `resolution = await movieResolver.resolveByTitle(item.movieName, null)`
   *   (the SAME movieResolver instance obtained ONCE per `execute()` via
   *   `movieResolverFactory()` — reused across `watched-movie` AND
   *   `rated-movie` items in the same pass, exactly like `seriesResolver` is
   *   shared across `followed-series`/`watched-episode`/`favorited-series`).
   *   `ratings-live-votes.csv` has NO release-year column at all (confirmed,
   *   see `ratingMovieColumns()` above) — passing `null` here is not a
   *   fallback for a missing value, it is the ONLY value this file can ever
   *   supply, so the parser's `ImportItem` shape (`rated-movie`) does not
   *   even carry a `releaseYear` field to begin with. See the dedicated
   *   "resolves with an explicit null year" test below.
   *   - `'transient'` -> no `updateStatus` call, `pendingRemaining += 1`.
   *   - `'unresolved'` -> `updateStatus(record.id, 'UNRESOLVED', resolution.reason)`;
   *     `unresolvedRecords += 1`. `upsertMovieRating` NOT called.
   *   - `'resolved'` -> flush-before-mark ordering (same FIX 1 discipline as
   *     `processWatchedMovie`'s own per-record upsert — `Rating` upsert is
   *     already idempotent at the repository level, T-e2, so a synchronous
   *     per-record write carries no data-loss risk):
   *     `await ratingWriter.upsertMovieRating(userId, resolution.movieId, item.score)`;
   *     THEN `updateStatus(record.id, 'RESOLVED', null)`; `processedRecords += 1`.
   *     NOT batched (single-method port, per-record upsert, same as
   *     `favoriteWriter`/the movie-track-status path).
   *
   * ----------------------------------------------------------------------------
   * 5. `rated-episode` — VALIDATED DECISION: always UNRESOLVED in M1, no
   *    resolver call at all
   * ----------------------------------------------------------------------------
   * `ratings-3-prod-episode_votes.csv` carries NO show-TVDB-id column
   * (confirmed, see `ratingEpisodeColumns()` above and
   * `ratings-episode.parser.spec.ts`'s own NOTE) — there is no way to locate
   * WHICH show/season/episode a `rated-episode` item belongs to against the
   * catalog in M1 (matching purely on `seriesName`/`seasonNumber`/
   * `episodeNumber` text is explicitly OUT of scope: too fragile/ambiguous
   * for a reliability-first import, CLAUDE.md priority #1). The
   * `dispatchItem` case for `'rated-episode'` is therefore a ONE-LINER, no
   * new `process*` method needed:
   *
   *   case 'rated-episode':
   *     await this.markUnresolved(
   *       record.id,
   *       'episode ratings not resolvable in M1: ratings-3-prod-episode_votes.csv has no show identifier',
   *       state,
   *     );
   *     return;
   *
   * NEITHER `seriesResolver` NOR `movieResolver` NOR `episodeLocator` NOR
   * `ratingWriter` is ever touched for a `rated-episode` item — see the
   * dedicated test below asserting none of the four are called. The exact
   * `reason` wording is the green-phase developer's call (test asserts
   * `expect.any(String)`), but it should be genuinely explanatory (an
   * operator reading `ImportRecord.resolution_note` should understand this
   * is a known M1 limitation, not a data error).
   *
   * ----------------------------------------------------------------------------
   * 6. DI WIRING (import.module.ts — NOT part of this spec file, but
   *    required for the fix to be real; noted here per T-e2's own scope)
   * ----------------------------------------------------------------------------
   *   - `ratingWriter: ImportRatingWriterPort` — register/reuse
   *     `PrismaImportRatingWriterRepository` (T-e2, `IMPORT_RATING_WRITER`
   *     token) as an ordinary singleton provider (no per-run memoization
   *     state, same as `favoriteWriter`/`IMPORT_FAVORITE_WRITER` wiring) and
   *     inject it into the `ProcessImportJobUseCase` provider factory.
   *   - No new resolver factory needed — `rated-movie` reuses
   *     `movieResolverFactory`, `rated-episode` calls no resolver at all.
   * ============================================================================
   */

  describe('T-e2 — dispatch: rated-movie items (ratings-live-votes.csv)', () => {
    it('resolves the movie by title with an EXPLICIT null year, upserts the rating, then marks the record RESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-movie',
        rawPayload: { fileTag: RATINGS_MOVIE_TAG, columns: ratingMovieColumns({ vote_key: 'uuid-99999999-8' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.movieResolver.resolveByTitle).toHaveBeenCalledWith(DEFAULT_MOVIE_TITLE, null);
      expect(deps.ratingWriter.upsertMovieRating).toHaveBeenCalledWith(USER_ID, DEFAULT_MOVIE_ID, 8);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-rated-movie', 'RESOLVED', null);
    });

    it('never passes a non-null year to resolveByTitle for a rated-movie item — ratings-live-votes.csv has no release-year column', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-movie-year-check',
        rawPayload: { fileTag: RATINGS_MOVIE_TAG, columns: ratingMovieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.movieResolver.resolveByTitle).toHaveBeenCalledWith(expect.any(String), null);
    });

    it('marks the record UNRESOLVED with the resolver reason, and never upserts a rating, when the movie resolver reports unresolved', async () => {
      const deps = createDeps();
      deps.movieResolutions.set(movieResolutionKey(DEFAULT_MOVIE_TITLE, null), {
        outcome: 'unresolved',
        reason: 'No TMDB match found for title "Dune".',
      });
      const row = buildRecordRow({
        id: 'record-rated-movie-unresolved',
        rawPayload: { fileTag: RATINGS_MOVIE_TAG, columns: ratingMovieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-rated-movie-unresolved',
        'UNRESOLVED',
        'No TMDB match found for title "Dune".',
      );
      expect(deps.ratingWriter.upsertMovieRating).not.toHaveBeenCalled();
    });

    it('leaves a rated-movie record PENDING (no updateStatus call) when the movie resolver reports transient, and withholds finalize', async () => {
      const deps = createDeps();
      deps.movieResolutions.set(movieResolutionKey(DEFAULT_MOVIE_TITLE, null), {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({
        id: 'record-rated-movie-transient',
        rawPayload: { fileTag: RATINGS_MOVIE_TAG, columns: ratingMovieColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.ratingWriter.upsertMovieRating).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('marks a vote_key="...-0" row IGNORED via the real parseMovieRatingRow (TV Time "not rated" sentinel), never touching the movie resolver', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-movie-not-rated',
        rawPayload: { fileTag: RATINGS_MOVIE_TAG, columns: ratingMovieColumns({ vote_key: 'uuid-99999999-0' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-rated-movie-not-rated',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.movieResolver.resolveByTitle).not.toHaveBeenCalled();
    });

    it('marks a row with an out-of-range vote_key score ("...-11") UNRESOLVED via the real parseMovieRatingRow (parser kind "invalid"), never touching the resolver', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-movie-invalid-score',
        rawPayload: { fileTag: RATINGS_MOVIE_TAG, columns: ratingMovieColumns({ vote_key: 'uuid-99999999-11' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.movieResolver.resolveByTitle).not.toHaveBeenCalled();
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-rated-movie-invalid-score',
        'UNRESOLVED',
        expect.any(String),
      );
    });

    it('marks a row with an empty movie_name UNRESOLVED via the real parseMovieRatingRow (parser kind "invalid"), never touching the resolver', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-movie-no-title',
        rawPayload: { fileTag: RATINGS_MOVIE_TAG, columns: ratingMovieColumns({ movie_name: '' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.movieResolver.resolveByTitle).not.toHaveBeenCalled();
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-rated-movie-no-title',
        'UNRESOLVED',
        expect.any(String),
      );
    });

    it('does not batch rated-movie writes — upserts one-by-one (per-record, synchronous), same discipline as watched-movie', async () => {
      const deps = createDeps();
      deps.movieResolutions.set(movieResolutionKey('Rated Film A', null), {
        outcome: 'resolved',
        movieId: 'movie-rated-a',
        movieTmdbId: 11,
      });
      deps.movieResolutions.set(movieResolutionKey('Rated Film B', null), {
        outcome: 'resolved',
        movieId: 'movie-rated-b',
        movieTmdbId: 12,
      });
      const rowA = buildRecordRow({
        id: 'record-rated-movie-a',
        rowNumber: 1,
        rawPayload: {
          fileTag: RATINGS_MOVIE_TAG,
          columns: ratingMovieColumns({ movie_name: 'Rated Film A', vote_key: 'uuid-99999999-4' }),
        },
      });
      const rowB = buildRecordRow({
        id: 'record-rated-movie-b',
        rowNumber: 2,
        rawPayload: {
          fileTag: RATINGS_MOVIE_TAG,
          columns: ratingMovieColumns({ movie_name: 'Rated Film B', vote_key: 'uuid-99999999-9' }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([rowA, rowB]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.ratingWriter.upsertMovieRating).toHaveBeenCalledTimes(2);
      expect(deps.ratingWriter.upsertMovieRating).toHaveBeenNthCalledWith(1, USER_ID, 'movie-rated-a', 4);
      expect(deps.ratingWriter.upsertMovieRating).toHaveBeenNthCalledWith(2, USER_ID, 'movie-rated-b', 9);
    });

    it('scopes upsertMovieRating to the exact userId given to execute(), never something derived from the record/job', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-movie-isolation',
        rawPayload: { fileTag: RATINGS_MOVIE_TAG, columns: ratingMovieColumns({ vote_key: 'uuid-99999999-6' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      const DISTINCT_USER_ID = 'user-distinct-rated-movie';
      await useCase.execute(JOB_ID, DISTINCT_USER_ID);

      expect(deps.ratingWriter.upsertMovieRating).toHaveBeenCalledWith(DISTINCT_USER_ID, DEFAULT_MOVIE_ID, 6);
    });
  });

  describe('T-e2 — dispatch: rated-episode items (ratings-3-prod-episode_votes.csv) — always UNRESOLVED in M1', () => {
    it('marks a rated-episode record UNRESOLVED, touching NEITHER the series resolver NOR the movie resolver NOR the episode locator NOR the rating writer', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-episode',
        rawPayload: { fileTag: RATINGS_EPISODE_TAG, columns: ratingEpisodeColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-rated-episode',
        'UNRESOLVED',
        expect.any(String),
      );
      expect(deps.seriesResolver.resolveByTvdbId).not.toHaveBeenCalled();
      expect(deps.movieResolver.resolveByTitle).not.toHaveBeenCalled();
      expect(deps.episodeLocator.findEpisodeId).not.toHaveBeenCalled();
      expect(deps.ratingWriter.upsertMovieRating).not.toHaveBeenCalled();
    });

    it('is UNRESOLVED even for a genuinely valid, well-formed rated-episode row (score 1-10, numeric season/episode) — this is a scope limitation, not a data-quality rejection', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-episode-well-formed',
        rawPayload: {
          fileTag: RATINGS_EPISODE_TAG,
          columns: ratingEpisodeColumns({ series_name: 'Breaking Bad', season_number: '2', episode_number: '5', vote_key: 'uuid-99999999-9' }),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-rated-episode-well-formed',
        'UNRESOLVED',
        expect.any(String),
      );
    });

    it('marks a vote_key="...-0" episode-rating row IGNORED via the real parseEpisodeRatingRow (TV Time "not rated" sentinel) — NOT UNRESOLVED, since it was never a genuine rating to begin with', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-episode-not-rated',
        rawPayload: { fileTag: RATINGS_EPISODE_TAG, columns: ratingEpisodeColumns({ vote_key: 'uuid-99999999-0' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-rated-episode-not-rated',
        'IGNORED',
        expect.any(String),
      );
    });

    it('marks a row with a non-numeric season_number UNRESOLVED via the real parseEpisodeRatingRow (parser kind "invalid", a DIFFERENT reason than the M1-scope UNRESOLVED above, but the same terminal status)', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-rated-episode-bad-season',
        rawPayload: { fileTag: RATINGS_EPISODE_TAG, columns: ratingEpisodeColumns({ season_number: 'not-a-number' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-rated-episode-bad-season',
        'UNRESOLVED',
        expect.any(String),
      );
    });

    it('contributes to unresolvedRecords and still allows the job to finalize COMPLETED_WITH_ERRORS once every other record is terminal', async () => {
      const deps = createDeps();
      const ratedEpisodeRow = buildRecordRow({
        id: 'record-rated-episode-finalize',
        rowNumber: 1,
        rawPayload: { fileTag: RATINGS_EPISODE_TAG, columns: ratingEpisodeColumns() },
      });
      const okRow = buildRecordRow({ id: 'record-ok-finalize', rowNumber: 2 });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([ratedEpisodeRow, okRow]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED_WITH_ERRORS',
        processedRecords: 1,
        unresolvedRecords: 1,
        completedAt: NOW_ISO,
      });
    });
  });

  describe('T-e0 — complementary metadata files dispatch to IGNORED, unblocking finalize', () => {
    /**
     * ==========================================================================
     * NOTE FOR THE GREEN-PHASE DEVELOPER — T-e0 (complementary files → IGNORED)
     * ==========================================================================
     * DECISION (validated, product/scope call — CLAUDE.md M1 priority #1 is
     * import RELIABILITY, i.e. every real export must be able to reach
     * `finalize`, not just ones lacking these three files):
     * `followed_tv_show.csv`, `show_seen_episode_latest.csv` and
     * `followed_tv_show_source.csv` are TV Time GDPR-export files that
     * `zip-archive.reader.ts`'s `RELEVANT_FILE_NAMES` whitelist ALREADY
     * extracts verbatim (lines 14-24 of that file list all 9 relevant
     * filenames, these three among them) — so `ImportRecord` rows for them
     * DO get created by `CreateImportJobUseCase` today, and DO reach this
     * use-case's `PENDING` batch. But their DATA is redundant metadata
     * already fully covered by other files in the same export
     * (`followed_tv_show.csv`/`followed_tv_show_source.csv` duplicate
     * information `tracking-prod-records-v2.csv`'s `user-series-*` rows
     * already carry; `show_seen_episode_latest.csv` is a derived "latest
     * seen episode per show" rollup, not a new fact beyond what
     * `watch-episode-*` rows already encode) — nothing in M1's tracked
     * fields (docs/import-schema.md) needs a dedicated parser for them.
     *
     * TODAY'S BUG: before this tranche, `parseRecord`'s
     * `switch (payload.fileTag)` had no `case` for any of the three, so
     * they fell into `default: state.pendingRemaining += 1; return null;`.
     * Since the reader ALWAYS extracts all 9 whitelisted files when
     * present, ANY real-world export containing them (i.e. every one) could
     * NEVER reach `pendingRemaining === 0`, so `finalizeIfComplete` could
     * never fire — the job stays `PROCESSING` forever. That is the bug this
     * tranche fixes.
     *
     * REQUIRED PRODUCTION CHANGES (both genuinely RED right now):
     *
     * 1. `apps/api/src/import/domain/parsing/source-format.ts` — export
     *    three new literal constants alongside the existing
     *    `V2_CONSOLIDATED_FILE_NAME`/`LEGACY_FILE_NAME`/
     *    `USER_TV_SHOW_DATA_FILE_NAME` (same pattern, same file — do not
     *    re-declare the literals anywhere else):
     *      export const FOLLOWED_TV_SHOW_FILE_NAME = 'followed_tv_show.csv';
     *      export const SHOW_SEEN_EPISODE_LATEST_FILE_NAME = 'show_seen_episode_latest.csv';
     *      export const FOLLOWED_TV_SHOW_SOURCE_FILE_NAME = 'followed_tv_show_source.csv';
     *    (Names verified character-for-character against this spec's
     *    `FOLLOWED_TV_SHOW_TAG`/`SHOW_SEEN_EPISODE_LATEST_TAG`/
     *    `FOLLOWED_TV_SHOW_SOURCE_TAG` constants above, themselves copied
     *    verbatim from `zip-archive.reader.ts`'s `RELEVANT_FILE_NAMES` —
     *    do not retype any of them from memory.)
     *
     * 2. `process-import-job.use-case.ts`'s `parseRecord` — add three new
     *    `case` branches (import the three constants above instead of
     *    inlining the literals a second time), each returning an
     *    `ImportItem` of the EXISTING `{ kind: 'ignored', rowNumber, reason }`
     *    variant (`domain/model/import-item.ts` — DO NOT add a new `kind`;
     *    `'ignored'` already exists and `dispatchItem`'s `case 'ignored'`
     *    already calls
     *    `recordRepository.updateStatus(record.id, 'IGNORED', item.reason)`
     *    unconditionally — no new dispatch wiring needed beyond
     *    `parseRecord` itself):
     *      case FOLLOWED_TV_SHOW_FILE_NAME:
     *      case SHOW_SEEN_EPISODE_LATEST_FILE_NAME:
     *      case FOLLOWED_TV_SHOW_SOURCE_FILE_NAME:
     *        return {
     *          kind: 'ignored',
     *          rowNumber: record.rowNumber ?? 0,
     *          reason: `${payload.fileTag} is metadata, not imported in M1`,
     *        };
     *    Exact reason WORDING is the green-phase developer's call — tests
     *    below assert `expect.any(String)`, not a literal string, mirroring
     *    this file's existing lenient-reason assertions (e.g. the
     *    "not a favorite" IGNORED test earlier in this file). Do make the
     *    reason mention which file it came from — that's the only thing an
     *    operator reading `ImportRecord.note` in the DB has to go on.
     *
     * CRITICAL DISTINCTION — IGNORED (known, deliberately skipped) vs
     * PENDING (default, unknown fileTag): do NOT collapse these two. The
     * `default` branch of the switch
     * (`state.pendingRemaining += 1; return null;`) MUST remain untouched
     * and must keep catching every fileTag that is NOT one of the now-six
     * explicitly handled tags (`V2_CONSOLIDATED_FILE_NAME`,
     * `LEGACY_FILE_NAME`, `USER_TV_SHOW_DATA_FILE_NAME`, and the three new
     * ones here). A genuinely unrecognized fileTag (a future export-format
     * change, a corrupted `rawPayload.fileTag`, or — see the T-d4 block
     * above — a still-unhandled ratings/lists file reserved for a later
     * tranche) must keep blocking `finalize` via `pendingRemaining`, exactly
     * as before. Only these three SPECIFIC, CONFIRMED-METADATA filenames get
     * the new IGNORED treatment. See the "does NOT reclassify a genuinely
     * unknown fileTag" test below, which pins this down against
     * `FUTURE_UNKNOWN_TAG` (deliberately NOT one of the 9 filenames
     * `zip-archive.reader.ts` whitelists, so it could never even reach this
     * use-case in a real export — it exists purely to prove the `default`
     * branch survives this tranche unchanged).
     * ==========================================================================
     */

    it('marks a followed_tv_show.csv record IGNORED with an explicit reason and does not block finalize', async () => {
      // Arrange
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-followed-tv-show',
        rawPayload: { fileTag: FOLLOWED_TV_SHOW_TAG, columns: { some: 'legacy-followed-data' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      // Act
      await useCase.execute(JOB_ID, USER_ID);

      // Assert
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-followed-tv-show',
        'IGNORED',
        expect.any(String),
      );
      // A single IGNORED record must NOT increment pendingRemaining — proven
      // indirectly (PassState.pendingRemaining is a private implementation
      // detail) via finalize actually firing for a job with only this record.
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 0,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });

    it('marks a show_seen_episode_latest.csv record IGNORED with an explicit reason and does not block finalize', async () => {
      // Arrange
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-show-seen-latest',
        rawPayload: { fileTag: SHOW_SEEN_EPISODE_LATEST_TAG, columns: { some: 'latest-seen-rollup' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      // Act
      await useCase.execute(JOB_ID, USER_ID);

      // Assert
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-show-seen-latest',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 0,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });

    it('marks a followed_tv_show_source.csv record IGNORED with an explicit reason and does not block finalize', async () => {
      // Arrange
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-followed-tv-show-source',
        rawPayload: { fileTag: FOLLOWED_TV_SHOW_SOURCE_TAG, columns: { some: 'follow-source-data' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      // Act
      await useCase.execute(JOB_ID, USER_ID);

      // Assert
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-followed-tv-show-source',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 0,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });

    it('finalizes COMPLETED with zero processed/unresolved records when a job is composed ONLY of the three complementary files', async () => {
      // Arrange
      const deps = createDeps();
      const followedRow = buildRecordRow({
        id: 'record-all-followed',
        rowNumber: 1,
        rawPayload: { fileTag: FOLLOWED_TV_SHOW_TAG, columns: {} },
      });
      const seenLatestRow = buildRecordRow({
        id: 'record-all-seen-latest',
        rowNumber: 2,
        rawPayload: { fileTag: SHOW_SEEN_EPISODE_LATEST_TAG, columns: {} },
      });
      const followedSourceRow = buildRecordRow({
        id: 'record-all-followed-source',
        rowNumber: 3,
        rawPayload: { fileTag: FOLLOWED_TV_SHOW_SOURCE_TAG, columns: {} },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([followedRow, seenLatestRow, followedSourceRow]);
      const useCase = createUseCase(deps);

      // Act
      await useCase.execute(JOB_ID, USER_ID);

      // Assert — this is the scenario that was IMPOSSIBLE before this
      // tranche: a real export whose only records are these three
      // "metadata-only" files must still reach a terminal COMPLETED status,
      // not stay PROCESSING forever.
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledTimes(3);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-all-followed',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-all-seen-latest',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-all-followed-source',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.jobRepository.finalize).toHaveBeenCalledTimes(1);
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 0,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });

    it('does NOT reclassify a genuinely unknown fileTag as IGNORED — the default branch still leaves it PENDING and withholds finalize', async () => {
      // Arrange
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-future-unknown',
        rawPayload: { fileTag: FUTURE_UNKNOWN_TAG, columns: { some: 'not-yet-invented-column' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      // Act
      await useCase.execute(JOB_ID, USER_ID);

      // Assert — this is the CONTRAST case: no updateStatus call at all (the
      // record stays PENDING, untouched), and finalize never fires — the
      // same `pendingRemaining` default-branch behavior also exercised via
      // `FUTURE_UNKNOWN_TAG` in the R5 tests above (formerly via
      // `STILL_OUT_OF_SCOPE_TAG`, retired once lists moved in scope in
      // T-e3), pinned down separately here so a future green-phase change to
      // the three named complementary files can never accidentally widen to
      // swallow this case too.
      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });
  });

  /**
   * ============================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — T-e3 "Orchestrateur : brancher les
   * listes (résolution + écriture)" (wires the T-e0-era `parseListsRow`
   * parser — already GREEN, parsing-only — and the two new T-e3 collaborators,
   * `ListItemResolverPort`/`ImportListWriterPort`, into T-c4/T-d4/T-e2's
   * dispatch loop)
   * ============================================================================
   * Everything above this block is the ALREADY-GREEN T-c4/T-d4/T-e0/T-e2
   * contract. This block documents ONLY the delta this tranche adds. Every
   * test in the describe blocks below is RED right now: they will not even
   * type-check until `ProcessImportJobDeps`, `parseRecord`, `dispatchItem`
   * and a new `processListCollection` method exist as described here — AND
   * until the two prerequisite collaborator files exist (see §1).
   *
   * ----------------------------------------------------------------------------
   * 1. FOUR PRODUCTION FILES REQUIRED BEFORE THIS FILE EVEN TYPE-CHECKS
   * ----------------------------------------------------------------------------
   *   - `apps/api/src/import/application/ports/list-item-resolver.port.ts`
   *     + `apps/api/src/import/application/use-cases/resolve-list-item.use-case.ts`
   *     — see `resolve-list-item.use-case.spec.ts` for the full pinned-down
   *     contract (`ListItemResolverPort.resolveByTvdbId(tvdbId): Promise<ListItemResolution>`,
   *     `LIST_ITEM_RESOLVER` DI token). **That spec's own NOTE documents a
   *     BLOCKING PREREQUISITE in the `catalog` module** (`MatchedResult` must
   *     gain a `mediaType` field) — read it first, this tranche cannot go
   *     green without it.
   *   - `apps/api/src/import/application/ports/import-list-writer.port.ts`
   *     + `apps/api/src/import/infrastructure/prisma-import-list-writer.repository.ts`
   *     — see `apps/api/test/import-list-writer.integration-spec.ts` for the
   *     full pinned-down contract (`findOrCreateListByName`/
   *     `upsertShowListItem`/`upsertMovieListItem`, `IMPORT_LIST_WRITER` DI
   *     token).
   *   No new `ImportItem` variant and no new `source-format.ts` constant are
   *   needed — `kind: 'list-collection'` and `LISTS_FILE_NAME` already exist
   *   (T-e0), `parseListsRow` is already GREEN (its own dedicated spec) —
   *   this tranche is purely: wire the dispatch, add the two collaborators
   *   above, replace the temporary placeholder case.
   *
   * ----------------------------------------------------------------------------
   * 2. `ProcessImportJobDeps` GAINS TWO NEW MEMBERS
   * ----------------------------------------------------------------------------
   *   export interface ProcessImportJobDeps {
   *     // ...unchanged from T-e2...
   *     listItemResolverFactory: () => ListItemResolverPort;   // NEW — per-run factory, mirrors seriesResolverFactory/movieResolverFactory (FIX 4 / T-d4).
   *     listWriter: ImportListWriterPort;                       // NEW — single collaborator, no Pick needed, no factory (no per-run memoization state, same as favoriteWriter/ratingWriter).
   *   }
   *
   * ----------------------------------------------------------------------------
   * 3. `execute()` obtains a list-item resolver ONCE, alongside seriesResolver/movieResolver
   * ----------------------------------------------------------------------------
   *   const listItemResolver = this.deps.listItemResolverFactory();
   *   (same line as the existing `seriesResolverFactory()`/`movieResolverFactory()`
   *   calls, threaded through `processRecord`/`dispatchItem` the exact same
   *   way `seriesResolver`/`movieResolver` already are.)
   *
   * ----------------------------------------------------------------------------
   * 4. `parseRecord`'s fileTag switch gains one new case
   * ----------------------------------------------------------------------------
   *   - `fileTag === LISTS_FILE_NAME` ('lists-prod-lists.csv', imported from
   *     `../../domain/parsing/source-format.js` alongside the other
   *     `*_FILE_NAME` constants already imported there)
   *     -> `parseListsRow({ rowNumber: record.rowNumber ?? 0, columns: payload.columns })`
   *     (pure domain function, already GREEN, NOT mocked — same pattern as
   *     `parseMovieRatingRow`/`parseTrackingV2Row`). This REMOVES
   *     `LISTS_FILE_NAME`/`lists-prod-lists.csv` from the `default` branch's
   *     effective scope — after this tranche, `default` is reached only by a
   *     genuinely unrecognized fileTag (see `FUTURE_UNKNOWN_TAG` above).
   *
   * ----------------------------------------------------------------------------
   * 5. `dispatchItem`'s temporary `case 'list-collection':` placeholder is
   *    REPLACED (not removed — the switch stays exhaustive, still ending in
   *    `default: return assertNever(item);`)
   * ----------------------------------------------------------------------------
   *   The CURRENT placeholder (`state.pendingRemaining += 1; return;`,
   *   introduced when `list-collection` was added to the `ImportItem` union
   *   ahead of its own dispatch landing) becomes:
   *
   *     case 'list-collection':
   *       await this.processListCollection(item, record, userId, listItemResolver, state);
   *       return;
   *
   * ----------------------------------------------------------------------------
   * 6. `processListCollection` — NEW private method
   * ----------------------------------------------------------------------------
   *   private async processListCollection(
   *     item: Extract<ImportItem, { kind: 'list-collection' }>,
   *     record: ImportRecordRow,
   *     userId: string,
   *     listItemResolver: ListItemResolverPort,
   *     state: PassState,
   *   ): Promise<void> {
   *     let anyTransient = false;
   *     let resolvedItems = 0;
   *     let unresolvedItems = 0;
   *
   *     for (const list of item.lists) {
   *       const { listId } = await this.deps.listWriter.findOrCreateListByName(userId, list.name);
   *       for (const listItem of list.items) {
   *         const resolution = await listItemResolver.resolveByTvdbId(listItem.tvdbId);
   *         if (resolution.outcome === 'transient') {
   *           anyTransient = true;
   *           continue;
   *         }
   *         if (resolution.outcome === 'unresolved') {
   *           unresolvedItems += 1;
   *           continue;
   *         }
   *         if (resolution.mediaType === 'show') {
   *           await this.deps.listWriter.upsertShowListItem(listId, resolution.targetId);
   *         } else {
   *           await this.deps.listWriter.upsertMovieListItem(listId, resolution.targetId);
   *         }
   *         resolvedItems += 1;
   *       }
   *     }
   *
   *     if (anyTransient) {
   *       // Mirrors every other `'transient'` branch in this file: no
   *       // `updateStatus` call, `pendingRemaining += 1` — the record stays
   *       // PENDING for a retried run. Deliberately takes PRIORITY over the
   *       // unresolvedItems>0 branch below, even when some items in the SAME
   *       // list already resolved successfully and were already written
   *       // (flush-before-mark discipline, FIX 1 lineage: writes for
   *       // ALREADY-resolved items are never rolled back — they are
   *       // idempotent, ADR-0010 — only the record's terminal status is
   *       // deferred until every item has a definitive answer).
   *       state.pendingRemaining += 1;
   *       return;
   *     }
   *     if (unresolvedItems > 0) {
   *       // The list itself AND every resolved item ARE persisted — only the
   *       // record's terminal status reflects the partial failure, exactly
   *       // like every other "some items ok, some not" scenario in this
   *       // module (e.g. `processWatchedEpisode`'s `episodeId === null`
   *       // branch never un-writes a sibling record's already-flushed watch).
   *       await this.markUnresolved(
   *         record.id,
   *         `Imported ${resolvedItems} item(s); ${unresolvedItems} unresolved.`,
   *         state,
   *       );
   *       return;
   *     }
   *     await this.deps.recordRepository.updateStatus(record.id, 'RESOLVED', null);
   *     state.processedRecords += 1;
   *   }
   *
   *   No new `PassState` field is needed — `pendingRemaining`/
   *   `unresolvedRecords`/`processedRecords` are the same three counters
   *   every other dispatch branch already mutates; `markUnresolved` already
   *   increments `unresolvedRecords` internally (see its existing
   *   implementation above `flushWatches`).
   *
   * ----------------------------------------------------------------------------
   * 7. WHY THIS FILE DOES NOT ASSERT "resolveByTvdbId called once for a
   *    repeated tvdbId" (a literal reading of "mémoïsation" might expect it)
   * ----------------------------------------------------------------------------
   * Per-tvdbId memoization is `ResolveListItemUseCase`'s OWN responsibility
   * (an internal `Map<number, ListItemResolution>`, keyed by tvdbId,
   * `resolved`/`unresolved` cached, `transient` never cached — see
   * `resolve-list-item.use-case.spec.ts`'s dedicated "memoization within a
   * single run" describe block, which pins this down exhaustively). This
   * file's `listItemResolver` mock is a "dumb" per-call lookup (same style
   * as `seriesResolver`/`movieResolver`'s mocks elsewhere in this file) —
   * it deliberately does NOT itself memoize, and `ProcessImportJobUseCase`
   * is not expected to re-implement that memoization on top: it only needs
   * to guarantee that ONE resolver instance (with its own internal cache) is
   * obtained per `execute()` call and reused for every list/item in that
   * pass — see §8's "per-run list-item resolver scope" describe block, which
   * is the correct place, at this layer, to pin that guarantee down. Testing
   * a raw call count here would either (a) pass trivially and prove nothing
   * about real memoization, since this mock has no cache to exercise, or (b)
   * push the Green-phase developer toward duplicating memoization logic
   * inside `processListCollection` itself — redundant with, and a second
   * place to keep in sync with, `ResolveListItemUseCase`'s own cache.
   *
   * ----------------------------------------------------------------------------
   * 8. DI WIRING (import.module.ts — NOT part of this spec file, but
   *    required for the fix to be real; noted here per T-e3's own scope)
   * ----------------------------------------------------------------------------
   *   - `listItemResolverFactory: () => ListItemResolverPort` — mirrors the
   *     `seriesResolverFactory`/`movieResolverFactory` factory-provider shape:
   *     inject `ResolveMediaByExternalIdUseCase` + `GetOrSyncShowUseCase` +
   *     `GetMovieDetailsUseCase` (all three already exported by `CatalogModule`)
   *     directly into the `ProcessImportJobUseCase` provider factory and build
   *     `() => new ResolveListItemUseCase({ resolveMediaByExternalId, getOrSyncShow, getMovieDetails })`
   *     inside the closure — NOT a long-lived singleton instance (same
   *     per-run memoization-leak reasoning as FIX 4 / T-d4's
   *     `movieResolverFactory`).
   *   - `listWriter: ImportListWriterPort` — register/reuse
   *     `PrismaImportListWriterRepository` (T-e3, `IMPORT_LIST_WRITER` token)
   *     as an ordinary singleton provider (no per-run memoization state, same
   *     as `favoriteWriter`/`ratingWriter` wiring) and inject it into the
   *     `ProcessImportJobUseCase` provider factory.
   * ============================================================================
   */

  describe('T-e3 — dispatch: list-collection items (lists-prod-lists.csv)', () => {
    it('creates the list, writes a resolved show item and a resolved movie item, then marks the record RESOLVED', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-list-full',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsCollectionColumns(DEFAULT_LIST_NAME, [
            tvdbArtworkUrl('series', DEFAULT_LIST_SHOW_TVDB_ID),
            tvdbArtworkUrl('movies', DEFAULT_LIST_MOVIE_TVDB_ID),
          ]),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.listWriter.findOrCreateListByName).toHaveBeenCalledWith(USER_ID, DEFAULT_LIST_NAME);
      expect(deps.listItemResolver.resolveByTvdbId).toHaveBeenCalledWith(DEFAULT_LIST_SHOW_TVDB_ID);
      expect(deps.listItemResolver.resolveByTvdbId).toHaveBeenCalledWith(DEFAULT_LIST_MOVIE_TVDB_ID);
      expect(deps.listWriter.upsertShowListItem).toHaveBeenCalledWith(`list-${DEFAULT_LIST_NAME}`, DEFAULT_SHOW_ID);
      expect(deps.listWriter.upsertMovieListItem).toHaveBeenCalledWith(`list-${DEFAULT_LIST_NAME}`, DEFAULT_MOVIE_ID);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-list-full', 'RESOLVED', null);
    });

    it('never calls upsertMovieListItem when every item in the list is a show', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-list-show-only',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsCollectionColumns(DEFAULT_LIST_NAME, [tvdbArtworkUrl('series', DEFAULT_LIST_SHOW_TVDB_ID)]),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.listWriter.upsertShowListItem).toHaveBeenCalledTimes(1);
      expect(deps.listWriter.upsertMovieListItem).not.toHaveBeenCalled();
    });

    it('never calls upsertShowListItem when every item in the list is a movie', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-list-movie-only',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsCollectionColumns(DEFAULT_LIST_NAME, [tvdbArtworkUrl('movies', DEFAULT_LIST_MOVIE_TVDB_ID)]),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.listWriter.upsertMovieListItem).toHaveBeenCalledTimes(1);
      expect(deps.listWriter.upsertShowListItem).not.toHaveBeenCalled();
    });

    it('persists the list and its resolved items, but marks the record UNRESOLVED with a note counting resolved vs unresolved items, when one item in the list fails to resolve', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-list-partial',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsCollectionColumns(DEFAULT_LIST_NAME, [
            tvdbArtworkUrl('series', DEFAULT_LIST_SHOW_TVDB_ID),
            tvdbArtworkUrl('movies', DEFAULT_LIST_MOVIE_TVDB_ID),
            tvdbArtworkUrl('series', UNCONFIGURED_LIST_TVDB_ID),
          ]),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.listWriter.findOrCreateListByName).toHaveBeenCalledWith(USER_ID, DEFAULT_LIST_NAME);
      expect(deps.listWriter.upsertShowListItem).toHaveBeenCalledWith(`list-${DEFAULT_LIST_NAME}`, DEFAULT_SHOW_ID);
      expect(deps.listWriter.upsertMovieListItem).toHaveBeenCalledWith(`list-${DEFAULT_LIST_NAME}`, DEFAULT_MOVIE_ID);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-list-partial',
        'UNRESOLVED',
        'Imported 2 item(s); 1 unresolved.',
      );
    });

    it('leaves the record PENDING (no updateStatus call) and withholds finalize when a list item resolves as transient', async () => {
      const deps = createDeps();
      deps.listItemResolutions.set(UNCONFIGURED_LIST_TVDB_ID, {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({
        id: 'record-list-transient',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsCollectionColumns(DEFAULT_LIST_NAME, [tvdbArtworkUrl('series', UNCONFIGURED_LIST_TVDB_ID)]),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.listWriter.findOrCreateListByName).toHaveBeenCalledWith(USER_ID, DEFAULT_LIST_NAME);
      expect(deps.listWriter.upsertShowListItem).not.toHaveBeenCalled();
      expect(deps.listWriter.upsertMovieListItem).not.toHaveBeenCalled();
      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('still leaves the record PENDING when ONE item in the list is transient, even though ANOTHER item in the same list already resolved and was already written', async () => {
      const deps = createDeps();
      deps.listItemResolutions.set(UNCONFIGURED_LIST_TVDB_ID, {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({
        id: 'record-list-mixed-transient',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsCollectionColumns(DEFAULT_LIST_NAME, [
            tvdbArtworkUrl('series', DEFAULT_LIST_SHOW_TVDB_ID),
            tvdbArtworkUrl('series', UNCONFIGURED_LIST_TVDB_ID),
          ]),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.listWriter.upsertShowListItem).toHaveBeenCalledWith(`list-${DEFAULT_LIST_NAME}`, DEFAULT_SHOW_ID);
      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('creates TWO separate lists from a single row whose "lists" column carries two named collections', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-two-lists',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsTwoCollectionsColumns(
            { name: 'Watchlist', artworkUrls: [tvdbArtworkUrl('series', DEFAULT_LIST_SHOW_TVDB_ID)] },
            { name: 'Favorites', artworkUrls: [tvdbArtworkUrl('movies', DEFAULT_LIST_MOVIE_TVDB_ID)] },
          ),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.listWriter.findOrCreateListByName).toHaveBeenCalledWith(USER_ID, 'Watchlist');
      expect(deps.listWriter.findOrCreateListByName).toHaveBeenCalledWith(USER_ID, 'Favorites');
      expect(deps.listWriter.upsertShowListItem).toHaveBeenCalledWith('list-Watchlist', DEFAULT_SHOW_ID);
      expect(deps.listWriter.upsertMovieListItem).toHaveBeenCalledWith('list-Favorites', DEFAULT_MOVIE_ID);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-two-lists', 'RESOLVED', null);
    });
  });

  describe('T-e3 — per-run list-item resolver scope (mirrors FIX 4 / T-d4 for list items)', () => {
    it('calls listItemResolverFactory exactly once per execute() call, regardless of how many lists/items are processed', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-list-factory',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsTwoCollectionsColumns(
            { name: 'Watchlist', artworkUrls: [tvdbArtworkUrl('series', DEFAULT_LIST_SHOW_TVDB_ID)] },
            { name: 'Favorites', artworkUrls: [tvdbArtworkUrl('movies', DEFAULT_LIST_MOVIE_TVDB_ID)] },
          ),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.listItemResolverFactory).toHaveBeenCalledTimes(1);
    });

    it('does NOT leak a resolver instance cached in a previous run — a fresh listItemResolver is obtained on each execute() call', async () => {
      const deps = createDeps();
      const firstRunResolver = {
        resolveByTvdbId: jest.fn<ListItemResolverPort['resolveByTvdbId']>(() =>
          Promise.resolve({ outcome: 'unresolved', reason: 'No TMDB match found (run 1).' }),
        ),
      };
      const secondRunResolver = {
        resolveByTvdbId: jest.fn<ListItemResolverPort['resolveByTvdbId']>(() =>
          Promise.resolve({ outcome: 'resolved', mediaType: 'show', targetId: DEFAULT_SHOW_ID, tmdbId: 1396 }),
        ),
      };
      deps.listItemResolverFactory.mockReturnValueOnce(firstRunResolver).mockReturnValueOnce(secondRunResolver);

      const columns = listsCollectionColumns(DEFAULT_LIST_NAME, [tvdbArtworkUrl('series', DEFAULT_LIST_SHOW_TVDB_ID)]);
      const rowRunOne = buildRecordRow({ id: 'record-list-run1', rawPayload: { fileTag: LISTS_TAG, columns } });
      const rowRunTwo = buildRecordRow({ id: 'record-list-run2', rawPayload: { fileTag: LISTS_TAG, columns } });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([rowRunOne]).mockResolvedValueOnce([rowRunTwo]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);
      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-list-run1',
        'UNRESOLVED',
        'Imported 0 item(s); 1 unresolved.',
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-list-run2', 'RESOLVED', null);
      expect(deps.listItemResolverFactory).toHaveBeenCalledTimes(2);
    });
  });

  describe('T-e3 — isolation: userId passed to execute() is used verbatim for list writes', () => {
    it('scopes findOrCreateListByName to the exact userId given to execute(), never something derived from the record/job', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-list-isolation',
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsCollectionColumns(DEFAULT_LIST_NAME, [tvdbArtworkUrl('series', DEFAULT_LIST_SHOW_TVDB_ID)]),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      const DISTINCT_USER_ID = 'user-distinct-list-77';
      await useCase.execute(JOB_ID, DISTINCT_USER_ID);

      expect(deps.listWriter.findOrCreateListByName).toHaveBeenCalledWith(DISTINCT_USER_ID, DEFAULT_LIST_NAME);
    });
  });

  describe('T-e3 — non-regression: other item kinds and out-of-scope fileTags are unaffected', () => {
    it('processes a tracking-v2 watched-episode row exactly as before alongside a list-collection row in the same pass, and finalizes COMPLETED once both are terminal', async () => {
      const deps = createDeps();
      const watchedRow = buildRecordRow({ id: 'record-watched-with-list', rowNumber: 1 });
      const listRow = buildRecordRow({
        id: 'record-list-with-watched',
        rowNumber: 2,
        rawPayload: {
          fileTag: LISTS_TAG,
          columns: listsCollectionColumns(DEFAULT_LIST_NAME, [tvdbArtworkUrl('movies', DEFAULT_LIST_MOVIE_TVDB_ID)]),
        },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([watchedRow, listRow]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledTimes(1);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-watched-with-list', 'RESOLVED', null);
      expect(deps.listWriter.upsertMovieListItem).toHaveBeenCalledWith(`list-${DEFAULT_LIST_NAME}`, DEFAULT_MOVIE_ID);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-list-with-watched', 'RESOLVED', null);
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 2,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });

    it('dispatches a lists-prod-lists.csv row through the real parseListsRow, not parseTrackingV2Row — an unparsable lists row is marked IGNORED exactly like any other unparsable row, and the list writer/resolver are never called', async () => {
      const deps = createDeps();
      const row = buildRecordRow({
        id: 'record-list-unparsable',
        rawPayload: { fileTag: LISTS_TAG, columns: { lists: '', objects: '', type: '' } },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValue([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-list-unparsable',
        'IGNORED',
        expect.any(String),
      );
      expect(deps.listWriter.findOrCreateListByName).not.toHaveBeenCalled();
      expect(deps.listItemResolver.resolveByTvdbId).not.toHaveBeenCalled();
    });
  });

  /**
   * ============================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — T-f4 "Refonte de la boucle : passage
   * à l'échelle + progression + robustesse" (large-scale processing loop
   * rewrite — preconditions T-f1/T-f2/T-f3 already GREEN and in production:
   * `ImportJobRepositoryPort.markProcessing` returns `Promise<boolean>`,
   * `ImportJobRepositoryPort.refreshCounters(jobId)` exists, and
   * `ImportRecordRepositoryPort.findByJobAndStatus` accepts an optional
   * third `{ afterId?, take }` keyset-pagination argument.)
   * ============================================================================
   * Everything above this block is the ALREADY-GREEN T-c4/T-d4/T-e0/T-e2/T-e3
   * contract. This block documents ONLY the delta this tranche adds. Every
   * test in the six describe blocks below is RED right now: this file will
   * not even type-check until `RESOLUTION_CHUNK_SIZE` is exported from
   * `process-import-job.use-case.ts` and `ProcessImportJobDeps['jobRepository']`
   * widens its `Pick` to include `'refreshCounters'` (see §1/§2). No
   * migration is needed — every repository method this tranche depends on
   * already exists (T-f1/T-f2/T-f3).
   *
   * ----------------------------------------------------------------------------
   * 1. NEW EXPORTED CONSTANT
   * ----------------------------------------------------------------------------
   *   export const RESOLUTION_CHUNK_SIZE = 1000;
   * A module-level constant (not part of `ProcessImportJobDeps` — this is a
   * batching/tuning knob, not a collaborator to swap in tests; every test
   * below imports it directly from `process-import-job.use-case.js` instead
   * of hardcoding the literal `1000` a second time, so the tests stay correct
   * if this value is ever retuned).
   *
   * ----------------------------------------------------------------------------
   * 2. `ProcessImportJobDeps['jobRepository']` WIDENS
   * ----------------------------------------------------------------------------
   *   jobRepository: Pick<ImportJobRepositoryPort, 'findById' | 'markProcessing' | 'finalize' | 'refreshCounters'>;
   * (everything else in `ProcessImportJobDeps` is UNCHANGED from T-e3).
   *
   * ----------------------------------------------------------------------------
   * 3. `execute()` REWRITE — keyset-paginated chunk loop (pseudo-code)
   * ----------------------------------------------------------------------------
   *   async execute(jobId, userId): Promise<void> {
   *     const job = await jobRepository.findById(jobId, userId);          // UNCHANGED (FIX 2)
   *     if (job === null) throw new ImportJobNotFoundError();             // UNCHANGED (FIX 2)
   *     if (!RUNNABLE_JOB_STATUSES.has(job.status)) return;               // UNCHANGED (FIX 3)
   *
   *     const startedAt = clock.now();
   *     await jobRepository.markProcessing(jobId, startedAt.toISOString()); // return value STILL ignored (FIX 3 resume, §7 below)
   *
   *     const seriesResolver = seriesResolverFactory();                  // UNCHANGED (FIX 4) — ONCE for the whole execute() call, reused across every chunk.
   *     const movieResolver = movieResolverFactory();                    // UNCHANGED (T-d4)  — same.
   *     const listItemResolver = listItemResolverFactory();              // UNCHANGED (T-e3)  — same.
   *
   *     const state: PassState = { processedRecords: 0, unresolvedRecords: 0, pendingRemaining: 0, watchBuckets: new Map() };
   *     let cursor: string | undefined = undefined;
   *
   *     for (;;) {
   *       const chunk = await recordRepository.findByJobAndStatus(jobId, 'PENDING', { afterId: cursor, take: RESOLUTION_CHUNK_SIZE });
   *       for (const record of chunk) {
   *         await this.processRecordSafely(record, userId, seriesResolver, movieResolver, listItemResolver, state); // §5 — NEW wrapper, see below
   *       }
   *       await this.flushWatches(userId, state);                        // NOW called once PER CHUNK (was: once for the whole pass) — §4
   *       await jobRepository.refreshCounters(jobId);                    // NEW — live progression, §3b below. Return value not otherwise used here.
   *
   *       if (chunk.length === 0 || chunk.length < RESOLUTION_CHUNK_SIZE) break; // §3a — stop condition
   *       cursor = chunk[chunk.length - 1]!.id;                          // §3a — advance the keyset cursor to the LAST id of this chunk
   *     }
   *
   *     await this.finalizeIfComplete(jobId, state);                     // REWRITTEN — §6
   *   }
   *
   * 3a. STOP CONDITION: `chunk.length === 0 || chunk.length < RESOLUTION_CHUNK_SIZE`.
   *     Note `chunk.length === 0` is strictly subsumed by `chunk.length <
   *     RESOLUTION_CHUNK_SIZE` for any positive `RESOLUTION_CHUNK_SIZE` — it
   *     is written out separately here only for readability/defensiveness
   *     (a future `RESOLUTION_CHUNK_SIZE` retuned to `0` would be a bug
   *     elsewhere, not something this loop should hang on). `cursor` starts
   *     `undefined` (first page, `afterId: undefined` — see the "keyset chunk
   *     pagination" tests below) and is advanced to the LAST record's `id`
   *     of a chunk that was NOT the terminal one.
   * 3b. LIVE PROGRESSION: `refreshCounters(jobId)` is called after EVERY
   *     chunk's `flushWatches` — including the LAST chunk, right before the
   *     loop's stop check. This means `finalizeIfComplete` (§6) can safely
   *     make its OWN `refreshCounters` call (or, at the green-phase
   *     developer's discretion, reuse the value from this last per-chunk
   *     call instead of re-fetching — both are valid, see §6's note on this;
   *     no test below distinguishes between the two strategies, both are
   *     observably identical since `refreshCounters` is idempotent/pure-read
   *     from the caller's perspective).
   *
   * ----------------------------------------------------------------------------
   * 4. `flushWatches` — now called ONCE PER CHUNK, buffer cleared after
   * ----------------------------------------------------------------------------
   * TODAY'S SHAPE (T-c4/FIX 1): `flushWatches` is called ONCE, after the
   * whole `for (const record of records)` loop, for the ENTIRE pass. Under
   * T-f4's chunked loop, keeping that single-call-at-the-very-end shape would
   * mean `state.watchBuckets` grows UNBOUNDED across every chunk of a
   * multi-million-row import — defeating the whole point of chunking
   * (bounded memory). REQUIRED CHANGE: `flushWatches` is called at the end of
   * EVERY chunk iteration (see the pseudo-code above), and — this is the
   * important part beyond just "call it more often" — it must CLEAR the
   * buffer it just flushed:
   *   private async flushWatches(userId: string, state: PassState): Promise<void> {
   *     if (state.watchBuckets.size === 0) return;
   *     const buckets = Array.from(state.watchBuckets.values());
   *     const watches = buckets.map(({ episodeId, watchedAt }) => ({ episodeId, watchedAt }));
   *     await this.deps.watchWriter.markManyWatched(userId, watches);
   *     for (const bucket of buckets) {
   *       for (const recordId of bucket.recordIds) {
   *         await this.markResolved(recordId, state);
   *       }
   *     }
   *     state.watchBuckets.clear();   // NEW — bounds memory, and ensures chunk N+1's flush only ever contains chunk N+1's own watches.
   *   }
   * The FIX 1 invariant (flush-before-mark: `markManyWatched` awaited BEFORE
   * any contributing record's `updateStatus('RESOLVED', ...)`, and if it
   * rejects NO contributing record from that chunk is marked RESOLVED) is
   * UNCHANGED — it now simply applies PER CHUNK instead of per whole pass.
   * If a chunk's `markManyWatched` rejects, the error propagates out of
   * `execute()` exactly as before (uncaught — this is a batched-write
   * failure, not a per-record concern, so it deliberately does NOT go through
   * §5's per-record `try`/`catch`), leaving that chunk's contributing records
   * `PENDING` for a safe retry and any ALREADY-flushed EARLIER chunk's writes
   * intact (they already committed).
   *
   * ----------------------------------------------------------------------------
   * 5. PER-RECORD ERROR ISOLATION — `processRecordSafely` (NEW wrapper) +
   *    `markUnresolvedUnexpected` (NEW method)
   * ----------------------------------------------------------------------------
   * TODAY'S BUG: `processRecord` (called directly, unwrapped, inside the
   * per-record loop) has no `try`/`catch` of its own. Any genuinely
   * unexpected exception — a bug in a resolver adapter, a malformed payload
   * that slips past `isTrackingV2Payload`'s structural check, a network
   * client throwing synchronously instead of rejecting — propagates straight
   * out of `execute()`, aborting the ENTIRE pass (including every record
   * after the failing one, in this chunk AND every later chunk) and leaving
   * the job stuck `PROCESSING` (no `finalize` ever runs) until a human
   * intervenes. One bad row can freeze an entire large-scale import.
   *
   * REQUIRED FIX — wrap EACH record's processing in its own `try`/`catch`:
   *   private async processRecordSafely(record, userId, seriesResolver, movieResolver, listItemResolver, state): Promise<void> {
   *     try {
   *       await this.processRecord(record, userId, seriesResolver, movieResolver, listItemResolver, state);
   *     } catch (err) {
   *       await this.markUnresolvedUnexpected(record.id, err, state);
   *     }
   *   }
   *
   *   private async markUnresolvedUnexpected(recordId: string, err: unknown, state: PassState): Promise<void> {
   *     const errorClassName = err instanceof Error ? err.constructor.name : 'UnknownError';
   *     await this.markUnresolved(recordId, `Unexpected error during processing: ${errorClassName}`, state);
   *   }
   *
   * CRITICAL — PII-SAFE, NO RAW MESSAGE/STACK: the persisted
   * `resolutionNote` MUST contain ONLY the error's CLASS NAME (e.g.
   * `TypeError`, `RangeError`), NEVER `err.message` or `err.stack` — a raw
   * exception message from a third-party client (TMDB, a DB driver) could
   * echo back request payload fragments, connection strings, or other
   * operator-only internals into a field the IMPORTING USER can read via
   * `GetImportJobUseCase`'s per-record report (T-g). This mirrors the same
   * "never leak internals to the user" discipline already implicit in every
   * OTHER `markUnresolved` reason in this file (all of them are
   * domain-crafted strings, never raw driver errors). Full `err` (message +
   * stack) SHOULD still reach structured logs (pino) for operator
   * debugging — that is a LOGGING concern, orthogonal to this use-case's pure
   * unit tests, and is NOT asserted here (no logger port exists in
   * `ProcessImportJobDeps` — out of this tranche's scope, flagged for a
   * later observability tranche if not already covered elsewhere).
   *
   * SCOPE — genuinely UNEXPECTED exceptions only, NOT modeled outcomes: this
   * `try`/`catch` must NOT change behavior for the existing, already-modeled
   * `'transient'` resolver outcome (`state.pendingRemaining += 1`, record
   * stays `PENDING`, no exception involved at all — resolvers report
   * `transient` as a normal RETURN VALUE, `{ outcome: 'transient', reason }`,
   * never by throwing). Only a resolver/writer that THROWS (or returns a
   * rejected Promise) synchronously-unexpectedly is caught here. See the
   * dedicated non-regression test below proving a `'transient'` outcome is
   * NOT routed through this new path.
   *
   * WHERE THIS SITS RELATIVE TO FIX 1's BATCHED FLUSH: `processRecordSafely`
   * wraps `processRecord` ONLY — a `watched-episode` item that resolves
   * successfully still just BUFFERS its watch (no exception, no early
   * markResolved); it is `flushWatches`' OWN `markManyWatched` call (§4
   * above) that is deliberately left OUTSIDE any per-record `try`/`catch`
   * (a batched-write failure is not a "this one record is broken" situation,
   * it legitimately means retry the whole chunk).
   *
   * ----------------------------------------------------------------------------
   * 6. `finalizeIfComplete` REWRITE — authoritative counters from `refreshCounters`
   * ----------------------------------------------------------------------------
   * TODAY'S SHAPE: `finalizeIfComplete` gates on `state.pendingRemaining ===
   * 0` and, when finalizing, sources BOTH `processedRecords` and
   * `unresolvedRecords` from `state` — counters LOCAL to this one `execute()`
   * call. This is already flagged as a known gap in the FIX 3 addendum above
   * ("cross-pass accumulation gap") for a job resumed across two separate
   * non-empty passes. T-f4 closes that gap now that `refreshCounters` exists:
   *
   *   private async finalizeIfComplete(jobId: string, state: PassState): Promise<void> {
   *     if (state.pendingRemaining > 0) return;                          // UNCHANGED gate — still computed locally, per this pass (R5).
   *     const counters = await this.deps.jobRepository.refreshCounters(jobId); // NEW — authoritative, DB-computed, works across multiple passes.
   *     await this.deps.jobRepository.finalize(jobId, {
   *       status: counters.unresolvedRecords > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED',
   *       processedRecords: counters.processedRecords,                   // SOURCED FROM refreshCounters, not state.processedRecords.
   *       unresolvedRecords: counters.unresolvedRecords,                 // SOURCED FROM refreshCounters, not state.unresolvedRecords.
   *       completedAt: this.deps.clock.now().toISOString(),
   *     });
   *   }
   *
   * DECISION (validated, documented here per the task's request — "tranche
   * et documente"): use `refreshCounters`'s values for BOTH counters, not a
   * mix of `state` and `refreshCounters`. Rationale: `state` only ever
   * reflects what THIS `execute()` call itself touched; a job resumed across
   * N passes (some records transient in pass 1, resolved in pass 2) would
   * have pass 2's `state.processedRecords` under-report the job's TRUE
   * total — exactly the gap flagged in the FIX 3 addendum. `refreshCounters`
   * recomputes from the `ImportRecord` table itself (COUNT of RESOLVED /
   * UNRESOLVED rows for the job), so it is correct regardless of how many
   * prior passes contributed. `state.pendingRemaining` is NOT replaced by
   * anything from `refreshCounters` — it remains the local, per-pass "did
   * this pass leave anything genuinely unfinished" gate (R5), since
   * `refreshCounters` has no notion of "still PENDING because of a transient
   * error this pass" versus "still PENDING because a later tranche's fileTag
   * hasn't landed yet" — both are just absent from its COUNT, and `state`
   * is what already correctly distinguishes "this pass is done" from "this
   * pass left something behind" (untouched from FIX 3/R5).
   * Practical consequence for THIS FILE's existing tests: because every
   * EXISTING single-`execute()`-call test's `recordRepository.updateStatus`
   * calls are the ONLY source of truth `refreshCounters`'s test-double
   * default reads from (see `createDeps()`'s `recordStatuses` map above),
   * and that default recomputes the exact same tallies `state` would have
   * held for a single, non-resumed pass, EVERY pre-existing `finalize`
   * assertion in this file continues to pass completely unmodified — only
   * the T-f4 tests below that explicitly override
   * `deps.jobRepository.refreshCounters`'s return value exercise the
   * "authoritative, possibly different from this pass alone" behavior this
   * rewrite actually adds.
   *
   * ----------------------------------------------------------------------------
   * 7. RESUME — `markProcessing`'s boolean return stays ignored (unchanged from T-f1)
   * ----------------------------------------------------------------------------
   * T-f1 already widened `markProcessing` to `Promise<boolean>` (`true` only
   * when THIS call won the PENDING -> PROCESSING transition). T-f4 does NOT
   * change how `execute()` uses it: the return value is still discarded
   * (`await this.deps.jobRepository.markProcessing(...)`, no `if`). A job
   * already `PROCESSING` (picked up again by a retry/resume trigger, or by
   * the boot-time `findAllRunnable` sweep documented on
   * `ImportJobRepositoryPort`) still runs the FULL normal flow — chunked
   * loop, per-chunk flush/refreshCounters, final `finalizeIfComplete` — no
   * special-casing, no double-finalize risk (finalize is still gated purely
   * on `pendingRemaining === 0` for THIS pass, same as always). See the
   * dedicated "resume" test below.
   * ============================================================================
   */

  describe('T-f4 — keyset chunk pagination (RESOLUTION_CHUNK_SIZE)', () => {
    it('keyset-paginates across chunks with an ascending afterId cursor set to the previous chunk\'s LAST record id, and processes every record from every chunk', async () => {
      const deps = createDeps();
      const firstChunk = buildFollowedSeriesRows(RESOLUTION_CHUNK_SIZE, 1, 'record-page1');
      const secondChunk = buildFollowedSeriesRows(5, RESOLUTION_CHUNK_SIZE + 1, 'record-page2');
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce(firstChunk).mockResolvedValueOnce(secondChunk);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledTimes(2);
      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenNthCalledWith(1, JOB_ID, 'PENDING', {
        afterId: undefined,
        take: RESOLUTION_CHUNK_SIZE,
      });
      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenNthCalledWith(2, JOB_ID, 'PENDING', {
        afterId: firstChunk[firstChunk.length - 1]!.id,
        take: RESOLUTION_CHUNK_SIZE,
      });
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledTimes(RESOLUTION_CHUNK_SIZE + 5);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(firstChunk[0]!.id, 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        secondChunk[secondChunk.length - 1]!.id,
        'RESOLVED',
        null,
      );
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: RESOLUTION_CHUNK_SIZE + 5,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });

    it('does not issue a second findByJobAndStatus call when the first page is already shorter than RESOLUTION_CHUNK_SIZE', async () => {
      const deps = createDeps();
      const row = buildRecordRow({ id: 'record-single-chunk' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledTimes(1);
    });

    it('stops the pass as soon as a page comes back empty, even right after a full-size preceding chunk', async () => {
      const deps = createDeps();
      const firstChunk = buildFollowedSeriesRows(RESOLUTION_CHUNK_SIZE, 1, 'record-full');
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce(firstChunk).mockResolvedValueOnce([]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledTimes(2);
      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenNthCalledWith(2, JOB_ID, 'PENDING', {
        afterId: firstChunk[firstChunk.length - 1]!.id,
        take: RESOLUTION_CHUNK_SIZE,
      });
      expect(deps.jobRepository.finalize).toHaveBeenCalledTimes(1);
    });
  });

  describe('T-f4 — live progression: refreshCounters called after each chunk', () => {
    it('calls jobRepository.refreshCounters(jobId) after each chunk is processed and flushed, BEFORE the next page is even fetched — progress is visible mid-pass, not only at the very end', async () => {
      const deps = createDeps();
      const firstChunk = buildFollowedSeriesRows(RESOLUTION_CHUNK_SIZE, 1, 'record-progress1');
      const secondChunk = buildFollowedSeriesRows(3, RESOLUTION_CHUNK_SIZE + 1, 'record-progress2');
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce(firstChunk).mockResolvedValueOnce(secondChunk);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      // At least once per chunk (2 chunks here); whether finalizeIfComplete
      // ALSO makes its own extra call at the end (§6 of the NOTE above
      // deliberately leaves this an implementation detail) is not asserted —
      // only the lower bound and the mid-pass ordering are.
      expect(deps.jobRepository.refreshCounters).toHaveBeenCalledWith(JOB_ID);
      expect(deps.jobRepository.refreshCounters.mock.calls.length).toBeGreaterThanOrEqual(2);
      const firstRefreshOrder = deps.jobRepository.refreshCounters.mock.invocationCallOrder[0]!;
      const secondPageFetchOrder = deps.recordRepository.findByJobAndStatus.mock.invocationCallOrder[1]!;
      expect(firstRefreshOrder).toBeLessThan(secondPageFetchOrder);
    });
  });

  describe('T-f4 — flush per chunk (bounded memory) with FIX 1 ordering preserved', () => {
    it('flushes markManyWatched once PER chunk — the watch buffer does not accumulate across chunk boundaries, and each chunk\'s flush is fetched/awaited BEFORE the next page is requested', async () => {
      const deps = createDeps();
      const firstChunk = buildWatchedEpisodeRows(RESOLUTION_CHUNK_SIZE, 1, 'record-watch-chunk1');
      const secondChunk = buildWatchedEpisodeRows(3, RESOLUTION_CHUNK_SIZE + 1, 'record-watch-chunk2');
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce(firstChunk).mockResolvedValueOnce(secondChunk);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.watchWriter.markManyWatched).toHaveBeenCalledTimes(2);
      const [, firstFlushedWatches] = deps.watchWriter.markManyWatched.mock.calls[0]!;
      const [, secondFlushedWatches] = deps.watchWriter.markManyWatched.mock.calls[1]!;
      expect(firstFlushedWatches).toHaveLength(RESOLUTION_CHUNK_SIZE);
      expect(secondFlushedWatches).toHaveLength(3);

      const firstFlushOrder = deps.watchWriter.markManyWatched.mock.invocationCallOrder[0]!;
      const secondPageFetchOrder = deps.recordRepository.findByJobAndStatus.mock.invocationCallOrder[1]!;
      expect(firstFlushOrder).toBeLessThan(secondPageFetchOrder);
    });

    it('still marks every contributing record RESOLVED only AFTER its own chunk\'s markManyWatched flush succeeds (FIX 1 invariant, now scoped per-chunk)', async () => {
      const deps = createDeps();
      const chunk = buildWatchedEpisodeRows(5, 1, 'record-watch-order');
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce(chunk);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      const flushOrder = deps.watchWriter.markManyWatched.mock.invocationCallOrder[0]!;
      const updateStatusOrders = deps.recordRepository.updateStatus.mock.invocationCallOrder;
      expect(updateStatusOrders.length).toBe(5);
      expect(updateStatusOrders.every((order) => order > flushOrder)).toBe(true);
    });
  });

  describe('T-f4 — per-record error isolation (unexpected exceptions vs modeled transient outcomes)', () => {
    it('isolates a per-record unexpected exception: marks ONLY the failing record UNRESOLVED with a PII-safe reason naming the error CLASS (not its raw message), and still processes the other records in the same chunk', async () => {
      const deps = createDeps();
      const boomTitle = 'Boom Movie (throws)';
      const rawMessage = 'Simulated unexpected TMDB client crash with a raw stack trace nobody outside ops should see';
      deps.movieResolutions.set(movieResolutionKey('Movie A', DEFAULT_MOVIE_YEAR), {
        outcome: 'resolved',
        movieId: 'movie-a',
        movieTmdbId: 1,
      });
      deps.movieResolutions.set(movieResolutionKey('Movie C', DEFAULT_MOVIE_YEAR), {
        outcome: 'resolved',
        movieId: 'movie-c',
        movieTmdbId: 3,
      });
      const defaultResolveByTitle = deps.movieResolver.resolveByTitle.getMockImplementation()!;
      deps.movieResolver.resolveByTitle.mockImplementation((title, year) => {
        if (title === boomTitle) {
          throw new TypeError(rawMessage);
        }
        return defaultResolveByTitle(title, year);
      });

      const rowA = buildRecordRow({
        id: 'record-a',
        rowNumber: 1,
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ movie_name: 'Movie A' }) },
      });
      const rowBoom = buildRecordRow({
        id: 'record-boom',
        rowNumber: 2,
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ movie_name: boomTitle }) },
      });
      const rowC = buildRecordRow({
        id: 'record-c',
        rowNumber: 3,
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ movie_name: 'Movie C' }) },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([rowA, rowBoom, rowC]);
      const useCase = createUseCase(deps);

      await expect(useCase.execute(JOB_ID, USER_ID)).resolves.toBeUndefined();

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-a', 'RESOLVED', null);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-c', 'RESOLVED', null);
      const boomCall = deps.recordRepository.updateStatus.mock.calls.find((call) => call[0] === 'record-boom');
      expect(boomCall).toBeDefined();
      expect(boomCall![1]).toBe('UNRESOLVED');
      expect(boomCall![2]).toContain('TypeError');
      expect(boomCall![2]).not.toContain(rawMessage);
      // The pass is not aborted: finalize still fires, and the failing
      // record's UNRESOLVED status is reflected in the authoritative count.
      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED_WITH_ERRORS',
        processedRecords: 2,
        unresolvedRecords: 1,
        completedAt: NOW_ISO,
      });
    });

    it('does NOT route a modeled transient resolver outcome through the unexpected-error path — a transient still leaves the record PENDING with no updateStatus call at all', async () => {
      const deps = createDeps();
      deps.seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({
        id: 'record-transient-not-exception',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([row]);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.updateStatus).not.toHaveBeenCalled();
      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });

    it('continues to the NEXT chunk after an unexpected exception in the current chunk — the per-chunk pagination loop is not aborted', async () => {
      const deps = createDeps();
      const boomTitle = 'Boom Movie (throws, chunk boundary)';
      const defaultResolveByTitle = deps.movieResolver.resolveByTitle.getMockImplementation()!;
      deps.movieResolver.resolveByTitle.mockImplementation((title, year) => {
        if (title === boomTitle) {
          throw new TypeError('Simulated unexpected TMDB client crash');
        }
        return defaultResolveByTitle(title, year);
      });

      const restOfFirstChunk = buildFollowedSeriesRows(RESOLUTION_CHUNK_SIZE - 1, 1, 'record-chunk1-ok');
      const boomRow = buildRecordRow({
        id: 'record-boom-chunk1',
        rowNumber: RESOLUTION_CHUNK_SIZE,
        rawPayload: { fileTag: MOVIE_TAG, columns: movieColumns({ movie_name: boomTitle }) },
      });
      const secondChunk = [buildRecordRow({ id: 'record-ok-chunk2' })];
      deps.recordRepository.findByJobAndStatus
        .mockResolvedValueOnce([...restOfFirstChunk, boomRow])
        .mockResolvedValueOnce(secondChunk);
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledTimes(2);
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith(
        'record-boom-chunk1',
        'UNRESOLVED',
        expect.stringContaining('TypeError'),
      );
      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-ok-chunk2', 'RESOLVED', null);
    });
  });

  describe('T-f4 — finalize derives its authoritative counters from refreshCounters, not the local PassState tally', () => {
    it('finalizes using the processedRecords/unresolvedRecords returned by refreshCounters, even when they differ from what this single pass alone processed (cross-pass accumulation)', async () => {
      const deps = createDeps();
      const row = buildRecordRow({ id: 'record-single-pass' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([row]);
      // This pass alone only touches ONE record (would locally tally
      // processedRecords=1, unresolvedRecords=0), but the authoritative,
      // DB-computed total (simulating two EARLIER passes' worth of already
      // -persisted counters) reports far more — proving finalize sources
      // its numbers from THIS call's return value, not from state.
      deps.jobRepository.refreshCounters.mockResolvedValue({ processedRecords: 5, unresolvedRecords: 2 });
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED_WITH_ERRORS',
        processedRecords: 5,
        unresolvedRecords: 2,
        completedAt: NOW_ISO,
      });
    });

    it('finalizes COMPLETED (not COMPLETED_WITH_ERRORS) when refreshCounters reports zero unresolved records', async () => {
      const deps = createDeps();
      const row = buildRecordRow({ id: 'record-single-pass-clean' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([row]);
      deps.jobRepository.refreshCounters.mockResolvedValue({ processedRecords: 5, unresolvedRecords: 0 });
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.finalize).toHaveBeenCalledWith(JOB_ID, {
        status: 'COMPLETED',
        processedRecords: 5,
        unresolvedRecords: 0,
        completedAt: NOW_ISO,
      });
    });

    it('does NOT call finalize when this pass leaves pendingRemaining > 0, even if refreshCounters would report zero unresolved records', async () => {
      const deps = createDeps();
      deps.seriesResolutions.set(DEFAULT_SHOW_TVDB_ID, {
        outcome: 'transient',
        reason: 'TMDB provider error during match.',
      });
      const row = buildRecordRow({
        id: 'record-still-pending',
        rawPayload: { fileTag: TRACKING_V2_TAG, columns: followedSeriesColumns() },
      });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([row]);
      deps.jobRepository.refreshCounters.mockResolvedValue({ processedRecords: 0, unresolvedRecords: 0 });
      const useCase = createUseCase(deps);

      await useCase.execute(JOB_ID, USER_ID);

      expect(deps.jobRepository.finalize).not.toHaveBeenCalled();
    });
  });

  describe('T-f4 — resume: markProcessing\'s boolean return value is still ignored', () => {
    it('proceeds with the normal flow even when markProcessing resolves false (job already PROCESSING from a concurrent/prior call) — no throw, no double-finalize, no stuck job', async () => {
      const deps = createDeps();
      deps.jobRepository.markProcessing.mockResolvedValueOnce(false);
      deps.jobRepository.findById.mockResolvedValue(buildJobRecord({ status: 'PROCESSING' }));
      const row = buildRecordRow({ id: 'record-resume-false' });
      deps.recordRepository.findByJobAndStatus.mockResolvedValueOnce([row]);
      const useCase = createUseCase(deps);

      await expect(useCase.execute(JOB_ID, USER_ID)).resolves.toBeUndefined();

      expect(deps.recordRepository.updateStatus).toHaveBeenCalledWith('record-resume-false', 'RESOLVED', null);
      expect(deps.jobRepository.finalize).toHaveBeenCalledTimes(1);
    });
  });
});
