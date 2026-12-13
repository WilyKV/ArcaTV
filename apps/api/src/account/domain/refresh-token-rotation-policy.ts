import type { RefreshTokenRecord as FullRefreshTokenRecord } from './refresh-token.record.js';

/**
 * Pure decision logic for refresh-token rotation/reuse-detection (no I/O).
 * The application layer loads the record by tokenHash and acts on the
 * returned decision (InitialPrompt.md §10 "rotation des refresh tokens").
 *
 * This policy never needs `userId`, so it derives its own working type from
 * the canonical `RefreshTokenRecord` (single source of truth in
 * refresh-token.record.ts) rather than redeclaring the shared fields.
 */
export type RefreshTokenRecord = Omit<FullRefreshTokenRecord, 'userId'>;

export type RefreshTokenRotationDecision =
  | { outcome: 'rotate'; token: RefreshTokenRecord }
  | { outcome: 'reuse-detected'; familyId: string }
  | { outcome: 'invalid' }
  | { outcome: 'expired' };

export class RefreshTokenRotationPolicy {
  evaluate(storedToken: RefreshTokenRecord | null, now: Date): RefreshTokenRotationDecision {
    if (storedToken === null) {
      return { outcome: 'invalid' };
    }

    // Revocation takes priority over expiry: a replayed, already-rotated
    // token is a reuse signal even if it would also be expired by now —
    // *unless* this caller's own clock reading was taken no later than the
    // moment the conflicting revocation was committed (see
    // `looksConcurrentWithRevocation`), in which case this is an ordinary
    // race between two legitimate simultaneous requests, not a replay.
    if (storedToken.revokedAt !== null && !this.looksConcurrentWithRevocation(storedToken.revokedAt, now)) {
      return { outcome: 'reuse-detected', familyId: storedToken.familyId };
    }

    if (storedToken.expiresAt.getTime() < now.getTime()) {
      return { outcome: 'expired' };
    }

    return { outcome: 'rotate', token: storedToken };
  }

  /**
   * Two legitimate concurrent /auth/refresh calls presenting the SAME
   * still-valid token can both reach this check before either has written
   * anything; the loser's application-level read then happens to observe
   * the winner's already-committed revocation a few milliseconds later.
   * Without this check, that ordinary race would be indistinguishable from
   * a genuine stale-token replay and would revoke the whole family —
   * destroying the winner's brand-new, legitimate session over a benign
   * race (InitialPrompt.md §10).
   *
   * `now` is captured by the caller at the very start of its own request,
   * before any I/O of its own. For two requests dispatched at essentially
   * the same instant, the loser's `now` therefore lands at or before the
   * winner's commit timestamp (a full request + DB transaction always
   * takes measurably longer than the sub-millisecond gap between two
   * concurrently-dispatched clock reads). A request that instead arrives
   * strictly *after* a prior, already-completed rotation — like a
   * deliberate replay of an old token — has its `now` reading taken well
   * after that commit, and is correctly reported as reuse. This needs no
   * arbitrary grace-period constant: it falls directly out of "did my own
   * clock reading happen no later than yours".
   */
  private looksConcurrentWithRevocation(revokedAt: Date, now: Date): boolean {
    return now.getTime() <= revokedAt.getTime();
  }
}
