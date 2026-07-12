import { describe, expect, it } from '@jest/globals';

import { EmailAllowlistPolicy } from './email-allowlist-policy.js';

/**
 * RED phase (CLAUDE.md "TDD & Commits": Red → Green → Refactor).
 *
 * `./email-allowlist-policy.ts` does not exist yet, so the import above
 * fails to resolve and every test in this file currently fails at
 * compile/module-resolution time — that failure IS the expected Red signal
 * driving the Green-phase implementation (bêta fermée, CLAUDE.md
 * "Priorités" §2 Sécurité: restrict register+login to an allowlist).
 *
 * Pure domain policy, same "everything passed in explicitly" style as the
 * existing `LockoutPolicy` (./lockout-policy.ts): no I/O, no env access, no
 * CSV parsing — the allowlist arrives already parsed into a string[]. That
 * parsing (if any) is a config/DI concern, not this policy's.
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   class EmailAllowlistPolicy {
 *     constructor(allowedEmails: string[]);
 *     isAllowed(email: string): boolean;
 *   }
 *
 * Critical semantic locked in by the first test below: an EMPTY list means
 * "no restriction configured" (today's default, before AUTH_ALLOWED_EMAILS
 * is ever set) — never "nobody is allowed".
 */
describe('EmailAllowlistPolicy', () => {
  describe('isAllowed', () => {
    it('should allow any email when the allowlist is empty (no restriction configured)', () => {
      const policy = new EmailAllowlistPolicy([]);

      expect(policy.isAllowed('anyone@arcatv.test')).toBe(true);
    });

    it('should allow an email that is present in a non-empty allowlist', () => {
      const policy = new EmailAllowlistPolicy(['jane@arcatv.test', 'john@arcatv.test']);

      expect(policy.isAllowed('jane@arcatv.test')).toBe(true);
    });

    it('should reject an email absent from a non-empty allowlist', () => {
      const policy = new EmailAllowlistPolicy(['jane@arcatv.test']);

      expect(policy.isAllowed('ghost@arcatv.test')).toBe(false);
    });

    it('should match case-insensitively on both sides of the comparison', () => {
      const policy = new EmailAllowlistPolicy(['Jane@ArcaTV.Test']);

      expect(policy.isAllowed('jane@arcatv.test')).toBe(true);
      expect(policy.isAllowed('JANE@ARCATV.TEST')).toBe(true);
    });

    it('should trim surrounding whitespace on the candidate email before matching', () => {
      const policy = new EmailAllowlistPolicy(['jane@arcatv.test']);

      expect(policy.isAllowed('  jane@arcatv.test  ')).toBe(true);
    });

    it('should trim surrounding whitespace on the configured allowlist entries before matching', () => {
      const policy = new EmailAllowlistPolicy([' jane@arcatv.test ']);

      expect(policy.isAllowed('jane@arcatv.test')).toBe(true);
    });

    it('should reject an email that only partially/superset-matches an allowlist entry', () => {
      const policy = new EmailAllowlistPolicy(['jane@arcatv.test']);

      expect(policy.isAllowed('jane@arcatv.test.evil.example')).toBe(false);
      expect(policy.isAllowed('sub.jane@arcatv.test')).toBe(false);
    });

    it('should reject an empty-string email against a non-empty allowlist', () => {
      const policy = new EmailAllowlistPolicy(['jane@arcatv.test']);

      expect(policy.isAllowed('')).toBe(false);
    });
  });
});
