import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { BlindTestConfig, BlindTestPlaylist, BlindTestRound } from '@arcatv/shared';

import { useBlindTestEngine } from '../../../src/features/blindtest/hooks/use-blindtest-engine.js';

const CONFIG: BlindTestConfig = {
  mediaFilter: 'both',
  showCount: 2,
  movieCount: 0,
  visualModes: ['poster'],
  answerMode: 'mcq',
  difficulty: 'normal',
  timerSeconds: 30,
  ratingMin: null,
  seed: 'seed-engine',
};

function round(index: number, title: string): BlindTestRound {
  return {
    index,
    mediaType: 'show',
    tmdbId: index + 1,
    title,
    posterPath: '/p.jpg',
    year: null,
    visualMode: 'poster',
    choices: [title, 'Other A', 'Other B', 'Other C'],
    correctChoiceIndex: 0,
  };
}

const PLAYLIST: BlindTestPlaylist = {
  seed: 'seed-engine',
  config: CONFIG,
  rounds: [round(0, 'First'), round(1, 'Second')],
};

describe('useBlindTestEngine', () => {
  it('starts on the first round in guessing state', () => {
    const { result } = renderHook(() => useBlindTestEngine(PLAYLIST));
    expect(result.current.status).toBe('guessing');
    expect(result.current.index).toBe(0);
    expect(result.current.totalRounds).toBe(2);
    expect(result.current.round?.title).toBe('First');
  });

  it('scores a correct choice, extends the combo, and advances', () => {
    const { result } = renderHook(() => useBlindTestEngine(PLAYLIST));

    act(() => result.current.choose(0)); // correct
    expect(result.current.status).toBe('revealed');
    expect(result.current.lastResult?.outcome).toBe('correct');
    expect(result.current.lastResult?.points).toBeGreaterThan(0);
    expect(result.current.combo).toBe(1);

    act(() => result.current.next());
    expect(result.current.status).toBe('guessing');
    expect(result.current.index).toBe(1);
  });

  it('resets the combo on a wrong answer and finishes with a summary', () => {
    const { result } = renderHook(() => useBlindTestEngine(PLAYLIST));

    act(() => result.current.choose(0)); // round 0 correct
    act(() => result.current.next());
    act(() => result.current.choose(1)); // round 1 wrong (correct is index 0)
    expect(result.current.lastResult?.outcome).toBe('wrong');
    expect(result.current.combo).toBe(0);

    act(() => result.current.next());
    expect(result.current.status).toBe('finished');
    expect(result.current.summary).not.toBeNull();
    expect(result.current.summary?.correctCount).toBe(1);
    expect(result.current.summary?.totalRounds).toBe(2);
    expect(result.current.summary?.accuracyPercent).toBe(50);
  });

  it('supports the self-eval reveal → verdict flow', () => {
    const { result } = renderHook(() => useBlindTestEngine(PLAYLIST));

    act(() => result.current.revealForSelf());
    expect(result.current.status).toBe('selfReveal');

    act(() => result.current.selfEvaluate(true));
    expect(result.current.status).toBe('revealed');
    expect(result.current.lastResult?.outcome).toBe('correct');
  });

  it('ends the run at the first miss in sudden death, scoring over rounds played', () => {
    const suddenDeath: BlindTestPlaylist = {
      ...PLAYLIST,
      config: { ...CONFIG, suddenDeath: true },
    };
    const { result } = renderHook(() => useBlindTestEngine(suddenDeath));

    act(() => result.current.choose(1)); // round 0 wrong
    expect(result.current.status).toBe('revealed');

    act(() => result.current.next()); // sudden death → finished, round 1 never played
    expect(result.current.status).toBe('finished');
    expect(result.current.summary?.totalRounds).toBe(1);
    expect(result.current.summary?.correctCount).toBe(0);
  });

  it('gates each round behind a ready state when autoStart is false (pass-and-play)', () => {
    const { result } = renderHook(() => useBlindTestEngine(PLAYLIST, { autoStart: false }));
    expect(result.current.status).toBe('ready');

    act(() => result.current.begin());
    expect(result.current.status).toBe('guessing');

    act(() => result.current.choose(0));
    act(() => result.current.next());
    // Next round is gated again, not auto-started.
    expect(result.current.status).toBe('ready');
    expect(result.current.index).toBe(1);
  });

  it('finishes immediately for an empty playlist', () => {
    const empty: BlindTestPlaylist = { ...PLAYLIST, rounds: [] };
    const { result } = renderHook(() => useBlindTestEngine(empty));
    expect(result.current.status).toBe('finished');
    expect(result.current.summary?.totalRounds).toBe(0);
  });
});
