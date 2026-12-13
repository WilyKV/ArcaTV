import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { redactSynopsis, type BlindTestRound } from '@arcatv/shared';

import { Spinner } from '../../../components/ui/Spinner.js';
import { useRoundOverview } from '../hooks/use-round-overview.js';
import { BlurPoster } from './BlurPoster.js';

export interface SynopsisPromptProps {
  readonly round: BlindTestRound;
  readonly fractionRemaining: number;
  readonly revealed: boolean;
  readonly aggressive: boolean;
  readonly maxBlurPx: number;
}

/**
 * A synopsis round: shows the overview with the title (and, on hard difficulty,
 * character/place names) redacted. Falls back to a blurred poster when the
 * overview is still loading-less/missing, so a title without a synopsis is still
 * playable rather than a dead round.
 */
export function SynopsisPrompt({ round, fractionRemaining, revealed, aggressive, maxBlurPx }: SynopsisPromptProps): JSX.Element {
  const { t } = useTranslation();
  const { data: overview, isPending, isError } = useRoundOverview(round);

  if (isPending) {
    return (
      <div className="flex aspect-[2/3] w-full items-center justify-center rounded-lg bg-slate-900">
        <Spinner />
      </div>
    );
  }

  const text = overview ?? '';
  if (isError || text.trim().length === 0) {
    return <BlurPoster posterPath={round.posterPath} maxBlurPx={maxBlurPx} fractionRemaining={fractionRemaining} revealed={revealed} alt={round.title} />;
  }

  return (
    <div className="flex min-h-[16rem] w-full flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-5">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('blindTest.player.synopsisLabel')}</span>
      <p className="whitespace-pre-line text-base leading-relaxed text-slate-200">
        {revealed ? text : redactSynopsis(text, round.title, { aggressive })}
      </p>
    </div>
  );
}
