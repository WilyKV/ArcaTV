/**
 * Read port backing the server-side cloud entitlement check (see
 * interface/cloud.guard.ts). Returns the minimal inputs `CloudAccessPolicy`
 * needs to decide whether an authenticated account may use cloud-only features
 * — the account's email (for the AUTH_ADMIN_EMAILS allowlist) and its
 * persisted `isAdmin` flag. Returns `null` for an unknown or soft-deleted
 * account, which the guard treats as "not entitled".
 */
export interface CloudEntitlement {
  email: string;
  isAdmin: boolean;
}

export interface CloudStatusPort {
  findEntitlement(userId: string): Promise<CloudEntitlement | null>;
}

export const CLOUD_STATUS = Symbol('CLOUD_STATUS');
