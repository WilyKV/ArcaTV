/**
 * Pure domain policy — no I/O. Backs `GetProgressUseCase`'s show branch and
 * `ListLibraryUseCase`'s per-row progress computation. Movies have no
 * equivalent (InitialPrompt.md tracking decision: "films : pas de
 * progression % (statut seul)") — see get-progress.use-case.ts.
 */

export interface ShowProgressInput {
  watchedEpisodes: number;
  totalEpisodes: number;
}

export interface ShowProgressResult {
  watchedEpisodes: number;
  totalEpisodes: number;
  percent: number;
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateShowProgress(input: ShowProgressInput): ShowProgressResult {
  const { watchedEpisodes, totalEpisodes } = input;
  if (totalEpisodes === 0) {
    return { watchedEpisodes, totalEpisodes, percent: 0 };
  }
  const rawPercent = (watchedEpisodes / totalEpisodes) * 100;
  const percent = Math.min(100, roundToTwoDecimals(rawPercent));
  return { watchedEpisodes, totalEpisodes, percent };
}
