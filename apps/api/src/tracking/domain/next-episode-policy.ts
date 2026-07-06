/**
 * Pure domain policy — no I/O, no Prisma, no NestJS DI. Backs
 * `GetNextEpisodeUseCase` and the bulk-marking use-cases (which reuse
 * `EpisodeCandidate` and its broadcast ordering, though NOT this exact
 * selection function — see mark-season-watched.use-case.ts / doc comments).
 *
 * Rule (InitialPrompt.md tracking decision): the next episode is the FIRST
 * one, ordered by (seasonNumber, episodeNumber) ascending, that is:
 *   - not already in `watchedEpisodeIds`, AND
 *   - not strictly in the future (`airDate === null` counts as available;
 *     `airDate > now` is excluded; `airDate <= now`, including exactly `now`,
 *     is included).
 * "No next episode" is a valid, explicit `null` result — never an error.
 */

export interface EpisodeCandidate {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  airDate: Date | null;
  /**
   * Optional: the selection policy itself never reads it (broadcast order +
   * availability only). Populated by the repository so
   * `GetNextEpisodeUseCase`'s HTTP caller (`tracking.controller.ts`) can fill
   * `nextEpisodeSummarySchema.title` without a second round-trip — omitted
   * entirely by every domain/use-case spec's own test doubles.
   */
  title?: string | null;
}

export interface SelectNextEpisodeInput {
  episodes: EpisodeCandidate[];
  watchedEpisodeIds: ReadonlySet<string>;
  now: Date;
}

/** Broadcast order comparator, reused by the bulk-marking use-cases. */
export function compareBroadcastOrder(a: EpisodeCandidate, b: EpisodeCandidate): number {
  return a.seasonNumber !== b.seasonNumber ? a.seasonNumber - b.seasonNumber : a.episodeNumber - b.episodeNumber;
}

function isAvailable(episode: EpisodeCandidate, now: Date): boolean {
  return episode.airDate === null || episode.airDate.getTime() <= now.getTime();
}

export function selectNextEpisode(input: SelectNextEpisodeInput): EpisodeCandidate | null {
  const sorted = [...input.episodes].sort(compareBroadcastOrder);
  for (const episode of sorted) {
    if (input.watchedEpisodeIds.has(episode.id)) {
      continue;
    }
    if (!isAvailable(episode, input.now)) {
      continue;
    }
    return episode;
  }
  return null;
}
