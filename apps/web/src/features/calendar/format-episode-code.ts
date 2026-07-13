/**
 * TV Time-style episode code, e.g. `S01E03`. Season/episode numbers are
 * zero-padded to at least two digits (season 0 "specials" renders as `S00`).
 */
export function formatEpisodeCode(seasonNumber: number, episodeNumber: number): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `S${pad(seasonNumber)}E${pad(episodeNumber)}`;
}
