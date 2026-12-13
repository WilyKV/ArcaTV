import type { UpcomingEpisode } from '@arcatv/shared';

export interface UpcomingDateGroup {
  readonly airDate: string;
  readonly episodes: readonly UpcomingEpisode[];
}

/**
 * Groups a flat, already-air-date-sorted list of upcoming episodes into one
 * group per calendar day, preserving the incoming order (the backend returns
 * them soonest-first with a stable show/season/episode tiebreak, so both the
 * group order and the within-group order are just that order sliced by date).
 */
export function groupByAirDate(episodes: readonly UpcomingEpisode[]): UpcomingDateGroup[] {
  const groups: UpcomingDateGroup[] = [];
  let current: { airDate: string; episodes: UpcomingEpisode[] } | null = null;

  for (const episode of episodes) {
    if (current === null || current.airDate !== episode.airDate) {
      current = { airDate: episode.airDate, episodes: [episode] };
      groups.push(current);
    } else {
      current.episodes.push(episode);
    }
  }

  return groups;
}
