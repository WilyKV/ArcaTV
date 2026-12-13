import { ProfileUserNotFoundError } from '../../domain/errors.js';

/**
 * Backs `GET /profile/me`. userId comes exclusively from `@CurrentUser()`
 * (ADR-0009). A single aggregate reader port returns the caller's raw
 * profile row + social counts (mirrors `GetStatsUseCase`'s single-port
 * shape); this use-case's only real job is mapping the two nullable banner
 * columns into a single required-nullable `banner` object.
 */

export interface RawProfile {
  displayName: string;
  bannerTmdbId: number | null;
  bannerMediaType: string | null;
  followingCount: number;
  followersCount: number;
  commentCount: number;
}

export interface ProfileReaderPort {
  readProfile(userId: string): Promise<RawProfile | null>;
}

export interface ProfileBannerResult {
  tmdbId: number;
  mediaType: 'show' | 'movie';
}

export interface ProfileResult {
  displayName: string;
  banner: ProfileBannerResult | null;
  followingCount: number;
  followersCount: number;
  commentCount: number;
}

/**
 * A banner exists only when BOTH columns are set to a coherent pair — a lone
 * `bannerTmdbId` with a null/invalid media type (which the DB CHECK
 * constraint already forbids) still maps safely to "no banner" here.
 */
export function toProfileResult(raw: RawProfile): ProfileResult {
  const banner: ProfileBannerResult | null =
    raw.bannerTmdbId !== null && (raw.bannerMediaType === 'show' || raw.bannerMediaType === 'movie')
      ? { tmdbId: raw.bannerTmdbId, mediaType: raw.bannerMediaType }
      : null;
  return {
    displayName: raw.displayName,
    banner,
    followingCount: raw.followingCount,
    followersCount: raw.followersCount,
    commentCount: raw.commentCount,
  };
}

export interface GetProfileUseCaseDeps {
  profileReader: ProfileReaderPort;
}

export class GetProfileUseCase {
  constructor(private readonly deps: GetProfileUseCaseDeps) {}

  async execute(input: { userId: string }): Promise<ProfileResult> {
    const raw = await this.deps.profileReader.readProfile(input.userId);
    if (raw === null) {
      throw new ProfileUserNotFoundError();
    }
    return toProfileResult(raw);
  }
}
