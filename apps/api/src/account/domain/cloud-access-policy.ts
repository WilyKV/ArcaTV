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
 * `isPremium` is threaded through for the future subscription tier: a paying
 * subscriber gets cloud access regardless of the admin list. Today no caller
 * passes `true`, so cloud access == admin.
 */
export class CloudAccessPolicy {
  private readonly normalizedAdminEmails: string[];

  constructor(adminEmails: string[]) {
    this.normalizedAdminEmails = adminEmails.map((email) => this.normalize(email));
  }

  isCloudEnabled(email: string, isPremium = false): boolean {
    return isPremium || this.normalizedAdminEmails.includes(this.normalize(email));
  }

  private normalize(email: string): string {
    return email.trim().toLowerCase();
  }
}
