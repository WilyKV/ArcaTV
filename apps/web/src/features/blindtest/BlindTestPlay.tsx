import type { JSX } from 'react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { DIFFICULTY_PRESETS, type BlindTestOutcome, type BlindTestPlaylist, type BlindTestRoundResult } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { AnswerPanel } from './components/AnswerPanel.js';
import { AudioPrompt } from './components/AudioPrompt.js';
import { BlurPoster } from './components/BlurPoster.js';
import { CountdownRing } from './components/CountdownRing.js';
import { RevealCard } from './components/RevealCard.js';
import { SynopsisPrompt } from './components/SynopsisPrompt.js';
import { BlindTestResults } from './BlindTestResults.js';
import { useBlindTestEngine } from './hooks/use-blindtest-engine.js';
import { useBlindTestHistory } from './hooks/use-blindtest-history.js';

export interface BlindTestPlayProps {
  readonly playlist: BlindTestPlaylist;
  /** Local players for pass-and-play (1 = solo). */
  readonly playerCount: number;
  /** A friend's score to beat when this run is an accepted exact challenge. */
  readonly scoreToBeat: number | null;
  /** Start another run (same or missed-only playlist) — the parent remounts us. */
  readonly onPlay: (playlist: BlindTestPlaylist) => void;
  readonly onExit: () => void;
}

/** How long the answer stays revealed before auto-advancing (no mandatory tap). */
const AUTO_ADVANCE_MS = 2400;

function runningScore(results: readonly { readonly points: number }[]): number {
  return results.reduce((sum, r) => sum + r.points, 0);
}

function outcomeDotClass(outcome: BlindTestOutcome | undefined): string {
  if (outcome === 'correct') return 'bg-emerald-500';
  if (outcome === undefined) return 'bg-slate-700';
  return 'bg-red-500';
}

function RoundProgress({
  total,
  currentIndex,
  results,
}: {
  readonly total: number;
  readonly currentIndex: number;
  readonly results: readonly BlindTestRoundResult[];
}): JSX.Element {
  const byIndex = new Map(results.map((r) => [r.roundIndex, r.outcome]));
  return (
    <div className="flex gap-1" aria-hidden="true">
      {Array.from({ length: total }, (_unused, index) => {
        const outcome = byIndex.get(index);
        const isCurrent = index === currentIndex && outcome === undefined;
        return (
          <div
            key={index}
            className={`h-1.5 flex-1 rounded-full ${outcomeDotClass(outcome)} ${isCurrent ? 'ring-2 ring-sky-400/50' : ''}`}
          />
        );
      })}
    </div>
  );
}

export function BlindTestPlay({ playlist, playerCount, scoreToBeat, onPlay, onExit }: BlindTestPlayProps): JSX.Element {
  const { t } = useTranslation();
  const engine = useBlindTestEngine(playlist, { autoStart: playerCount <= 1 });
  const { record } = useBlindTestHistory();
  const recordedRef = useRef(false);
  const preset = DIFFICULTY_PRESETS[playlist.config.difficulty];

  useEffect(() => {
    if (engine.summary === null || recordedRef.current) return;
    recordedRef.current = true;
    record(
      engine.summary,
      {
        mediaFilter: playlist.config.mediaFilter,
        answerMode: playlist.config.answerMode,
        difficulty: playlist.config.difficulty,
      },
      new Date().toISOString(),
      crypto.randomUUID(),
    );
  }, [engine.summary, playlist.config, record]);

  // Auto-advance shortly after a round is revealed, so there is no mandatory
  // "next" tap on mobile (the reveal shows the answer, then it moves on). The
  // optional "continue" button below advances immediately for the impatient.
  const { status: engineStatus, index: engineIndex, next: engineNext } = engine;
  useEffect(() => {
    if (engineStatus !== 'revealed') return undefined;
    const id = window.setTimeout(() => engineNext(), AUTO_ADVANCE_MS);
    return () => window.clearTimeout(id);
  }, [engineStatus, engineIndex, engineNext]);

  if (engine.summary !== null) {
    return (
      <BlindTestResults
        playlist={playlist}
        results={engine.results}
        summary={engine.summary}
        playerCount={playerCount}
        scoreToBeat={scoreToBeat}
        onPlay={onPlay}
        onExit={onExit}
      />
    );
  }

  const round = engine.round;
  if (round === null) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-slate-300">{t('blindTest.play.emptyPlaylist')}</p>
        <button type="button" onClick={onExit} className="text-sm text-sky-400 hover:underline">
          {t('blindTest.play.back')}
        </button>
      </div>
    );
  }

  const currentPlayer = (engine.index % playerCount) + 1;

  // Pass-and-play hand-off gate: the timer is frozen until this player taps go.
  if (engine.status === 'ready') {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-6 py-16 text-center">
        <span className="text-5xl" aria-hidden="true">
          🎮
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-sm text-slate-400">{t('blindTest.play.roundProgress', { current: engine.index + 1, total: engine.totalRounds })}</p>
          {playerCount > 1 && <h2 className="text-2xl font-bold text-slate-50">{t('blindTest.play.player', { number: currentPlayer })}</h2>}
          <p className="text-slate-300">{t('blindTest.play.ready')}</p>
        </div>
        <Button type="button" onClick={engine.begin}>
          ▶ {t('blindTest.play.begin')}
        </Button>
        <button type="button" onClick={onExit} className="text-xs text-slate-400 hover:text-slate-200 hover:underline">
          {t('blindTest.play.quit')}
        </button>
      </div>
    );
  }

  // `scored` = the round is resolved. `answerShown` also covers self-eval's
  // reveal step, during which the answer is visible (so the player can actually
  // check it) but no verdict has been given yet.
  const scored = engine.status === 'revealed';
  const answerShown = scored || engine.status === 'selfReveal';
  const answerPanelStatus: 'guessing' | 'selfReveal' | 'revealed' =
    engine.status === 'revealed' ? 'revealed' : engine.status === 'selfReveal' ? 'selfReveal' : 'guessing';

  const media =
    round.visualMode === 'audio' ? (
      <AudioPrompt round={round} fractionRemaining={engine.fractionRemaining} revealed={answerShown} maxBlurPx={preset.posterBlurPx} />
    ) : round.visualMode === 'synopsis' ? (
      <SynopsisPrompt
        round={round}
        fractionRemaining={engine.fractionRemaining}
        revealed={answerShown}
        aggressive={preset.aggressiveRedaction}
        maxBlurPx={preset.posterBlurPx}
      />
    ) : (
      <BlurPoster
        posterPath={round.posterPath}
        maxBlurPx={preset.posterBlurPx}
        fractionRemaining={engine.fractionRemaining}
        revealed={answerShown}
        alt={round.title}
      />
    );

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3 sm:gap-4">
      {/* Header */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-slate-100">
              {t('blindTest.play.roundProgress', { current: engine.index + 1, total: engine.totalRounds })}
            </span>
            {playerCount > 1 && (
              <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-semibold text-sky-300">
                {t('blindTest.play.player', { number: currentPlayer })}
              </span>
            )}
            {playlist.config.suddenDeath === true && (
              <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-semibold text-red-300">
                {t('blindTest.setup.suddenDeath')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200 tabular-nums">
              {t('blindTest.play.score', { score: runningScore(engine.results) })}
            </span>
            <button type="button" onClick={onExit} className="text-xs text-slate-400 hover:text-slate-200 hover:underline">
              {t('blindTest.play.quit')}
            </button>
          </div>
        </div>
        <RoundProgress total={engine.totalRounds} currentIndex={engine.index} results={engine.results} />
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2 md:items-center">
        {/* Media column — small on phones so the whole round fits without scrolling.
            The countdown sits over the media (not on its own row) to save height. */}
        <div className="relative mx-auto w-full max-w-[9.5rem] sm:max-w-[13rem] md:max-w-[16rem]">
          {!answerShown && (
            <div className="absolute left-1.5 top-1.5 z-10 rounded-full bg-slate-950/70 p-0.5 backdrop-blur">
              <CountdownRing msRemaining={engine.msRemaining} fractionRemaining={engine.fractionRemaining} size={52} />
            </div>
          )}
          {engine.combo >= 2 && !answerShown && (
            <span className="bt-animate-pop absolute -right-2 -top-3 z-10 rounded-full bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 shadow-lg">
              🔥 ×{engine.combo}
            </span>
          )}
          {media}
        </div>

        {/* Controls column */}
        <div className="flex flex-col gap-3">
          {answerShown ? (
            <div className="bt-animate-fade-up">
              {/* points shown only once scored — during self-eval reveal it's not yet decided */}
              <RevealCard round={round} points={scored ? engine.lastResult?.points ?? 0 : 0} />
            </div>
          ) : (
            <p className="text-center text-sm text-slate-400 md:text-left">{t('blindTest.play.guessPrompt')}</p>
          )}

          <AnswerPanel
            key={round.index}
            round={round}
            answerMode={playlist.config.answerMode}
            status={answerPanelStatus}
            lastOutcome={scored ? engine.lastResult?.outcome ?? null : null}
            onChoose={engine.choose}
            onSubmitFree={engine.submitFree}
            onRevealForSelf={engine.revealForSelf}
            onSelfEvaluate={engine.selfEvaluate}
            onSkip={engine.skip}
          />

          {scored && (
            <button
              type="button"
              onClick={engine.next}
              className="self-center text-sm text-slate-400 hover:text-slate-200 hover:underline"
            >
              {t('blindTest.play.continue')} ›
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
