/**
 * Pure policy deciding whether an account may persist to the cloud (the
 * shared server DB) instead of local-first storage. No I/O, no env access —
 * the admin allowlist arrives already parsed into a string[] (config/DI
 * concern, see account.module.ts).
 *
 * Deliberately the OPPOSITE empty-list semantics of `EmailAllowlistPolicy`:
 * an empty admin list means "nobody is an admin" (cloud stays off by
 * default), never "everybody". Cloud access is opt-in and privileged.
 *
 * Cloud access is granted when ANY of these hold:
 *   - the account's persisted `isAdmin` flag (set from the console), OR
 *   - the account's email is in the AUTH_ADMIN_EMAILS allowlist, OR
 *   - `isPremium` (the future subscription tier — no caller passes `true` yet).
 */
export class CloudAccessPolicy {
  private readonly normalizedAdminEmails: string[];

  constructor(adminEmails: string[]) {
    this.normalizedAdminEmails = adminEmails.map((email) => this.normalize(email));
  }

  isCloudEnabled(email: string, isAdmin = false, isPremium = false): boolean {
    return isAdmin || isPremium || this.normalizedAdminEmails.includes(this.normalize(email));
  }

  private normalize(email: string): string {
    return email.trim().toLowerCase();
  }
}
