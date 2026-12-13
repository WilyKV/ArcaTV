import { describe, expect, it, jest } from '@jest/globals';

import { GetProfileUseCase, type RawProfile } from './get-profile.use-case.js';
import { ProfileUserNotFoundError } from '../../domain/errors.js';

const USER_ID = 'user-1';

function buildRaw(overrides: Partial<RawProfile> = {}): RawProfile {
  return {
    displayName: 'Kevin Nicol',
    bannerTmdbId: 1399,
    bannerMediaType: 'show',
    followingCount: 12,
    followersCount: 34,
    commentCount: 5,
    ...overrides,
  };
}

function createDeps() {
  return {
    profileReader: { readProfile: jest.fn<(userId: string) => Promise<RawProfile | null>>() },
  };
}

describe('GetProfileUseCase', () => {
  it('reads the profile for the caller userId and maps the banner columns into a banner object', async () => {
    const deps = createDeps();
    deps.profileReader.readProfile.mockResolvedValue(buildRaw());
    const result = await new GetProfileUseCase(deps).execute({ userId: USER_ID });

    expect(deps.profileReader.readProfile).toHaveBeenCalledWith(USER_ID);
    expect(result).toEqual({
      displayName: 'Kevin Nicol',
      banner: { tmdbId: 1399, mediaType: 'show' },
      followingCount: 12,
      followersCount: 34,
      commentCount: 5,
    });
  });

  it('maps a missing banner (both columns null) to a null banner', async () => {
    const deps = createDeps();
    deps.profileReader.readProfile.mockResolvedValue(buildRaw({ bannerTmdbId: null, bannerMediaType: null }));
    const result = await new GetProfileUseCase(deps).execute({ userId: USER_ID });

    expect(result.banner).toBeNull();
  });

  it('treats an incoherent banner (id set but invalid media type) as no banner', async () => {
    const deps = createDeps();
    deps.profileReader.readProfile.mockResolvedValue(buildRaw({ bannerTmdbId: 1399, bannerMediaType: 'garbage' }));
    const result = await new GetProfileUseCase(deps).execute({ userId: USER_ID });

    expect(result.banner).toBeNull();
  });

  it('throws ProfileUserNotFoundError when the reader finds no row', async () => {
    const deps = createDeps();
    deps.profileReader.readProfile.mockResolvedValue(null);

    await expect(new GetProfileUseCase(deps).execute({ userId: USER_ID })).rejects.toBeInstanceOf(
      ProfileUserNotFoundError,
    );
  });
});
