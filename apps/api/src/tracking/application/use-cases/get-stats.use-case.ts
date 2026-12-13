/**
 * Backs `GET /tracking/stats` (E6 tranche 1 — personal viewing statistics).
 * userId-scoped via `@CurrentUser()` (ADR-0009); NO path/query params at all,
 * so — unlike every sibling use-case in this directory — there is NO
 * `assertOwnedTrackedItem` ownership check and NO `TrackedItemNotFoundError`
 * branch: a single reader port is asked for this caller's raw numbers, and
 * this use-case's only real job is adding the two runtime sums together.
 *
 * `totalRuntimeMinutes` is NEVER read from the port — it is ALWAYS computed
 * here as `episodesRuntimeMinutes + moviesRuntimeMinutes`, so a
 * stale/independently-wrong repository-side total can never leak through.
 */

export interface RawStats {
  watchedEpisodeCount: number;
  watchedShowCount: number;
  watchedMovieCount: number;
  episodesRuntimeMinutes: number;
  moviesRuntimeMinutes: number;
}

export interface GetStatsReaderPort {
  readStats(userId: string): Promise<RawStats>;
}

export interface GetStatsUseCaseDeps {
  statsReader: GetStatsReaderPort;
}

export interface GetStatsInput {
  userId: string;
}

export type StatsResult = RawStats & { totalRuntimeMinutes: number };

export class GetStatsUseCase {
  constructor(private readonly deps: GetStatsUseCaseDeps) {}

  async execute(input: GetStatsInput): Promise<StatsResult> {
    const raw = await this.deps.statsReader.readStats(input.userId);
    return { ...raw, totalRuntimeMinutes: raw.episodesRuntimeMinutes + raw.moviesRuntimeMinutes };
  }
}
