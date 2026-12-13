import { describe, expect, it, jest } from '@jest/globals';

import { GetStatsUseCase } from './get-stats.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * RED: neither `./get-stats.use-case.js` nor `GetStatsUseCase` exist yet —
 * this whole file fails to compile/import until they are added.
 *
 * Backs `GET /tracking/stats` (E6 tranche 1 — personal viewing statistics).
 * userId-scoped via `@CurrentUser()` (ADR-0009); NO path/query params at all,
 * so — unlike every sibling use-case in this directory — there is NO
 * `assertOwnedTrackedItem` ownership check and NO `TrackedItemNotFoundError`
 * branch: a single reader port is asked for this caller's raw numbers, and
 * the use-case's only real job is adding the two runtime sums together.
 *
 * Expected contract:
 *
 *   interface RawStats {
 *     watchedEpisodeCount: number;
 *     watchedShowCount: number;
 *     watchedMovieCount: number;
 *     episodesRuntimeMinutes: number;
 *     moviesRuntimeMinutes: number;
 *   }
 *
 *   interface GetStatsReaderPort {
 *     readStats(userId: string): Promise<RawStats>;
 *   }
 *
 *   interface GetStatsUseCaseDeps {
 *     statsReader: GetStatsReaderPort;
 *   }
 *
 *   interface GetStatsInput {
 *     userId: string;
 *   }
 *
 *   type StatsResult = RawStats & { totalRuntimeMinutes: number };
 *
 *   class GetStatsUseCase {
 *     constructor(deps: GetStatsUseCaseDeps);
 *     execute(input: GetStatsInput): Promise<StatsResult>;
 *   }
 *
 * A SINGLE aggregate reader port (rather than five granular count/sum ports,
 * unlike `GetProgressUseCase`'s three-port shape) is deliberate: the five raw
 * numbers all come from one multi-table read (EpisodeWatch join Episode join
 * Season join Show; TrackedItem join Movie) that the repository is expected
 * to compute in ONE SQL round-trip (mirrors `findLibraryPage`'s
 * single-CTE-query style) rather than five separate simple queries — see the
 * companion integration spec (apps/api/test/tracking.integration-spec.ts,
 * `readStats aggregation` describe block) for the exact aggregation
 * semantics the port's real (`PrismaTrackingRepository`) implementation must
 * satisfy.
 *
 * `totalRuntimeMinutes` is NEVER read from the port — it is ALWAYS computed
 * by THIS use-case as `episodesRuntimeMinutes + moviesRuntimeMinutes`, so a
 * stale/independently-wrong repository-side total could never leak through.
 * ============================================================================
 */

interface RawStats {
  watchedEpisodeCount: number;
  watchedShowCount: number;
  watchedMovieCount: number;
  episodesRuntimeMinutes: number;
  moviesRuntimeMinutes: number;
}

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-other';

function buildRawStats(overrides: Partial<RawStats> = {}): RawStats {
  return {
    watchedEpisodeCount: 42,
    watchedShowCount: 5,
    watchedMovieCount: 12,
    episodesRuntimeMinutes: 1834,
    moviesRuntimeMinutes: 1440,
    ...overrides,
  };
}

function createDeps() {
  const statsReader = {
    readStats: jest.fn((_userId: string): Promise<RawStats> => Promise.resolve(buildRawStats())),
  };

  return { statsReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetStatsUseCase {
  return new GetStatsUseCase(deps);
}

describe('GetStatsUseCase', () => {
  it('delegates to the stats-reader port with the caller userId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID });

    expect(deps.statsReader.readStats).toHaveBeenCalledWith(USER_ID);
    expect(deps.statsReader.readStats).toHaveBeenCalledTimes(1);
  });

  it('computes totalRuntimeMinutes as the sum of the two runtime fields returned by the port', async () => {
    const deps = createDeps();
    deps.statsReader.readStats.mockResolvedValue(
      buildRawStats({ episodesRuntimeMinutes: 1834, moviesRuntimeMinutes: 1440 }),
    );
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result.totalRuntimeMinutes).toBe(3274);
  });

  it('passes every raw counter/sum from the port straight through, unmodified', async () => {
    const deps = createDeps();
    const raw = buildRawStats();
    deps.statsReader.readStats.mockResolvedValue(raw);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result).toEqual({ ...raw, totalRuntimeMinutes: raw.episodesRuntimeMinutes + raw.moviesRuntimeMinutes });
  });

  it('returns all-zero stats (including a zero total) for a brand-new account with nothing watched yet', async () => {
    const deps = createDeps();
    deps.statsReader.readStats.mockResolvedValue({
      watchedEpisodeCount: 0,
      watchedShowCount: 0,
      watchedMovieCount: 0,
      episodesRuntimeMinutes: 0,
      moviesRuntimeMinutes: 0,
    });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result).toEqual({
      watchedEpisodeCount: 0,
      watchedShowCount: 0,
      watchedMovieCount: 0,
      episodesRuntimeMinutes: 0,
      moviesRuntimeMinutes: 0,
      totalRuntimeMinutes: 0,
    });
  });

  it('reads userId only from its own input, never from any other source (isolation, ADR-0009)', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OTHER_USER_ID });

    expect(deps.statsReader.readStats).toHaveBeenCalledWith(OTHER_USER_ID);
    expect(deps.statsReader.readStats).not.toHaveBeenCalledWith(USER_ID);
  });
});
