import { describe, expect, it, jest } from '@jest/globals';

import { ImportJobNotFoundError } from '../../domain/errors.js';
import { mapTvTimeStatusToTrackStatus } from '../../domain/tvtime-status-to-track-status.js';
import { CLOCK, type ClockPort } from '../ports/clock.port.js';
import { EPISODE_LOCATOR, type EpisodeLocatorPort } from '../ports/episode-locator.port.js';
import {
  IMPORT_JOB_REPOSITORY,
  type ImportJobRecord,
  type ImportJobRepositoryPort,
} from '../ports/import-job-repository.port.js';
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
    createdAt: NOW_ISO,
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
    // FIX 2/FIX 3: defaults to a job OWNED by USER_ID in the retryable
    // 'PENDING' status, so every pre-existing test below (which never
    // overrides findById) keeps exercising the normal processing flow.
    findById: jest.fn<ImportJobRepositoryPort['findById']>((_jobId: string, _userId: string) =>
      Promise.resolve(buildJobRecord()),
    ),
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

  // FIX 4: `seriesResolverFactory` is what ProcessImportJobUseCaseDeps now
  // requires (see the ADDENDUM note). By default it always returns the SAME
  // `seriesResolver` mock object, so every pre-existing assertion against
  // `deps.seriesResolver.resolveByTvdbId` keeps working unchanged. Only the
  // dedicated "per-run series resolver scope" tests below override this
  // mock's return value per call to prove the orchestrator asks for (and
  // uses) a fresh resolver on every `execute()`.
  const seriesResolverFactory = jest.fn<() => SeriesResolverPort>(() => seriesResolver);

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

  return {
    jobRepository,
    recordRepository,
    seriesResolver,
    seriesResolverFactory,
    episodeLocator,
    watchWriter,
    clock,
    seriesResolutions,
    episodeIds,
  };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ProcessImportJobUseCase {
  return new ProcessImportJobUseCase({
    jobRepository: deps.jobRepository,
    recordRepository: deps.recordRepository,
    seriesResolverFactory: deps.seriesResolverFactory,
    episodeLocator: deps.episodeLocator,
    watchWriter: deps.watchWriter,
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
});
