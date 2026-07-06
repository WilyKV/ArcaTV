import { describe, expect, it } from '@jest/globals';

import { selectNextEpisode, type EpisodeCandidate } from './next-episode-policy.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure domain policy — no I/O, no Prisma, no NestJS DI. Backs
 * `GetNextEpisodeUseCase` (see get-next-episode.use-case.spec.ts).
 *
 * Expected contract for the (not-yet-written) production module
 * (apps/api/src/tracking/domain/next-episode-policy.ts):
 *
 *   interface EpisodeCandidate {
 *     id: string;
 *     seasonNumber: number;
 *     episodeNumber: number;
 *     airDate: Date | null;
 *   }
 *
 *   interface SelectNextEpisodeInput {
 *     episodes: EpisodeCandidate[];
 *     watchedEpisodeIds: ReadonlySet<string>;
 *     now: Date;
 *   }
 *
 *   function selectNextEpisode(input: SelectNextEpisodeInput): EpisodeCandidate | null;
 *
 * Rule (InitialPrompt.md tracking decision): the next episode is the FIRST
 * one, ordered by (seasonNumber, episodeNumber) ascending, that is:
 *   - not already in `watchedEpisodeIds`, AND
 *   - not strictly in the future (`airDate === null` counts as available;
 *     `airDate > now` is excluded; `airDate <= now`, including exactly `now`,
 *     is included).
 * "No next episode" (every episode watched, or every remaining episode is
 * strictly future) is a valid, explicit `null` result — never an error.
 * ============================================================================
 */

const NOW = new Date('2026-07-06T12:00:00.000Z');

function episode(overrides: Partial<EpisodeCandidate> = {}): EpisodeCandidate {
  return {
    id: 'episode-default',
    seasonNumber: 1,
    episodeNumber: 1,
    airDate: null,
    ...overrides,
  };
}

describe('selectNextEpisode', () => {
  it('should return the first unwatched episode by (seasonNumber, episodeNumber) order', () => {
    const episodes = [
      episode({ id: 'e1', seasonNumber: 1, episodeNumber: 1 }),
      episode({ id: 'e2', seasonNumber: 1, episodeNumber: 2 }),
      episode({ id: 'e3', seasonNumber: 2, episodeNumber: 1 }),
    ];

    const result = selectNextEpisode({ episodes, watchedEpisodeIds: new Set(), now: NOW });

    expect(result).toEqual(episodes[0]);
  });

  it('should not be fooled by input order — it must sort by seasonNumber first, then episodeNumber', () => {
    const episodes = [
      episode({ id: 'e-s2e1', seasonNumber: 2, episodeNumber: 1 }),
      episode({ id: 'e-s1e2', seasonNumber: 1, episodeNumber: 2 }),
      episode({ id: 'e-s1e1', seasonNumber: 1, episodeNumber: 1 }),
    ];

    const result = selectNextEpisode({ episodes, watchedEpisodeIds: new Set(), now: NOW });

    expect(result?.id).toBe('e-s1e1');
  });

  it('should skip every already-watched episode and return the next unwatched one', () => {
    const episodes = [
      episode({ id: 'e1', seasonNumber: 1, episodeNumber: 1 }),
      episode({ id: 'e2', seasonNumber: 1, episodeNumber: 2 }),
      episode({ id: 'e3', seasonNumber: 1, episodeNumber: 3 }),
    ];

    const result = selectNextEpisode({
      episodes,
      watchedEpisodeIds: new Set(['e1', 'e2']),
      now: NOW,
    });

    expect(result?.id).toBe('e3');
  });

  it('should return null when every episode has already been watched (fully caught up)', () => {
    const episodes = [episode({ id: 'e1' }), episode({ id: 'e2', episodeNumber: 2 })];

    const result = selectNextEpisode({
      episodes,
      watchedEpisodeIds: new Set(['e1', 'e2']),
      now: NOW,
    });

    expect(result).toBeNull();
  });

  it('should return null for an empty episode list', () => {
    const result = selectNextEpisode({ episodes: [], watchedEpisodeIds: new Set(), now: NOW });

    expect(result).toBeNull();
  });

  it('should exclude an episode whose airDate is strictly in the future', () => {
    const futureDate = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    const episodes = [episode({ id: 'e1', airDate: futureDate })];

    const result = selectNextEpisode({ episodes, watchedEpisodeIds: new Set(), now: NOW });

    expect(result).toBeNull();
  });

  it('should include an episode whose airDate is exactly now (boundary is inclusive of availability)', () => {
    const episodes = [episode({ id: 'e1', airDate: NOW })];

    const result = selectNextEpisode({ episodes, watchedEpisodeIds: new Set(), now: NOW });

    expect(result?.id).toBe('e1');
  });

  it('should include an episode whose airDate is in the past', () => {
    const pastDate = new Date(NOW.getTime() - 24 * 60 * 60 * 1000);
    const episodes = [episode({ id: 'e1', airDate: pastDate })];

    const result = selectNextEpisode({ episodes, watchedEpisodeIds: new Set(), now: NOW });

    expect(result?.id).toBe('e1');
  });

  it('should treat a null airDate as already available (unaired-date-unknown is not the same as future)', () => {
    const episodes = [episode({ id: 'e1', airDate: null })];

    const result = selectNextEpisode({ episodes, watchedEpisodeIds: new Set(), now: NOW });

    expect(result?.id).toBe('e1');
  });

  it('should skip a future-dated episode and return the next eligible one in order', () => {
    const futureDate = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    const episodes = [
      episode({ id: 'e1', episodeNumber: 1, airDate: null }),
      episode({ id: 'e2', episodeNumber: 2, airDate: futureDate }),
      episode({ id: 'e3', episodeNumber: 3, airDate: null }),
    ];

    const result = selectNextEpisode({
      episodes,
      watchedEpisodeIds: new Set(['e1']),
      now: NOW,
    });

    expect(result?.id).toBe('e3');
  });

  it('should return null when every remaining (unwatched) episode is strictly in the future', () => {
    const futureDate = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    const episodes = [
      episode({ id: 'e1', episodeNumber: 1, airDate: null }),
      episode({ id: 'e2', episodeNumber: 2, airDate: futureDate }),
    ];

    const result = selectNextEpisode({
      episodes,
      watchedEpisodeIds: new Set(['e1']),
      now: NOW,
    });

    expect(result).toBeNull();
  });

  it('should return the fully-shaped EpisodeCandidate object, not just an id', () => {
    const target = episode({ id: 'e1', seasonNumber: 3, episodeNumber: 7, airDate: null });

    const result = selectNextEpisode({ episodes: [target], watchedEpisodeIds: new Set(), now: NOW });

    expect(result).toEqual(target);
  });
});
