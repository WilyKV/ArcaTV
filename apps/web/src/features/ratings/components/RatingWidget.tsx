import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Spinner } from '../../../components/ui/Spinner.js';
import { useDeleteRating, useRatingByTarget, useUpsertRating } from '../hooks/use-rating.js';

export interface RatingWidgetProps {
  readonly targetType: 'show' | 'movie';
  readonly tmdbId: number;
}

const SCORES = Array.from({ length: 10 }, (_, index) => index + 1);

interface StarButtonProps {
  readonly score: number;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onSelect: (score: number) => void;
}

function StarButton({ score, checked, disabled, onSelect }: StarButtonProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={t('ratings.rateLabel', { n: score })}
      disabled={disabled}
      onClick={() => onSelect(score)}
      className="text-lg text-amber-400 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
    >
      {checked ? '★' : '☆'}
    </button>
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
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="radiogroup"
        aria-busy={isBusy}
        aria-label={t('ratings.title')}
        className="flex flex-wrap gap-1"
      >
        {SCORES.map((n) => (
          <StarButton
            key={n}
            score={n}
            checked={n <= score}
            disabled={isBusy}
            onSelect={(selected) => upsertRating.mutate({ targetType, tmdbId, score: selected })}
          />
        ))}
      </div>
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
