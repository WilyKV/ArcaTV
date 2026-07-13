import { describe, expect, it } from 'vitest';

import {
  profileBannerSchema,
  profileResponseSchema,
  updateProfileSchema,
  userIdParamSchema,
} from '../src/contracts/profile.contract.js';

const VALID_UUID = '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e';

describe('profileBannerSchema', () => {
  it('accepts a well-formed banner reference', () => {
    expect(profileBannerSchema.safeParse({ tmdbId: 1399, mediaType: 'show' }).success).toBe(true);
  });

  it('rejects an unknown media type', () => {
    expect(profileBannerSchema.safeParse({ tmdbId: 1399, mediaType: 'season' }).success).toBe(false);
  });

  it('rejects a non-positive tmdbId', () => {
    expect(profileBannerSchema.safeParse({ tmdbId: 0, mediaType: 'movie' }).success).toBe(false);
  });

  it('rejects an unknown extra field (.strict())', () => {
    expect(profileBannerSchema.safeParse({ tmdbId: 1399, mediaType: 'show', posterPath: '/p.jpg' }).success).toBe(
      false,
    );
  });
});

describe('profileResponseSchema', () => {
  const VALID = {
    displayName: 'Kevin Nicol',
    banner: { tmdbId: 1399, mediaType: 'show' as const },
    followingCount: 12,
    followersCount: 34,
    commentCount: 5,
  };

  it('accepts a well-formed profile', () => {
    expect(profileResponseSchema.safeParse(VALID).success).toBe(true);
  });

  it('accepts a null banner (no banner chosen)', () => {
    expect(profileResponseSchema.safeParse({ ...VALID, banner: null }).success).toBe(true);
  });

  it('accepts all-zero counts (a brand-new account)', () => {
    expect(
      profileResponseSchema.safeParse({ ...VALID, followingCount: 0, followersCount: 0, commentCount: 0 }).success,
    ).toBe(true);
  });

  it.each(['followingCount', 'followersCount', 'commentCount'])('rejects a negative %s', (field) => {
    expect(profileResponseSchema.safeParse({ ...VALID, [field]: -1 }).success).toBe(false);
  });

  it('rejects a missing banner key (required-nullable, not optional)', () => {
    const { banner: _omit, ...withoutBanner } = VALID;
    expect(profileResponseSchema.safeParse(withoutBanner).success).toBe(false);
  });

  it('rejects an unknown extra field (.strict())', () => {
    expect(profileResponseSchema.safeParse({ ...VALID, email: 'leak@example.com' }).success).toBe(false);
  });
});

describe('updateProfileSchema', () => {
  it('accepts an empty patch (no-op)', () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a display-name-only update', () => {
    expect(updateProfileSchema.safeParse({ displayName: 'New Name' }).success).toBe(true);
  });

  it('accepts setting a banner', () => {
    expect(updateProfileSchema.safeParse({ banner: { tmdbId: 42, mediaType: 'movie' } }).success).toBe(true);
  });

  it('accepts clearing the banner with null', () => {
    expect(updateProfileSchema.safeParse({ banner: null }).success).toBe(true);
  });

  it('rejects a too-short display name', () => {
    expect(updateProfileSchema.safeParse({ displayName: 'a' }).success).toBe(false);
  });

  it('rejects a stray userId field (IDOR guard, .strict())', () => {
    expect(updateProfileSchema.safeParse({ userId: VALID_UUID }).success).toBe(false);
  });
});

describe('userIdParamSchema', () => {
  it('accepts a well-formed uuid target', () => {
    expect(userIdParamSchema.safeParse({ userId: VALID_UUID }).success).toBe(true);
  });

  it('rejects a non-uuid target', () => {
    expect(userIdParamSchema.safeParse({ userId: 'not-a-uuid' }).success).toBe(false);
  });

  it('rejects an unknown extra field (.strict())', () => {
    expect(userIdParamSchema.safeParse({ userId: VALID_UUID, extra: 1 }).success).toBe(false);
  });
});
