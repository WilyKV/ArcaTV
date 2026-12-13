import { describe, expect, it } from 'vitest';

import type { BlindTestConfig, BlindTestPlaylist } from '@arcatv/shared';

import {
  challengeSearchFromConfig,
  challengeUrlFromConfig,
  decodePlaylist,
  encodePlaylist,
  exactChallengeUrl,
  parseChallenge,
  parseChallengeSearch,
} from '../../../src/features/blindtest/blindtest-share.js';

const CONFIG: BlindTestConfig = {
  mediaFilter: 'both',
  showCount: 6,
  movieCount: 3,
  visualModes: ['poster', 'synopsis'],
  answerMode: 'free',
  difficulty: 'hard',
  timerSeconds: 20,
  ratingMin: 7,
  suddenDeath: true,
  seed: 'abc123',
};

describe('challenge share round-trip', () => {
  it('parses back the config it serialized', () => {
    const parsed = parseChallengeSearch(challengeSearchFromConfig(CONFIG));
    expect(parsed).toEqual({
      seed: 'abc123',
      mediaFilter: 'both',
      showCount: 6,
      movieCount: 3,
      visualModes: ['poster', 'synopsis'],
      answerMode: 'free',
      difficulty: 'hard',
      timerSeconds: 20,
      ratingMin: 7,
      suddenDeath: true,
    });
  });

  it('omits rating and suddenDeath when not set', () => {
    const search = challengeSearchFromConfig({ ...CONFIG, ratingMin: null, suddenDeath: false });
    expect(search.rating).toBeUndefined();
    expect(search.sd).toBeUndefined();
  });

  it('returns null when there is no seed', () => {
    expect(parseChallengeSearch({ media: 'both' })).toBeNull();
  });

  it('ignores out-of-range / invalid fields but keeps the seed', () => {
    const parsed = parseChallengeSearch({ seed: 's', shows: '999999', diff: 'bogus', timer: '3' });
    expect(parsed).toEqual({ seed: 's' });
  });

  it('builds an absolute URL on the given origin', () => {
    const url = challengeUrlFromConfig(CONFIG, 'https://arcatv.app');
    expect(url.startsWith('https://arcatv.app/blind-test?')).toBe(true);
    expect(url).toContain('seed=abc123');
  });
});

const PLAYLIST: BlindTestPlaylist = {
  seed: 'duel-1',
  config: { ...CONFIG, seed: 'duel-1' },
  rounds: [
    {
      index: 0,
      mediaType: 'show',
      tmdbId: 42,
      title: 'Amélie & Co',
      posterPath: '/p.jpg',
      year: 2001,
      visualMode: 'poster',
      choices: ['Amélie & Co', 'Other A', 'Other B', 'Other C'],
      correctChoiceIndex: 0,
    },
  ],
};

describe('exact challenge (encode/decode)', () => {
  it('round-trips a playlist through base64url, preserving unicode titles', () => {
    expect(decodePlaylist(encodePlaylist(PLAYLIST))).toEqual(PLAYLIST);
  });

  it('returns null for a malformed or invalid encoded playlist', () => {
    expect(decodePlaylist('not-base64!!')).toBeNull();
    expect(decodePlaylist(encodePlaylist({ ...PLAYLIST, rounds: [] }).slice(3))).toBeNull();
  });

  it('builds an exact challenge URL carrying the playlist and score', () => {
    const url = exactChallengeUrl(PLAYLIST, 1234, 'https://arcatv.app');
    expect(url.startsWith('https://arcatv.app/blind-test?')).toBe(true);
    expect(url).toContain('sc=1234');
  });
});

describe('parseChallenge', () => {
  it('prefers an exact playlist challenge and reads the score to beat', () => {
    const parsed = parseChallenge({ p: encodePlaylist(PLAYLIST), sc: '900' });
    expect(parsed).toEqual({ kind: 'exact', playlist: PLAYLIST, scoreToBeat: 900 });
  });

  it('falls back to a settings challenge when only a seed is present', () => {
    const parsed = parseChallenge({ seed: 'xyz', diff: 'hard' });
    expect(parsed?.kind).toBe('settings');
  });

  it('returns null when there is neither an exact playlist nor a seed', () => {
    expect(parseChallenge({ media: 'both' })).toBeNull();
  });
});
