import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';

import {
  DIFFICULTY_PRESETS,
  isFuzzyMatch,
  scoreRound,
  summarize,
  type BlindTestOutcome,
  type BlindTestPlaylist,
  type BlindTestRound,
  type BlindTestRoundResult,
  type BlindTestSummary,
} from '@arcatv/shared';

/**
 * The blind-test game engine: a small reducer + a wall-clock timer. It owns the
 * per-round countdown, resolves an outcome into a score (via the shared pure
 * `scoreRound`), tracks the combo across rounds, and produces the final summary.
 * Kept UI-agnostic so the player component only renders state and calls actions.
 */

/**
 * `selfReveal` is a self-evaluation-only intermediate state: the player asked to
 * see the answer, so the timer is frozen (captured `msRemaining` is kept for
 * scoring) and the answer is shown, but no verdict has been declared yet — the
 * next click (`selfEvaluate`) resolves it into `revealed`.
 */
/**
 * `ready` is a pre-round gate used by pass-and-play (multi-player): the round is
 * loaded and the timer is at full but NOT running, so the device can be handed
 * to the next player, who taps to `begin()`. In single-player (autoStart) rounds
 * go straight to `guessing`.
 *
 * `selfReveal` is a self-evaluation-only intermediate state: the player asked to
 * see the answer, so the timer is frozen (captured `msRemaining` is kept for
 * scoring) and the answer is shown, but no verdict has been declared yet — the
 * next click (`selfEvaluate`) resolves it into `revealed`.
 */
type EngineStatus = 'ready' | 'guessing' | 'selfReveal' | 'revealed' | 'finished';

interface EngineState {
  readonly playlist: BlindTestPlaylist;
  /** Start each round running immediately (single-player) vs. behind a ready gate. */
  readonly autoStart: boolean;
  readonly status: EngineStatus;
  readonly index: number;
  readonly msRemaining: number;
  readonly combo: number;
  readonly results: readonly BlindTestRoundResult[];
  readonly lastResult: BlindTestRoundResult | null;
}

type EngineAction =
  | { readonly type: 'INIT'; readonly playlist: BlindTestPlaylist; readonly autoStart: boolean }
  | { readonly type: 'BEGIN' }
  | { readonly type: 'TICK'; readonly delta: number }
  | { readonly type: 'REVEAL_SELF' }
  | { readonly type: 'RESOLVE'; readonly outcome: BlindTestOutcome }
  | { readonly type: 'NEXT' };

function timerMsOf(playlist: BlindTestPlaylist): number {
  return playlist.config.timerSeconds * 1000;
}

function firstStatus(playlist: BlindTestPlaylist, autoStart: boolean): EngineStatus {
  if (playlist.rounds.length === 0) return 'finished';
  return autoStart ? 'guessing' : 'ready';
}

function init(playlist: BlindTestPlaylist, autoStart: boolean): EngineState {
  return {
    playlist,
    autoStart,
    status: firstStatus(playlist, autoStart),
    index: 0,
    msRemaining: timerMsOf(playlist),
    combo: 0,
    results: [],
    lastResult: null,
  };
}

/** Applies an outcome to the current round: scores it, freezes the timer, reveals. */
function resolve(state: EngineState, outcome: BlindTestOutcome, msRemaining: number): EngineState {
  const timerMs = timerMsOf(state.playlist);
  const scoreMultiplier = DIFFICULTY_PRESETS[state.playlist.config.difficulty].scoreMultiplier;
  const clampedMs = Math.max(0, Math.round(msRemaining));
  const { points, comboAfter } = scoreRound({
    outcome,
    msRemaining: clampedMs,
    timerMs,
    comboBefore: state.combo,
    scoreMultiplier,
  });
  const result: BlindTestRoundResult = {
    roundIndex: state.index,
    outcome,
    msRemaining: clampedMs,
    points,
    combo: comboAfter,
  };
  return {
    ...state,
    status: 'revealed',
    msRemaining: clampedMs,
    combo: comboAfter,
    results: [...state.results, result],
    lastResult: result,
  };
}

function reducer(state: EngineState, action: EngineAction): EngineState {
  switch (action.type) {
    case 'INIT':
      return init(action.playlist, action.autoStart);
    case 'BEGIN': {
      if (state.status !== 'ready') return state;
      return { ...state, status: 'guessing', msRemaining: timerMsOf(state.playlist) };
    }
    case 'TICK': {
      if (state.status !== 'guessing') return state;
      const next = state.msRemaining - action.delta;
      if (next <= 0) return resolve(state, 'timeout', 0);
      return { ...state, msRemaining: next };
    }
    case 'REVEAL_SELF': {
      if (state.status !== 'guessing') return state;
      return { ...state, status: 'selfReveal' };
    }
    case 'RESOLVE': {
      if (state.status !== 'guessing' && state.status !== 'selfReveal') return state;
      return resolve(state, action.outcome, state.msRemaining);
    }
    case 'NEXT': {
      if (state.status !== 'revealed') return state;
      // Mort subite: the first missed round ends the run immediately.
      const suddenDeathOut =
        state.playlist.config.suddenDeath === true && state.lastResult !== null && state.lastResult.outcome !== 'correct';
      const nextIndex = state.index + 1;
      if (suddenDeathOut || nextIndex >= state.playlist.rounds.length) {
        return { ...state, status: 'finished' };
      }
      return {
        ...state,
        index: nextIndex,
        status: state.autoStart ? 'guessing' : 'ready',
        msRemaining: timerMsOf(state.playlist),
      };
    }
    default:
      return state;
  }
}

const TICK_INTERVAL_MS = 100;

export interface UseBlindTestEngine {
  readonly status: EngineStatus;
  readonly index: number;
  readonly totalRounds: number;
  readonly round: BlindTestRound | null;
  readonly msRemaining: number;
  readonly timerMs: number;
  /** 1 at round start, 0 at timeout — drives the ring and the poster de-blur. */
  readonly fractionRemaining: number;
  readonly combo: number;
  readonly lastResult: BlindTestRoundResult | null;
  readonly results: readonly BlindTestRoundResult[];
  readonly summary: BlindTestSummary | null;
  begin: () => void;
  choose: (choiceIndex: number) => void;
  submitFree: (guess: string) => void;
  revealForSelf: () => void;
  selfEvaluate: (correct: boolean) => void;
  skip: () => void;
  next: () => void;
}

export interface UseBlindTestEngineOptions {
  /** Single-player: rounds start running immediately. Pass false for pass-and-play. */
  readonly autoStart?: boolean;
}

export function useBlindTestEngine(
  playlist: BlindTestPlaylist,
  options: UseBlindTestEngineOptions = {},
): UseBlindTestEngine {
  const autoStart = options.autoStart ?? true;
  const [state, dispatch] = useReducer(reducer, { playlist, autoStart }, ({ playlist: p, autoStart: a }) => init(p, a));

  // Re-initialize whenever a genuinely new playlist (or start mode) is played.
  useEffect(() => {
    dispatch({ type: 'INIT', playlist, autoStart });
  }, [playlist, autoStart]);

  // Wall-clock timer: tick only while guessing, using real elapsed time so a
  // throttled/background tab doesn't inflate the remaining time.
  const lastTickRef = useRef<number>(0);
  useEffect(() => {
    if (state.status !== 'guessing') return undefined;
    lastTickRef.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      dispatch({ type: 'TICK', delta });
    }, TICK_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [state.status, state.index]);

  const timerMs = timerMsOf(state.playlist);
  const round = state.status === 'finished' ? null : state.playlist.rounds[state.index] ?? null;

  const choose = useCallback(
    (choiceIndex: number): void => {
      if (round === null) return;
      dispatch({ type: 'RESOLVE', outcome: choiceIndex === round.correctChoiceIndex ? 'correct' : 'wrong' });
    },
    [round],
  );

  const submitFree = useCallback(
    (guess: string): void => {
      if (round === null) return;
      dispatch({ type: 'RESOLVE', outcome: isFuzzyMatch(guess, round.title) ? 'correct' : 'wrong' });
    },
    [round],
  );

  const begin = useCallback((): void => {
    dispatch({ type: 'BEGIN' });
  }, []);

  const revealForSelf = useCallback((): void => {
    dispatch({ type: 'REVEAL_SELF' });
  }, []);

  const selfEvaluate = useCallback((correct: boolean): void => {
    dispatch({ type: 'RESOLVE', outcome: correct ? 'correct' : 'wrong' });
  }, []);

  const skip = useCallback((): void => {
    dispatch({ type: 'RESOLVE', outcome: 'skipped' });
  }, []);

  const next = useCallback((): void => {
    dispatch({ type: 'NEXT' });
  }, []);

  const summary = useMemo<BlindTestSummary | null>(() => {
    if (state.status !== 'finished') return null;
    // `totalRounds` = rounds actually played (results.length) so a mort-subite
    // run that ends early reports accuracy over what was played, not the full
    // (unreached) playlist; equals the playlist length for a completed run.
    return summarize(state.playlist.seed, state.results);
  }, [state.status, state.playlist.seed, state.results]);

  return {
    status: state.status,
    index: state.index,
    totalRounds: state.playlist.rounds.length,
    round,
    msRemaining: state.msRemaining,
    timerMs,
    fractionRemaining: timerMs > 0 ? Math.max(0, Math.min(1, state.msRemaining / timerMs)) : 0,
    combo: state.combo,
    lastResult: state.lastResult,
    results: state.results,
    summary,
    begin,
    choose,
    submitFree,
    revealForSelf,
    selfEvaluate,
    skip,
    next,
  };
}
