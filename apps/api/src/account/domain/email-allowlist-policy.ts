/**
 * Pure closed-beta email allowlist policy (CLAUDE.md "Priorités" §2
 * Sécurité). No I/O, no env access, no CSV parsing — the allowlist arrives
 * already parsed into a string[] (that parsing is a config/DI concern, see
 * account.module.ts). An empty list means "no restriction configured", not
 * "nobody is allowed".
 */
export class EmailAllowlistPolicy {
  private readonly normalizedAllowedEmails: string[];

  constructor(allowedEmails: string[]) {
    this.normalizedAllowedEmails = allowedEmails.map((email) => this.normalize(email));
  }

  static fromCsv(raw: string | undefined): EmailAllowlistPolicy {
    const addresses = raw?.split(',').map((email) => email.trim()).filter(Boolean) ?? [];
    return new EmailAllowlistPolicy(addresses);
  }

  isAllowed(email: string): boolean {
    if (!this.isRestricted()) {
      return true;
    }
    return this.normalizedAllowedEmails.includes(this.normalize(email));
  }

  isRestricted(): boolean {
    return this.normalizedAllowedEmails.length > 0;
  }

  private normalize(email: string): string {
    return email.trim().toLowerCase();
  }
}
