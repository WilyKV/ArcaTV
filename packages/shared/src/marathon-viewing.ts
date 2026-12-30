import type { ListItemViewing } from './contracts/lists.contract.js';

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
