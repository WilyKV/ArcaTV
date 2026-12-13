import { describe, expect, it } from '@jest/globals';

import { envSchema, validateEnv } from './env.schema.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (security audit Low)
 * ============================================================================
 * `JWT_ACCESS_SECRET` currently only enforces `.min(1)` (via the
 * `optionalString(...)` wrapper) — any non-empty string, including a single
 * character, is accepted as a JWT signing secret. Target: tighten the INNER
 * bound to `.min(32)`, keep the `optionalString(...)` wrapper exactly as-is
 * (JWT_ACCESS_SECRET stays optional at the schema level — same convention as
 * DATABASE_URL/TMDB_API_KEY; whether it's *required* for the app to actually
 * boot is enforced elsewhere, not by this schema):
 *
 *   JWT_ACCESS_SECRET: optionalString(z.string().min(32)),
 *
 * (in apps/api/src/common/config/env.schema.ts)
 *
 * IMPORTANT — secret fixtures audit before this goes green: every literal
 * value assigned to `process.env['JWT_ACCESS_SECRET']` across the apps/api
 * test suite is already 41 characters long (`'test-access-secret-not-used-
 * in-production'`), i.e. already >= 32 — found in:
 *   - apps/api/test/tracking-http.e2e-spec.ts
 *   - apps/api/test/tracking-isolation.e2e-spec.ts
 *   - apps/api/test/auth-guard.e2e-spec.ts (via its own TEST_JWT_SECRET const)
 *   - apps/api/test/refresh-rotation-concurrency.integration-spec.ts
 *   - apps/api/test/account.integration-spec.ts
 *   - apps/api/test/auth-rate-limit.e2e-spec.ts
 *   - apps/api/test/catalog-rate-limit.e2e-spec.ts
 *   - apps/api/test/catalog-http.e2e-spec.ts
 *   - apps/api/test/tracking-rate-limit.e2e-spec.ts (new, this ticket)
 * None of these need to change.
 *
 * The ONLY literal shorter than 32 characters in the repository is the
 * documentation placeholder in `.env.example`:
 *   JWT_ACCESS_SECRET=changeme-access-secret   (22 characters)
 * No automated test loads `.env.example` (there is no setupFiles/globalSetup
 * that reads it), so it does not need to change for any test to pass — but
 * it is worth lengthening anyway so a developer who copy-pastes it doesn't
 * bootstrap a non-compliant secret locally the moment `.min(32)` lands.
 * ============================================================================
 */
const MIN_JWT_ACCESS_SECRET_LENGTH = 32;

function baseConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    NODE_ENV: 'test',
    ...overrides,
  };
}

describe('production pilot configuration', () => {
  it.each([undefined, '', ' , ', 'owner'])('rejects a missing or invalid allowlist (%s)', (emails) => {
    expect(() => validateEnv(baseConfig({ NODE_ENV: 'production', AUTH_ALLOWED_EMAILS: emails })))
      .toThrow('Production requires AUTH_ALLOWED_EMAILS');
  });

  it('accepts a single pilot address', () => {
    expect(validateEnv(baseConfig({ NODE_ENV: 'production', AUTH_ALLOWED_EMAILS: 'owner@example.test' })))
      .toMatchObject({ AUTH_ALLOWED_EMAILS: 'owner@example.test' });
  });
});

describe('envSchema — JWT_ACCESS_SECRET minimum length (security audit Low)', () => {
  it(`rejects a JWT_ACCESS_SECRET shorter than ${MIN_JWT_ACCESS_SECRET_LENGTH} characters`, () => {
    const tooShort = 'a'.repeat(MIN_JWT_ACCESS_SECRET_LENGTH - 1);

    const result = envSchema.safeParse(baseConfig({ JWT_ACCESS_SECRET: tooShort }));

    expect(result.success).toBe(false);
  });

  it('rejects a short, realistic-looking secret (the current .env.example placeholder, 22 chars)', () => {
    const result = envSchema.safeParse(baseConfig({ JWT_ACCESS_SECRET: 'changeme-access-secret' }));

    expect(result.success).toBe(false);
  });

  it(`accepts a JWT_ACCESS_SECRET exactly ${MIN_JWT_ACCESS_SECRET_LENGTH} characters long`, () => {
    const exactlyMin = 'a'.repeat(MIN_JWT_ACCESS_SECRET_LENGTH);

    const result = envSchema.safeParse(baseConfig({ JWT_ACCESS_SECRET: exactlyMin }));

    expect(result.success).toBe(true);
  });

  it('accepts the 41-character secret literal already used across every apps/api test fixture (non-regression)', () => {
    const result = envSchema.safeParse(
      baseConfig({ JWT_ACCESS_SECRET: 'test-access-secret-not-used-in-production' }),
    );

    expect(result.success).toBe(true);
  });

  it('still accepts JWT_ACCESS_SECRET being entirely omitted (stays optional at the schema level)', () => {
    const result = envSchema.safeParse(baseConfig());

    expect(result.success).toBe(true);
  });

  it('still treats an empty-string JWT_ACCESS_SECRET as "not provided" (docker-compose forwarding, non-regression)', () => {
    const result = envSchema.safeParse(baseConfig({ JWT_ACCESS_SECRET: '' }));

    expect(result.success).toBe(true);
  });

  it(`validateEnv() throws when JWT_ACCESS_SECRET is shorter than ${MIN_JWT_ACCESS_SECRET_LENGTH} characters`, () => {
    expect(() => validateEnv(baseConfig({ JWT_ACCESS_SECRET: 'short-secret-12-chars' }))).toThrow();
  });

  it('validateEnv() succeeds when JWT_ACCESS_SECRET meets the minimum length', () => {
    expect(() =>
      validateEnv(baseConfig({ JWT_ACCESS_SECRET: 'test-access-secret-not-used-in-production' })),
    ).not.toThrow();
  });
});

/**
 * ============================================================================
 * RED phase (bêta fermée allowlist, CLAUDE.md "Priorités" §2 Sécurité)
 * ============================================================================
 * `AUTH_ALLOWED_EMAILS` does not exist yet on `envSchema`, so
 * `result.data.AUTH_ALLOWED_EMAILS` below does not type-check against the
 * current `Env` type (property doesn't exist) and every test in this block
 * currently fails — the expected Red signal.
 *
 * Target shape, same `optionalString(...)` convention already used for
 * DATABASE_URL/JWT_ACCESS_SECRET/TMDB_API_KEY (this file's sibling
 * `env.schema.ts`):
 *
 *   AUTH_ALLOWED_EMAILS: optionalString(z.string().min(1)),
 *
 * This field is intentionally validated as a raw string only — CSV parsing
 * ("a@b.com,c@d.com" -> string[]) is NOT this schema's job. It belongs to
 * the DI/config-provider layer that builds the `EmailAllowlistPolicy` (see
 * apps/api/src/account/domain/email-allowlist-policy.spec.ts), which is why
 * the tests below only assert the raw value round-trips unchanged.
 * ============================================================================
 */
describe('envSchema — AUTH_ALLOWED_EMAILS (bêta fermée allowlist, CLAUDE.md "Priorités" §2 Sécurité)', () => {
  it('accepts AUTH_ALLOWED_EMAILS being entirely omitted (no restriction by default)', () => {
    const result = envSchema.safeParse(baseConfig());

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.AUTH_ALLOWED_EMAILS).toBeUndefined();
    }
  });

  it('treats an empty-string AUTH_ALLOWED_EMAILS as "not provided" (docker-compose forwarding, same convention as the other optional keys)', () => {
    const result = envSchema.safeParse(baseConfig({ AUTH_ALLOWED_EMAILS: '' }));

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.AUTH_ALLOWED_EMAILS).toBeUndefined();
    }
  });

  it('accepts a single-email AUTH_ALLOWED_EMAILS value and preserves it verbatim (no parsing at the schema layer)', () => {
    const result = envSchema.safeParse(baseConfig({ AUTH_ALLOWED_EMAILS: 'a@arcatv.test' }));

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.AUTH_ALLOWED_EMAILS).toBe('a@arcatv.test');
    }
  });

  it('accepts a CSV AUTH_ALLOWED_EMAILS value verbatim, deferring comma-splitting to the DI wiring layer, not the env schema', () => {
    const csv = 'a@arcatv.test,b@arcatv.test, c@arcatv.test ';

    const result = envSchema.safeParse(baseConfig({ AUTH_ALLOWED_EMAILS: csv }));

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.AUTH_ALLOWED_EMAILS).toBe(csv);
    }
  });

  it('validateEnv() does not throw when AUTH_ALLOWED_EMAILS is a CSV list', () => {
    expect(() =>
      validateEnv(baseConfig({ AUTH_ALLOWED_EMAILS: 'a@arcatv.test,b@arcatv.test' })),
    ).not.toThrow();
  });
});
