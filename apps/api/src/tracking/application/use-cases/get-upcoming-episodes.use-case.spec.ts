import { describe, expect, it, jest } from '@jest/globals';

import {
  GetUpcomingEpisodesUseCase,
  type UpcomingEpisode,
} from './get-upcoming-episodes.use-case.js';

/**
 * Unit spec for `GetUpcomingEpisodesUseCase` (E4 — "À venir" calendar).
 *
 * The use-case is deliberately thin: it reads "now" from the injected clock,
 * forwards `{ userId, from: now, limit }` to a single reader port, and returns
 * the port's rows verbatim. These tests pin exactly that — the clock is the
 * sole source of `from`, `userId`/`limit` come only from the input (ADR-0009
 * isolation), and rows pass straight through unmodified. The real SQL
 * ordering/filtering (DROPPED excluded, airDate >= today) is covered by the
 * companion integration spec against `PrismaTrackingRepository`.
 */

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-other';
const NOW = new Date('2026-07-13T10:00:00.000Z');

function buildEpisode(overrides: Partial<UpcomingEpisode> = {}): UpcomingEpisode {
  return {
    showTmdbId: 1399,
    showTitle: 'Game of Thrones',
    posterPath: '/poster.jpg',
    episodeId: '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e',
    seasonNumber: 8,
    episodeNumber: 3,
    title: 'The Long Night',
    airDate: new Date('2026-08-01'),
    ...overrides,
  };
}

function createDeps() {
  const upcomingReader = {
    findUpcoming:
      jest.fn<
        (input: { userId: string; from: Date; limit: number }) => Promise<UpcomingEpisode[]>
      >(),
  };
  const clock = { now: jest.fn<() => Date>(() => NOW) };
  return { upcomingReader, clock };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetUpcomingEpisodesUseCase {
  return new GetUpcomingEpisodesUseCase(deps);
}

describe('GetUpcomingEpisodesUseCase', () => {
  it('delegates to the reader with the caller userId, the clock now as `from`, and the limit', async () => {
    const deps = createDeps();
    deps.upcomingReader.findUpcoming.mockResolvedValue([]);
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, limit: 25 });

    expect(deps.upcomingReader.findUpcoming).toHaveBeenCalledWith({ userId: USER_ID, from: NOW, limit: 25 });
    expect(deps.upcomingReader.findUpcoming).toHaveBeenCalledTimes(1);
    expect(deps.clock.now).toHaveBeenCalledTimes(1);
  });

  it('returns the reader rows verbatim (no reshaping in the use-case)', async () => {
    const deps = createDeps();
    const rows = [buildEpisode(), buildEpisode({ episodeNumber: 4, title: null, posterPath: null })];
    deps.upcomingReader.findUpcoming.mockResolvedValue(rows);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, limit: 50 });

    expect(result).toEqual(rows);
  });

  it('returns an empty array when nothing is upcoming', async () => {
    const deps = createDeps();
    deps.upcomingReader.findUpcoming.mockResolvedValue([]);
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: USER_ID, limit: 50 })).resolves.toEqual([]);
  });

  it('reads userId only from its own input, never from any other source (isolation, ADR-0009)', async () => {
    const deps = createDeps();
    deps.upcomingReader.findUpcoming.mockResolvedValue([]);
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OTHER_USER_ID, limit: 50 });

    expect(deps.upcomingReader.findUpcoming).toHaveBeenCalledWith(
      expect.objectContaining({ userId: OTHER_USER_ID }),
    );
    expect(deps.upcomingReader.findUpcoming).not.toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
    );
  });
});
