import { describe, expect, it } from '@jest/globals';

import { UnknownTvTimeFollowStatusError } from './errors.js';
import { mapTvTimeStatusToTrackStatus } from './tvtime-status-to-track-status.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-c3 (status mapping)
 * ============================================================================
 * Pure domain function, no I/O, no Prisma, no NestJS DI — mirrors the style
 * of `apps/api/src/import/domain/parsing/tracking-v2.parser.ts` (no
 * dependency injection: a plain exported function).
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   // apps/api/src/import/domain/tvtime-status-to-track-status.ts
 *   import type { TrackStatus } from '@bingelog/shared';
 *
 *   export function mapTvTimeStatusToTrackStatus(tvTimeStatus: string): TrackStatus
 *
 * SOURCE OF THE INPUT VALUES: the parser (`resolveFollowStatus` in
 * `domain/parsing/tracking-v2.parser.ts`) only ever produces one of
 * `'following' | 'archived' | 'for-later'` (see `ImportItem`'s
 * `'followed-series'` variant, `domain/model/import-item.ts`). The parameter
 * here is typed as a plain `string`, NOT that narrower literal union — same
 * "plain string at this internal boundary" convention already used by
 * `apps/api/src/tracking/application/tracked-item.ts` (`TrackedItemRecord.status:
 * string`) — because an `ImportItem` may be round-tripped through
 * `ImportRecord.rawPayload` (a Prisma `Json` column, see schema.prisma) on a
 * resumed/reprocessed import job (T-c1's `findByJobAndStatus('PENDING')`
 * crash-recovery cursor): at that point the compiler can no longer prove the
 * value is one of the three known literals, so the mapping function must
 * defend itself at runtime instead of trusting the caller's TypeScript type.
 *
 * MAPPING TABLE (source of truth: user-validated decision, this tranche):
 *   'following'  -> TrackStatus.WATCHING
 *   'for-later'  -> TrackStatus.PLANNED
 *   'archived'   -> TrackStatus.PAUSED
 *
 * Values confirmed against the REAL enums (not memory):
 *   - `apps/api/prisma/schema.prisma`'s `enum TrackStatus` currently has
 *     PLANNED / WATCHING / PAUSED / COMPLETED / DROPPED — PAUSED already
 *     exists in the Prisma schema (no migration needed for this tranche).
 *   - `packages/shared/src/enums/track-status.enum.ts` exports the same five
 *     values via a `TrackStatus` const object + `type TrackStatus`.
 *   - `domain/parsing/tracking-v2.parser.ts`'s `resolveFollowStatus` produces
 *     exactly `'following' | 'archived' | 'for-later'` (never anything else)
 *     for a syntactically well-formed `user-series-*` row.
 *
 * UNKNOWN-VALUE DECISION — THROW, not a silent WATCHING fallback:
 *   Two options were on the table:
 *     (a) fallback to TrackStatus.WATCHING for any unrecognized string;
 *     (b) throw a dedicated domain error.
 *   This spec locks in (b). Rationale: InitialPrompt.md §5 / CLAUDE.md
 *   priority #1 ("Fiabilité de l'import": "garantir que l'export GDPR TV Time
 *   s'intègre sans perte de données") and the project-wide rule "signaler, ne
 *   jamais supprimer silencieusement" — a silent WATCHING fallback would be
 *   WORSE than a dropped row: it actively fabricates a wrong, but
 *   plausible-looking, tracking status for the user's library (e.g. a show
 *   the user explicitly archived on TV Time would silently reappear as
 *   "currently watching"), and nothing downstream would ever flag that this
 *   happened. Throwing lets the T-c4 orchestrator catch it and record the
 *   row as `UNRESOLVED` (via `ImportRecordRepositoryPort.updateStatus`,
 *   already wired in T-c1) — visible to the user in the import report,
 *   exactly the "signaler" half of the rule. This also matches the existing
 *   precedent of `TrackedItemInvariantViolationError`
 *   (apps/api/src/tracking/domain/errors.ts): an impossible-in-practice
 *   input fails loudly and by name instead of being silently coerced.
 *
 *   // apps/api/src/import/domain/errors.ts — ADD (do not replace existing
 *   // exports):
 *   export class UnknownTvTimeFollowStatusError extends Error {
 *     readonly code = 'UNKNOWN_TVTIME_FOLLOW_STATUS';
 *
 *     constructor() {
 *       super('Unrecognized TV Time follow status.');
 *       this.name = 'UnknownTvTimeFollowStatusError';
 *     }
 *   }
 *   (No caller-supplied input in the constructor/message, same
 *   anti-enumeration-flavored convention as every other class in this file —
 *   even though this isn't a BOLA/IDOR concern, it mirrors
 *   `TrackedItemInvariantViolationError`'s "no caller-supplied input"
 *   shape exactly, per this file's own header doc comment.)
 * ============================================================================
 */

describe('mapTvTimeStatusToTrackStatus', () => {
  it('maps "following" to WATCHING', () => {
    const result = mapTvTimeStatusToTrackStatus('following');

    expect(result).toBe('WATCHING');
  });

  it('maps "for-later" to PLANNED', () => {
    const result = mapTvTimeStatusToTrackStatus('for-later');

    expect(result).toBe('PLANNED');
  });

  it('maps "archived" to PAUSED', () => {
    const result = mapTvTimeStatusToTrackStatus('archived');

    expect(result).toBe('PAUSED');
  });

  it('throws UnknownTvTimeFollowStatusError for a value outside the known three (defensive, not silently defaulted)', () => {
    expect(() => mapTvTimeStatusToTrackStatus('some-future-tvtime-status')).toThrow(
      UnknownTvTimeFollowStatusError,
    );
  });

  it('throws UnknownTvTimeFollowStatusError for an empty string', () => {
    expect(() => mapTvTimeStatusToTrackStatus('')).toThrow(UnknownTvTimeFollowStatusError);
  });

  it('is case-sensitive — "Following" (capitalized) is NOT silently normalized, it throws', () => {
    // Guards against a well-intentioned but wrong "helpful" normalization
    // (e.g. `.toLowerCase()`) being added later: the parser's own output
    // (`resolveFollowStatus`) is always exactly lowercase, so any other
    // casing reaching this function signals a real anomaly upstream and
    // must be reported, not silently accepted.
    expect(() => mapTvTimeStatusToTrackStatus('Following')).toThrow(UnknownTvTimeFollowStatusError);
  });

  it('never returns COMPLETED or DROPPED — those TrackStatus values have no TV Time follow-status source', () => {
    // Documents an intentional scope boundary: 'watched-episode' rows (a
    // DIFFERENT ImportItem kind, handled by the T-c4 orchestrator via
    // EpisodeLocatorPort/ImportWatchWriterPort, not this function) are what
    // eventually drive completion — this pure mapper only ever sees the
    // three follow-status strings and must never invent COMPLETED/DROPPED
    // out of thin air.
    const results = [
      mapTvTimeStatusToTrackStatus('following'),
      mapTvTimeStatusToTrackStatus('for-later'),
      mapTvTimeStatusToTrackStatus('archived'),
    ];

    expect(results).not.toContain('COMPLETED');
    expect(results).not.toContain('DROPPED');
  });
});
