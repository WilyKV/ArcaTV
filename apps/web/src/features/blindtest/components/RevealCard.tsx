import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { BlindTestRound } from '@arcatv/shared';

export interface RevealCardProps {
  readonly round: BlindTestRound;
  readonly points: number;
}

/** Post-answer reveal: the real title, year, a link to its fiche, and points earned. */
export function RevealCard({ round, points }: RevealCardProps): JSX.Element {
  const { t } = useTranslation();
  const href = round.mediaType === 'show' ? `/shows/${String(round.tmdbId)}` : `/movies/${String(round.tmdbId)}`;

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-4">
      <div className="min-w-0">
        <a href={href} className="block truncate text-base font-semibold text-slate-100 hover:text-sky-400">
          {round.title}
        </a>
        <span className="text-xs text-slate-400">
          {t(`media.type.${round.mediaType}`)}
          {round.year !== null ? ` · ${String(round.year)}` : ''}
        </span>
      </div>
      {points > 0 && (
        <span className="shrink-0 rounded-full bg-emerald-500/15 px-3 py-1 text-sm font-semibold text-emerald-300">
          +{points}
        </span>
      )}
    </div>
  );
}
