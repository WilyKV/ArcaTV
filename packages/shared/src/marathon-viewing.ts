import type { ListDuration, ListItemViewing, ListProgress } from './contracts/lists.contract.js';

interface ViewingUnit {
  runtimeMinutes: number | null;
  watched: boolean;
}

/** One viewing unit is a film or an episode, irrespective of its duration. */
export function countMarathonViewing(units: readonly ViewingUnit[]): Omit<ListItemViewing, 'status'> {
  let watchedUnits = 0;
  let knownMinutes = 0;
  let missingDurationCount = 0;
  for (const unit of units) {
    if (unit.watched) watchedUnits++;
    if (unit.runtimeMinutes !== null && unit.runtimeMinutes > 0) knownMinutes += unit.runtimeMinutes;
    else missingDurationCount++;
  }
  return { totalUnits: units.length, watchedUnits, knownMinutes, missingDurationCount };
}

export function summarizeMarathonProgress(viewing: readonly (Pick<ListItemViewing, 'totalUnits' | 'watchedUnits'> | undefined)[]): ListProgress {
  const progress: ListProgress = { totalUnits: 0, watchedUnits: 0, partial: false };
  for (const item of viewing) {
    if (!item || item.totalUnits === 0) {
      progress.partial = true;
      continue;
    }
    progress.totalUnits += item.totalUnits;
    progress.watchedUnits += item.watchedUnits;
  }
  return progress;
}

export function marathonWatchedPercent({ watchedUnits, totalUnits }: ListProgress): number | null {
  if (totalUnits === 0) return null;
  return watchedUnits >= totalUnits ? 100 : Math.floor(100 * watchedUnits / totalUnits);
}

export function summarizeMarathonDuration(
  viewing: readonly (Pick<ListItemViewing, 'knownMinutes' | 'totalUnits' | 'missingDurationCount'> | undefined)[],
): ListDuration {
  const duration: ListDuration = { knownMinutes: 0, partial: false };
  for (const item of viewing) {
    duration.knownMinutes += item?.knownMinutes ?? 0;
    duration.partial ||= !item || item.totalUnits === 0 || item.missingDurationCount > 0;
  }
  return duration;
}
