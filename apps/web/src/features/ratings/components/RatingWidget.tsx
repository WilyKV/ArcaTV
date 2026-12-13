import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Spinner } from '../../../components/ui/Spinner.js';
import { useDeleteRating, useRatingByTarget, useUpsertRating } from '../hooks/use-rating.js';

export interface RatingWidgetProps {
  readonly targetType: 'show' | 'movie';
  readonly tmdbId: number;
}

/**
 * Five visual stars over the backend's 1-10 integer scale: each star is worth
 * two points, so a click on a star's left half sets an odd score (½ star) and
 * on its right half an even score (full star). This keeps the /10 data model
 * (and imported TV Time scores like 7/10 = 3½ stars) intact while showing a
 * familiar 5-star control. Ten `role="radio"` controls are still rendered (two
 * half-width buttons per star, ordered 1→10) so the accessible model is
 * unchanged: the first `score` radios are checked, clicking the n-th sets n.
 */
const STARS = [1, 2, 3, 4, 5] as const;

/** How much of star `index` (1-5) is filled for `score`: 0, 0.5 or 1. */
function starFillFraction(score: number, index: number): number {
  const points = score - (index - 1) * 2;
  if (points >= 2) return 1;
  if (points === 1) return 0.5;
  return 0;
}

interface StarProps {
  readonly index: number;
  readonly score: number;
  readonly disabled: boolean;
  readonly onSelect: (score: number) => void;
}

function Star({ index, score, disabled, onSelect }: StarProps): JSX.Element {
  const { t } = useTranslation();
  const halfScore = index * 2 - 1;
  const fullScore = index * 2;
  const fraction = starFillFraction(score, index);

  const halfButton = (value: number, side: 'left' | 'right'): JSX.Element => (
    <button
      type="button"
      role="radio"
      aria-checked={value <= score}
      aria-label={t('ratings.rateLabel', { n: value })}
      disabled={disabled}
      onClick={() => onSelect(value)}
      className={`absolute inset-y-0 z-10 w-1/2 ${side === 'left' ? 'left-0' : 'right-0'} cursor-pointer disabled:cursor-not-allowed`}
    />
  );

  return (
    <span className="relative inline-flex h-7 w-7 items-center justify-center text-2xl leading-none">
      {/* Empty (unfilled) star underneath. */}
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-slate-600">
        ★
      </span>
      {/* Amber fill, clipped from the left to 0 / 50 / 100% of the width. */}
      <span
        aria-hidden="true"
        className="absolute left-0 top-0 flex h-full items-center overflow-hidden text-amber-400"
        style={{ width: `${String(fraction * 100)}%` }}
      >
        <span className="flex h-7 w-7 items-center justify-center">★</span>
      </span>
      {halfButton(halfScore, 'left')}
      {halfButton(fullScore, 'right')}
    </span>
  );
}

export function RatingWidget({ targetType, tmdbId }: RatingWidgetProps): JSX.Element {
  const { t } = useTranslation();
  const target = { targetType, tmdbId };
  const rating = useRatingByTarget(target);
  const upsertRating = useUpsertRating();
  const deleteRating = useDeleteRating(target);

  const data = rating.data;
  if (data === undefined) {
    return <Spinner />;
  }

  const isBusy = upsertRating.isPending || deleteRating.isPending;
  const score = data === null ? 0 : data.score;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div role="radiogroup" aria-busy={isBusy} aria-label={t('ratings.title')} className="flex items-center gap-0.5">
        {STARS.map((index) => (
          <Star
            key={index}
            index={index}
            score={score}
            disabled={isBusy}
            onSelect={(selected) => upsertRating.mutate({ targetType, tmdbId, score: selected })}
          />
        ))}
      </div>
      {data !== null && <span className="text-sm font-medium text-slate-300">{score}/10</span>}
      {data !== null && (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => deleteRating.mutate(data.id)}
          className="text-xs text-slate-400 underline transition-colors hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {t('ratings.remove')}
        </button>
      )}
    </div>
  );
}
