import type { ClockPort } from '../ports/clock.port.js';

/**
 * Backs `GET /tracking/upcoming` (E4 — the "À venir" release calendar).
 * userId-scoped via `@CurrentUser()` (ADR-0009); the only path/query input is
 * a bounded `limit`, so — like `GetStatsUseCase` and unlike the per-item
 * use-cases — there is NO `assertOwnedTrackedItem` ownership check: a single
 * reader port is asked for THIS caller's upcoming episodes and nothing else.
 *
 * "Now" is taken exclusively from the injected `ClockPort` (never `new Date()`
 * inline) and handed to the reader as the `from` boundary, so the use-case
 * stays deterministic in tests and the "today or later" cut-off lives in one
 * place. The airDate comparison itself (a `@db.Date` >= `from::date`) is the
 * repository's concern — see `PrismaTrackingRepository.findUpcomingEpisodes`.
 */

export interface UpcomingEpisode {
  showTmdbId: number;
  showTitle: string;
  posterPath: string | null;
  episodeId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  airDate: Date;
}

export interface GetUpcomingEpisodesReaderPort {
  findUpcoming(input: { userId: string; from: Date; limit: number }): Promise<UpcomingEpisode[]>;
}

export interface GetUpcomingEpisodesUseCaseDeps {
  upcomingReader: GetUpcomingEpisodesReaderPort;
  clock: ClockPort;
}

export interface GetUpcomingEpisodesInput {
  userId: string;
  limit: number;
}

export class GetUpcomingEpisodesUseCase {
  constructor(private readonly deps: GetUpcomingEpisodesUseCaseDeps) {}

  async execute(input: GetUpcomingEpisodesInput): Promise<UpcomingEpisode[]> {
    return this.deps.upcomingReader.findUpcoming({
      userId: input.userId,
      from: this.deps.clock.now(),
      limit: input.limit,
    });
  }
}
