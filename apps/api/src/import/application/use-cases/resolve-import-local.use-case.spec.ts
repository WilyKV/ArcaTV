import { describe, expect, it, jest } from '@jest/globals';

import { mapTvTimeStatusToTrackStatus } from '../../domain/tvtime-status-to-track-status.js';
import { V2_CONSOLIDATED_FILE_NAME } from '../../domain/parsing/source-format.js';
import type { ArchiveReaderPort, ArchiveRow } from '../ports/archive-reader.port.js';
import type { ClockPort } from '../ports/clock.port.js';
import type { ListItemResolverPort } from '../ports/list-item-resolver.port.js';
import type { MovieResolverPort } from '../ports/movie-resolver.port.js';
import type { SeriesResolverPort } from '../ports/series-resolver.port.js';
import { ResolveImportLocalUseCase } from './resolve-import-local.use-case.js';

const KNOWN_TVDB = 84958;
const KNOWN_TMDB = 1396;
const NOW = new Date('2026-07-14T00:00:00.000Z');

function v2Row(rowNumber: number, columns: Record<string, string>): ArchiveRow {
  return { fileTag: V2_CONSOLIDATED_FILE_NAME, rowNumber, columns };
}

function createDeps(rows: ArchiveRow[]): {
  archiveReader: Pick<ArchiveReaderPort, 'readRelevantRows'>;
  seriesResolverFactory: () => SeriesResolverPort;
  movieResolverFactory: () => MovieResolverPort;
  listItemResolverFactory: () => ListItemResolverPort;
  clock: ClockPort;
} {
  const seriesResolver: SeriesResolverPort = {
    resolveByTvdbId: jest.fn<SeriesResolverPort['resolveByTvdbId']>((tvdbId: number) =>
      Promise.resolve(
        tvdbId === KNOWN_TVDB
          ? { outcome: 'resolved', showId: 'show-1', showTmdbId: KNOWN_TMDB }
          : { outcome: 'unresolved', reason: `No TMDB match for TVDB ${tvdbId}` },
      ),
    ),
  };
  const movieResolver: MovieResolverPort = {
    resolveByTitle: jest.fn<MovieResolverPort['resolveByTitle']>(() =>
      Promise.resolve({ outcome: 'unresolved', reason: 'no movie' }),
    ),
  };
  const listItemResolver: ListItemResolverPort = {
    resolveByTvdbId: jest.fn<ListItemResolverPort['resolveByTvdbId']>(() =>
      Promise.resolve({ outcome: 'unresolved', reason: 'no list item' }),
    ),
  };
  return {
    archiveReader: { readRelevantRows: jest.fn<ArchiveReaderPort['readRelevantRows']>(() => Promise.resolve(rows)) },
    seriesResolverFactory: () => seriesResolver,
    movieResolverFactory: () => movieResolver,
    listItemResolverFactory: () => listItemResolver,
    clock: { now: () => NOW },
  };
}

describe('ResolveImportLocalUseCase', () => {
  it('resolves followed series into tracked shows with the mapped status', async () => {
    const deps = createDeps([
      v2Row(1, { key: 'user-series-a', s_id: String(KNOWN_TVDB), series_name: 'Firefly' }),
    ]);
    const result = await new ResolveImportLocalUseCase(deps).execute({ fileBuffer: Buffer.from('') });

    expect(result.trackedShows).toEqual([{ tmdbId: KNOWN_TMDB, status: mapTvTimeStatusToTrackStatus('following') }]);
    expect(result.summary.shows).toBe(1);
  });

  it('reports an unresolvable series in the unresolved list with its title and reason', async () => {
    const deps = createDeps([v2Row(1, { key: 'user-series-a', s_id: '99999', series_name: 'Unknown Show' })]);
    const result = await new ResolveImportLocalUseCase(deps).execute({ fileBuffer: Buffer.from('') });

    expect(result.trackedShows).toEqual([]);
    expect(result.unresolved).toEqual([
      { title: 'Unknown Show', mediaType: 'show', reason: 'No TMDB match for TVDB 99999' },
    ]);
    expect(result.summary.unresolved).toBe(1);
  });

  it('collects episode watches and dedups the same (show, season, episode), falling back to clock.now for missing dates', async () => {
    const deps = createDeps([
      v2Row(1, { key: 'watch-episode-a', s_id: String(KNOWN_TVDB), season_number: '1', episode_number: '1', series_name: 'Firefly' }),
      v2Row(2, { key: 'watch-episode-b', s_id: String(KNOWN_TVDB), season_number: '1', episode_number: '1', series_name: 'Firefly' }),
      v2Row(3, { key: 'watch-episode-c', s_id: String(KNOWN_TVDB), season_number: '1', episode_number: '2', series_name: 'Firefly' }),
    ]);
    const result = await new ResolveImportLocalUseCase(deps).execute({ fileBuffer: Buffer.from('') });

    expect(result.episodeWatches).toEqual([
      { showTmdbId: KNOWN_TMDB, seasonNumber: 1, episodeNumber: 1, watchedAt: NOW.toISOString() },
      { showTmdbId: KNOWN_TMDB, seasonNumber: 1, episodeNumber: 2, watchedAt: NOW.toISOString() },
    ]);
    expect(result.summary.episodesWatched).toBe(2);
  });

  it('returns all-empty collections for an archive with no relevant rows', async () => {
    const result = await new ResolveImportLocalUseCase(createDeps([])).execute({ fileBuffer: Buffer.from('') });
    expect(result).toEqual({
      summary: { shows: 0, episodesWatched: 0, movies: 0, favorites: 0, ratings: 0, lists: 0, unresolved: 0 },
      trackedShows: [],
      trackedMovies: [],
      episodeWatches: [],
      favorites: [],
      ratings: [],
      lists: [],
      unresolved: [],
    });
  });
});
