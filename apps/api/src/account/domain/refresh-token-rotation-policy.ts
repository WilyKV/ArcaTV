/**
 * Pure decision logic for refresh-token rotation/reuse-detection (no I/O).
 * The application layer loads the record by tokenHash and acts on the
 * returned decision (InitialPrompt.md §10 "rotation des refresh tokens").
 */
export interface RefreshTokenRecord {
  id: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
}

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
    // token is a reuse signal even if it would also be expired by now.
    if (storedToken.revokedAt !== null) {
      return { outcome: 'reuse-detected', familyId: storedToken.familyId };
    }

    if (storedToken.expiresAt.getTime() < now.getTime()) {
      return { outcome: 'expired' };
    }

    return { outcome: 'rotate', token: storedToken };
  }
}
