/**
 * Parity tests for the client-side ports of the server's tracking policies.
 * Cases mirror the API domain specs so the two implementations cannot silently
 * diverge (see the doc comment in tracking-policies.ts).
 */
import { TrackStatus } from '@arcatv/shared';
import { describe, expect, it } from 'vitest';

import { makeLocalEpisodeId, parseLocalEpisodeId } from '../../../src/lib/storage/local/tracking/episode-id.js';
import {
  assembleShowEpisodesView,
  calculateShowProgress,
  deriveEffectiveStatus,
  selectNextEpisode,
  type EpisodeCandidate,
  type ShowEpisodeRow,
} from '../../../src/lib/storage/local/tracking/tracking-policies.js';

const NOW = new Date('2026-07-13T12:00:00.000Z');
const YESTERDAY = new Date('2026-07-12T00:00:00.000Z');
const TOMORROW = new Date('2026-07-14T00:00:00.000Z');

function candidate(partial: Partial<EpisodeCandidate> & Pick<EpisodeCandidate, 'id'>): EpisodeCandidate {
  return { seasonNumber: 1, episodeNumber: 1, airDate: null, ...partial };
}

describe('episode-id', () => {
  it('round-trips coordinates through make/parse', () => {
    const id = makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 2, episodeNumber: 5 });
    expect(id).toBe('local-ep:1399:2:5');
    expect(parseLocalEpisodeId(id)).toEqual({ showTmdbId: 1399, seasonNumber: 2, episodeNumber: 5 });
  });

  it('returns null for a foreign id shape', () => {
    expect(parseLocalEpisodeId('11111111-1111-4111-8111-111111111111')).toBeNull();
    expect(parseLocalEpisodeId('local-ep:1399:2')).toBeNull();
  });
});

describe('selectNextEpisode', () => {
  it('returns the first unwatched, available episode in broadcast order', () => {
    const episodes = [
      candidate({ id: 'a', seasonNumber: 1, episodeNumber: 2, airDate: YESTERDAY }),
      candidate({ id: 'b', seasonNumber: 1, episodeNumber: 1, airDate: YESTERDAY }),
    ];
    const next = selectNextEpisode({ episodes, watchedEpisodeIds: new Set(['b']), now: NOW });
    expect(next?.id).toBe('a');
  });

  it('skips strictly-future episodes but treats null airDate and exactly-now as available', () => {
    const future = [candidate({ id: 'f', airDate: TOMORROW })];
    expect(selectNextEpisode({ episodes: future, watchedEpisodeIds: new Set(), now: NOW })).toBeNull();

    const nullAir = [candidate({ id: 'n', airDate: null })];
    expect(selectNextEpisode({ episodes: nullAir, watchedEpisodeIds: new Set(), now: NOW })?.id).toBe('n');
  });

  it('returns null when everything is watched', () => {
    const episodes = [candidate({ id: 'a', airDate: YESTERDAY })];
    expect(selectNextEpisode({ episodes, watchedEpisodeIds: new Set(['a']), now: NOW })).toBeNull();
  });
});

describe('deriveEffectiveStatus', () => {
  it('passes movies through verbatim', () => {
    expect(
      deriveEffectiveStatus({ status: TrackStatus.PLANNED, mediaType: 'movie', watchedEpisodes: 0, totalEpisodes: 0 }),
    ).toBe(TrackStatus.PLANNED);
  });

  it('passes a show with unknown total (0) through verbatim, never forcing PLANNED', () => {
    expect(
      deriveEffectiveStatus({ status: TrackStatus.WATCHING, mediaType: 'show', watchedEpisodes: 0, totalEpisodes: 0 }),
    ).toBe(TrackStatus.WATCHING);
  });

  it('never progress-derives an explicit PAUSED/DROPPED', () => {
    expect(
      deriveEffectiveStatus({ status: TrackStatus.PAUSED, mediaType: 'show', watchedEpisodes: 10, totalEpisodes: 10 }),
    ).toBe(TrackStatus.PAUSED);
    expect(
      deriveEffectiveStatus({ status: TrackStatus.DROPPED, mediaType: 'show', watchedEpisodes: 0, totalEpisodes: 10 }),
    ).toBe(TrackStatus.DROPPED);
  });

  it('derives PLANNED/COMPLETED/WATCHING from progress otherwise', () => {
    expect(
      deriveEffectiveStatus({ status: TrackStatus.COMPLETED, mediaType: 'show', watchedEpisodes: 0, totalEpisodes: 10 }),
    ).toBe(TrackStatus.PLANNED);
    expect(
      deriveEffectiveStatus({ status: TrackStatus.PLANNED, mediaType: 'show', watchedEpisodes: 10, totalEpisodes: 10 }),
    ).toBe(TrackStatus.COMPLETED);
    expect(
      deriveEffectiveStatus({ status: TrackStatus.PLANNED, mediaType: 'show', watchedEpisodes: 3, totalEpisodes: 10 }),
    ).toBe(TrackStatus.WATCHING);
  });
});

describe('calculateShowProgress', () => {
  it('guards division by zero (percent 0 when total is 0)', () => {
    expect(calculateShowProgress({ watchedEpisodes: 0, totalEpisodes: 0 })).toEqual({
      watchedEpisodes: 0,
      totalEpisodes: 0,
      percent: 0,
    });
  });

  it('rounds to two decimals and caps at 100', () => {
    expect(calculateShowProgress({ watchedEpisodes: 1, totalEpisodes: 3 }).percent).toBe(33.33);
    expect(calculateShowProgress({ watchedEpisodes: 5, totalEpisodes: 5 }).percent).toBe(100);
  });
});

describe('assembleShowEpisodesView', () => {
  const rows: ShowEpisodeRow[] = [
    { id: 's0e1', seasonNumber: 0, episodeNumber: 1, title: 'Special', airDate: null },
    { id: 's1e2', seasonNumber: 1, episodeNumber: 2, title: 'Two', airDate: null },
    { id: 's1e1', seasonNumber: 1, episodeNumber: 1, title: 'One', airDate: null },
    { id: 's2e1', seasonNumber: 2, episodeNumber: 1, title: 'S2', airDate: null },
  ];

  it('sorts season 0 last, seasons ascending, episodes ascending, and merges watched flags', () => {
    const view = assembleShowEpisodesView(rows, new Set(['s1e1']));
    expect(view.seasons.map((s) => s.seasonNumber)).toEqual([1, 2, 0]);
    const season1 = view.seasons[0];
    expect(season1?.episodes.map((e) => e.episodeNumber)).toEqual([1, 2]);
    expect(season1?.watchedCount).toBe(1);
    expect(season1?.totalCount).toBe(2);
    expect(season1?.isComplete).toBe(false);
  });

  it('marks a season complete only when every episode is watched', () => {
    const view = assembleShowEpisodesView(rows, new Set(['s1e1', 's1e2']));
    expect(view.seasons[0]?.isComplete).toBe(true);
  });
});
