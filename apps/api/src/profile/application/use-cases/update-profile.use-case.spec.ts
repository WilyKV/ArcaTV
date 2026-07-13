import { describe, expect, it, jest } from '@jest/globals';

import type { RawProfile } from './get-profile.use-case.js';
import {
  UpdateProfileUseCase,
  type UpdateProfilePersistedData,
} from './update-profile.use-case.js';
import { ProfileUserNotFoundError } from '../../domain/errors.js';

const USER_ID = 'user-1';

function buildRaw(overrides: Partial<RawProfile> = {}): RawProfile {
  return {
    displayName: 'Kevin Nicol',
    bannerTmdbId: null,
    bannerMediaType: null,
    followingCount: 0,
    followersCount: 0,
    commentCount: 0,
    ...overrides,
  };
}

function createDeps() {
  return {
    profileWriter: {
      updateProfile: jest.fn<(userId: string, data: UpdateProfilePersistedData) => Promise<void>>(),
    },
    profileReader: { readProfile: jest.fn<(userId: string) => Promise<RawProfile | null>>() },
  };
}

describe('UpdateProfileUseCase', () => {
  it('updates only the display name when only that is provided (banner left untouched)', async () => {
    const deps = createDeps();
    deps.profileWriter.updateProfile.mockResolvedValue(undefined);
    deps.profileReader.readProfile.mockResolvedValue(buildRaw({ displayName: 'New Name' }));

    await new UpdateProfileUseCase(deps).execute({ userId: USER_ID, displayName: 'New Name' });

    expect(deps.profileWriter.updateProfile).toHaveBeenCalledWith(USER_ID, { displayName: 'New Name' });
  });

  it('sets both banner columns when a banner object is provided', async () => {
    const deps = createDeps();
    deps.profileWriter.updateProfile.mockResolvedValue(undefined);
    deps.profileReader.readProfile.mockResolvedValue(buildRaw({ bannerTmdbId: 42, bannerMediaType: 'movie' }));

    await new UpdateProfileUseCase(deps).execute({
      userId: USER_ID,
      banner: { tmdbId: 42, mediaType: 'movie' },
    });

    expect(deps.profileWriter.updateProfile).toHaveBeenCalledWith(USER_ID, {
      bannerTmdbId: 42,
      bannerMediaType: 'movie',
    });
  });

  it('clears both banner columns when banner is explicitly null', async () => {
    const deps = createDeps();
    deps.profileWriter.updateProfile.mockResolvedValue(undefined);
    deps.profileReader.readProfile.mockResolvedValue(buildRaw());

    await new UpdateProfileUseCase(deps).execute({ userId: USER_ID, banner: null });

    expect(deps.profileWriter.updateProfile).toHaveBeenCalledWith(USER_ID, {
      bannerTmdbId: null,
      bannerMediaType: null,
    });
  });

  it('sends an empty patch (no-op) when neither field is provided', async () => {
    const deps = createDeps();
    deps.profileWriter.updateProfile.mockResolvedValue(undefined);
    deps.profileReader.readProfile.mockResolvedValue(buildRaw());

    await new UpdateProfileUseCase(deps).execute({ userId: USER_ID });

    expect(deps.profileWriter.updateProfile).toHaveBeenCalledWith(USER_ID, {});
  });

  it('returns the freshly re-read profile', async () => {
    const deps = createDeps();
    deps.profileWriter.updateProfile.mockResolvedValue(undefined);
    deps.profileReader.readProfile.mockResolvedValue(buildRaw({ displayName: 'Fresh', followersCount: 9 }));

    const result = await new UpdateProfileUseCase(deps).execute({ userId: USER_ID, displayName: 'Fresh' });

    expect(result).toEqual({
      displayName: 'Fresh',
      banner: null,
      followingCount: 0,
      followersCount: 9,
      commentCount: 0,
    });
  });

  it('throws ProfileUserNotFoundError if the profile vanished between write and re-read', async () => {
    const deps = createDeps();
    deps.profileWriter.updateProfile.mockResolvedValue(undefined);
    deps.profileReader.readProfile.mockResolvedValue(null);

    await expect(new UpdateProfileUseCase(deps).execute({ userId: USER_ID })).rejects.toBeInstanceOf(
      ProfileUserNotFoundError,
    );
  });
});
