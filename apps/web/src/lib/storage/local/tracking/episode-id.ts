/**
 * Deterministic local episode identifier.
 *
 * On the cloud path every episode has a server-assigned UUID (its Postgres
 * primary key). The local-first path has no such database, so it synthesizes a
 * STABLE id from the coordinates that never change for a given episode: the
 * show's TMDB id + season number + episode number. Stability matters — marking
 * an episode watched and later re-reading the episodes view must resolve to the
 * same id across separate catalog fetches.
 *
 * This id is internal to the local strategy (it is never sent to the server and
 * never validated against the wire schemas' `.uuid()`), so a readable composite
 * is preferable to a random UUID, which could not be recomputed from the
 * catalog alone.
 */
const LOCAL_EPISODE_ID_PREFIX = 'local-ep';

export interface LocalEpisodeCoordinates {
  readonly showTmdbId: number;
  readonly seasonNumber: number;
  readonly episodeNumber: number;
}

export function makeLocalEpisodeId(coords: LocalEpisodeCoordinates): string {
  return `${LOCAL_EPISODE_ID_PREFIX}:${coords.showTmdbId}:${coords.seasonNumber}:${coords.episodeNumber}`;
}

export function parseLocalEpisodeId(episodeId: string): LocalEpisodeCoordinates | null {
  const parts = episodeId.split(':');
  if (parts.length !== 4 || parts[0] !== LOCAL_EPISODE_ID_PREFIX) return null;
  const showTmdbId = Number(parts[1]);
  const seasonNumber = Number(parts[2]);
  const episodeNumber = Number(parts[3]);
  if (!Number.isInteger(showTmdbId) || !Number.isInteger(seasonNumber) || !Number.isInteger(episodeNumber)) {
    return null;
  }
  return { showTmdbId, seasonNumber, episodeNumber };
}
