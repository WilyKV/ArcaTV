/**
 * Single source of truth for the shape of a persisted refresh-token row, as
 * seen by the domain and application layers. Previously redeclared
 * independently in refresh.use-case.ts, refresh-token-rotation-policy.ts and
 * prisma-refresh-token.repository.ts — three copies with no compiler-enforced
 * guarantee they'd stay in sync. All three now import this single
 * definition.
 */
export interface RefreshTokenRecord {
  id: string;
  userId: string;
  sessionVersion: number;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
}
