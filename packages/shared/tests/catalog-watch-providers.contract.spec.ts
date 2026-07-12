import { describe, expect, it } from 'vitest';

import {
  watchProviderSchema,
  watchProvidersQuerySchema,
  watchProvidersResponseSchema,
} from '../src/contracts/catalog.contract.js';

/**
 * RED-phase wire contracts for E5 tranche 1 ("Où regarder" — TMDB watch
 * providers, new backend feature). None of `watchProviderSchema` /
 * `watchProvidersResponseSchema` / `watchProvidersQuerySchema` exist yet in
 * catalog.contract.ts: this entire file fails to even import today ("has no
 * exported member"), which is the intended RED signal — exactly like a
 * not-yet-written use-case/controller spec importing a module that doesn't
 * exist yet (see get-watch-providers.use-case.spec.ts,
 * catalog-watch-providers-http.e2e-spec.ts).
 *
 * Deliberately kept in its OWN file rather than appended to the existing
 * catalog.contract.spec.ts: that file already has ~40 passing tests for
 * schemas that DO exist today (tmdbIdSchema, showFicheSchema,
 * searchCatalogQuerySchema, etc.), all funneled through a single
 * `import { ... } from '../src/contracts/catalog.contract.js'` statement —
 * adding three not-yet-existing names to THAT statement would fail the
 * whole file's module resolution, turning every one of those currently-green
 * tests red for a reason that has nothing to do with their own behavior. A
 * dedicated file isolates the RED failure to exactly the schemas under test
 * here. Folding these describe blocks back into catalog.contract.spec.ts
 * (they are self-contained, no shared state) is a fine refactor step once
 * Green, but is not required to reach Green.
 *
 * Target shape (E5 tranche 1 brief):
 *
 *   export const watchProviderSchema = z.object({
 *     providerId: z.number().int().positive(),
 *     name: z.string().min(1),
 *     logoPath: z.string().min(1).nullable(),
 *   }).strict();
 *
 *   export const watchProvidersResponseSchema = z.object({
 *     region: z.string().regex(/^[A-Z]{2}$/u),
 *     link: z.string().url().nullable(),
 *     flatrate: z.array(watchProviderSchema),
 *     rent: z.array(watchProviderSchema),
 *     buy: z.array(watchProviderSchema),
 *   }).strict();
 *
 *   export const watchProvidersQuerySchema = z.object({
 *     region: z.string().regex(/^[A-Z]{2}$/u).default('FR'),
 *   }).strict();
 *
 * `region` is a 2-letter UPPER-CASE ISO 3166-1 alpha-2 code (TMDB's own
 * convention, e.g. 'FR', 'US') — lower-case or 3-letter codes are rejected.
 */

const VALID_PROVIDER = {
  providerId: 8,
  name: 'Netflix',
  logoPath: '/netflix.jpg',
} as const;

describe('watchProviderSchema', () => {
  it('accepts a well-formed provider entry', () => {
    expect(watchProviderSchema.safeParse(VALID_PROVIDER).success).toBe(true);
  });

  it('accepts a null logoPath (a provider TMDB has no artwork for)', () => {
    expect(watchProviderSchema.safeParse({ ...VALID_PROVIDER, logoPath: null }).success).toBe(true);
  });

  it.each([0, -1, 1.5])('rejects a providerId of %j (must be a positive integer)', (providerId) => {
    expect(watchProviderSchema.safeParse({ ...VALID_PROVIDER, providerId }).success).toBe(false);
  });

  it('rejects an empty name', () => {
    expect(watchProviderSchema.safeParse({ ...VALID_PROVIDER, name: '' }).success).toBe(false);
  });

  it("rejects an empty-string logoPath (must be null, never an empty string — mirrors posterPath's convention elsewhere in this contract file)", () => {
    expect(watchProviderSchema.safeParse({ ...VALID_PROVIDER, logoPath: '' }).success).toBe(false);
  });

  it('rejects an unexpected extra field (.strict())', () => {
    expect(watchProviderSchema.safeParse({ ...VALID_PROVIDER, displayPriority: 0 }).success).toBe(false);
  });
});

describe('watchProvidersResponseSchema', () => {
  const VALID_RESPONSE = {
    region: 'FR',
    link: 'https://www.themoviedb.org/tv/1399-game-of-thrones/watch?locale=FR',
    flatrate: [VALID_PROVIDER, { providerId: 119, name: 'OCS', logoPath: '/ocs.jpg' }],
    rent: [{ providerId: 2, name: 'Apple TV', logoPath: null }],
    buy: [],
  };

  it('accepts a well-formed response with populated flatrate/rent/buy lists', () => {
    expect(watchProvidersResponseSchema.safeParse(VALID_RESPONSE).success).toBe(true);
  });

  it('accepts a response with all three lists empty and a null link (region absent upstream — a normal, non-error outcome)', () => {
    expect(
      watchProvidersResponseSchema.safeParse({ region: 'FR', link: null, flatrate: [], rent: [], buy: [] })
        .success,
    ).toBe(true);
  });

  it.each(['fr', 'FRA', 'F', '', '12'])('rejects a malformed region of %j', (region) => {
    expect(watchProvidersResponseSchema.safeParse({ ...VALID_RESPONSE, region }).success).toBe(false);
  });

  it('rejects a non-URL link', () => {
    expect(watchProvidersResponseSchema.safeParse({ ...VALID_RESPONSE, link: 'not-a-url' }).success).toBe(
      false,
    );
  });

  it('rejects a malformed provider nested inside flatrate (delegates to watchProviderSchema)', () => {
    expect(
      watchProvidersResponseSchema.safeParse({
        ...VALID_RESPONSE,
        flatrate: [{ providerId: 0, name: 'Netflix', logoPath: '/netflix.jpg' }],
      }).success,
    ).toBe(false);
  });

  it('rejects an unexpected extra top-level field (.strict())', () => {
    expect(watchProvidersResponseSchema.safeParse({ ...VALID_RESPONSE, attribution: 'tmdb' }).success).toBe(
      false,
    );
  });
});

describe('watchProvidersQuerySchema', () => {
  it('defaults region to "FR" when omitted', () => {
    const result = watchProvidersQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({ region: 'FR' });
  });

  it('accepts an explicit, well-formed region', () => {
    const result = watchProvidersQuerySchema.safeParse({ region: 'US' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.region).toBe('US');
  });

  it.each(['fr', 'FRA', 'F', '12'])('rejects a malformed region of %j', (region) => {
    expect(watchProvidersQuerySchema.safeParse({ region }).success).toBe(false);
  });

  it('rejects an unexpected extra query param (.strict())', () => {
    expect(watchProvidersQuerySchema.safeParse({ region: 'FR', locale: 'fr-FR' }).success).toBe(false);
  });
});
