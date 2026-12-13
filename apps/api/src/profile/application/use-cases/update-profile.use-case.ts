import {
  toProfileResult,
  type ProfileReaderPort,
  type ProfileResult,
} from './get-profile.use-case.js';
import { ProfileUserNotFoundError } from '../../domain/errors.js';

/**
 * Backs `PATCH /profile/me`. Applies a partial update (display name and/or
 * banner) then re-reads and returns the fresh profile so the client never
 * has to round-trip twice. userId comes only from `@CurrentUser()`.
 *
 * Banner is tri-state: `banner` absent (undefined) = leave unchanged;
 * `banner: null` = clear; `banner: {...}` = set. This use-case translates
 * that into the two nullable columns the writer persists.
 */

export interface UpdateProfilePersistedData {
  displayName?: string;
  bannerTmdbId?: number | null;
  bannerMediaType?: 'show' | 'movie' | null;
}

export interface UpdateProfileWriterPort {
  updateProfile(userId: string, data: UpdateProfilePersistedData): Promise<void>;
}

export interface UpdateProfileInput {
  userId: string;
  displayName?: string;
  /** undefined = leave unchanged; null = clear; object = set. */
  banner?: { tmdbId: number; mediaType: 'show' | 'movie' } | null;
}

export interface UpdateProfileUseCaseDeps {
  profileWriter: UpdateProfileWriterPort;
  profileReader: ProfileReaderPort;
}

export class UpdateProfileUseCase {
  constructor(private readonly deps: UpdateProfileUseCaseDeps) {}

  async execute(input: UpdateProfileInput): Promise<ProfileResult> {
    const data: UpdateProfilePersistedData = {};
    if (input.displayName !== undefined) {
      data.displayName = input.displayName;
    }
    if (input.banner !== undefined) {
      if (input.banner === null) {
        data.bannerTmdbId = null;
        data.bannerMediaType = null;
      } else {
        data.bannerTmdbId = input.banner.tmdbId;
        data.bannerMediaType = input.banner.mediaType;
      }
    }

    await this.deps.profileWriter.updateProfile(input.userId, data);

    const raw = await this.deps.profileReader.readProfile(input.userId);
    if (raw === null) {
      throw new ProfileUserNotFoundError();
    }
    return toProfileResult(raw);
  }
}
