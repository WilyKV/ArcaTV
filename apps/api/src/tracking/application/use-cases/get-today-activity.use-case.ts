/**
 * Backs `GET /tracking/today-activity` — the caller's episode-watch activity
 * since a client-supplied instant (`since`, the start of their local day),
 * feeding the daily-challenges progress bar for cloud-backed users.
 *
 * userId-scoped via `@CurrentUser()` (ADR-0009); like GetStatsUseCase there is
 * no ownership check — a single reader port is asked for this caller's raw
 * counts and nothing else. `since` is passed straight through; the reader
 * bounds the scan to `watched_at >= since` for this user only.
 */

export interface TodayActivity {
  episodesToday: number;
  minutesToday: number;
}

export interface GetTodayActivityReaderPort {
  readTodayActivity(userId: string, since: Date): Promise<TodayActivity>;
}

export interface GetTodayActivityUseCaseDeps {
  activityReader: GetTodayActivityReaderPort;
}

export interface GetTodayActivityInput {
  userId: string;
  since: Date;
}

export class GetTodayActivityUseCase {
  constructor(private readonly deps: GetTodayActivityUseCaseDeps) {}

  async execute(input: GetTodayActivityInput): Promise<TodayActivity> {
    return this.deps.activityReader.readTodayActivity(input.userId, input.since);
  }
}
