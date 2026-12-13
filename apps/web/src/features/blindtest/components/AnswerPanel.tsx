import type { FormEvent, JSX } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BlindTestAnswerMode, BlindTestOutcome, BlindTestRound } from '@arcatv/shared';

import { Button } from '../../../components/ui/Button.js';
import { Input } from '../../../components/ui/Input.js';

export interface AnswerPanelProps {
  readonly round: BlindTestRound;
  readonly answerMode: BlindTestAnswerMode;
  readonly status: 'guessing' | 'selfReveal' | 'revealed';
  readonly lastOutcome: BlindTestOutcome | null;
  readonly onChoose: (choiceIndex: number) => void;
  readonly onSubmitFree: (guess: string) => void;
  /** Self-eval: reveal the answer first (so the player can actually check it). */
  readonly onRevealForSelf: () => void;
  /** Self-eval: after seeing the answer, the player declares right/wrong. */
  readonly onSelfEvaluate: (correct: boolean) => void;
  readonly onSkip: () => void;
}

function choiceClasses(index: number, correctIndex: number | null, pickedIndex: number | null, revealed: boolean): string {
  const base = 'w-full rounded-md border px-4 py-2.5 text-left text-sm font-medium transition-colors';
  if (!revealed) {
    return `${base} border-slate-700 bg-slate-900 text-slate-100 hover:border-sky-500 hover:bg-slate-800`;
  }
  if (index === correctIndex) return `${base} border-emerald-500 bg-emerald-500/15 text-emerald-200`;
  if (index === pickedIndex) return `${base} border-red-500 bg-red-500/15 text-red-200`;
  return `${base} border-slate-800 bg-slate-900/50 text-slate-400`;
}

/**
 * The per-round answer surface — designed for one tap on mobile:
 *  - mcq: tap a choice; free: type + submit;
 *  - self-eval: tap "reveal" (the answer is shown so you can actually check it),
 *    then declare "got it"/"missed".
 * Once the round is scored it shows compact feedback (and, for mcq, which choice
 * was right); advancing to the next round is handled by the player (auto), so
 * there is no mandatory "next" button here. Local state resets each round via a
 * per-round key.
 */
export function AnswerPanel(props: AnswerPanelProps): JSX.Element {
  const { t } = useTranslation();
  const { round, answerMode, status, lastOutcome } = props;
  const [pickedIndex, setPickedIndex] = useState<number | null>(null);
  const [freeGuess, setFreeGuess] = useState('');
  const revealed = status === 'revealed';

  // Self-eval: the answer is now shown — the player declares whether they had it.
  if (status === 'selfReveal') {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-center text-sm text-slate-300">{t('blindTest.player.selfEvalQuestion')}</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => props.onSelfEvaluate(true)}
            className="flex-1 rounded-md border border-emerald-500 bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-200 hover:bg-emerald-500/25"
          >
            {t('blindTest.player.iGotIt')}
          </button>
          <button
            type="button"
            onClick={() => props.onSelfEvaluate(false)}
            className="flex-1 rounded-md border border-red-500 bg-red-500/15 px-4 py-3 text-sm font-semibold text-red-200 hover:bg-red-500/25"
          >
            {t('blindTest.player.iMissedIt')}
          </button>
        </div>
      </div>
    );
  }

  function handleChoose(index: number): void {
    setPickedIndex(index);
    props.onChoose(index);
  }

  function handleFreeSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (freeGuess.trim().length === 0) return;
    props.onSubmitFree(freeGuess);
  }

  if (revealed) {
    const feedbackKey =
      lastOutcome === 'correct'
        ? 'blindTest.player.correct'
        : lastOutcome === 'wrong'
          ? 'blindTest.player.wrong'
          : lastOutcome === 'skipped'
            ? 'blindTest.player.skipped'
            : 'blindTest.player.timeout';
    const feedbackColor = lastOutcome === 'correct' ? 'text-emerald-400' : 'text-red-400';
    return (
      <div className="flex flex-col gap-2">
        {answerMode === 'mcq' && (
          <div className="flex flex-col gap-2" aria-hidden="true">
            {round.choices.map((choice, index) => (
              <div key={`${choice}-${String(index)}`} className={choiceClasses(index, round.correctChoiceIndex, pickedIndex, true)}>
                {choice}
              </div>
            ))}
          </div>
        )}
        <p className={`text-center text-sm font-semibold ${feedbackColor}`} role="status">
          {t(feedbackKey)}
        </p>
      </div>
    );
  }

  // status === 'guessing'
  return (
    <div className="flex flex-col gap-3">
      {answerMode === 'mcq' && (
        <div className="flex flex-col gap-2">
          {round.choices.map((choice, index) => (
            <button
              key={`${choice}-${String(index)}`}
              type="button"
              onClick={() => handleChoose(index)}
              className={choiceClasses(index, round.correctChoiceIndex, pickedIndex, false)}
            >
              {choice}
            </button>
          ))}
        </div>
      )}

      {answerMode === 'free' && (
        <form onSubmit={handleFreeSubmit} className="flex flex-col gap-2">
          <Input
            id="blindtest-guess"
            type="text"
            autoComplete="off"
            placeholder={t('blindTest.player.guessPlaceholder')}
            value={freeGuess}
            onChange={(event) => setFreeGuess(event.target.value)}
            aria-label={t('blindTest.player.guessPlaceholder')}
          />
          <Button type="submit" disabled={freeGuess.trim().length === 0}>
            {t('blindTest.player.validate')}
          </Button>
        </form>
      )}

      {answerMode === 'selfEval' && (
        <Button type="button" onClick={props.onRevealForSelf}>
          {t('blindTest.player.reveal')}
        </Button>
      )}

      <button
        type="button"
        onClick={props.onSkip}
        className="self-center text-sm text-slate-400 underline-offset-2 hover:text-slate-200 hover:underline"
      >
        {t('blindTest.player.skip')}
      </button>
    </div>
  );
}
