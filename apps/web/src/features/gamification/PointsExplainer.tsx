import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { XP_WEIGHTS, type XpBreakdownEntry, type XpSource } from '@arcatv/shared';

const SOURCE_ICON: Record<XpSource, string> = {
  runtime: '⏱️',
  episodes: '📺',
  movies: '🎬',
  ratings: '⭐',
  comments: '💬',
  referrals: '🤝',
};

/** The per-source XP weight shown in the "how points work" line. */
const SOURCE_WEIGHT: Record<XpSource, number> = {
  runtime: XP_WEIGHTS.runtimeMinute,
  episodes: XP_WEIGHTS.episode,
  movies: XP_WEIGHTS.movie,
  ratings: XP_WEIGHTS.rating,
  comments: XP_WEIGHTS.comment,
  referrals: XP_WEIGHTS.referral,
};

const SOURCES: readonly XpSource[] = ['runtime', 'episodes', 'movies', 'ratings', 'comments', 'referrals'];

/**
 * Explains how XP is earned (the barème) AND shows the caller's own XP earned
 * per source, so the level number never feels arbitrary. `breakdown` comes from
 * `xpBreakdown()` — the same maths that produced the total.
 */
export function PointsExplainer({ breakdown }: { readonly breakdown: readonly XpBreakdownEntry[] }): JSX.Element {
  const { t } = useTranslation();
  const earnedBySource = new Map(breakdown.map((entry) => [entry.source, entry.xp]));

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <h2 className="text-lg font-semibold text-slate-100">{t('gamification.pointsTitle')}</h2>
      <p className="text-sm text-slate-400">{t('gamification.pointsIntro')}</p>
      <ul className="flex flex-col gap-2">
        {SOURCES.map((source) => (
          <li key={source} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 text-slate-200">
              <span aria-hidden="true">{SOURCE_ICON[source]}</span>
              {t(`gamification.points.${source}`, { xp: SOURCE_WEIGHT[source] })}
            </span>
            <span className="shrink-0 font-medium text-amber-400">
              {t('gamification.pointsEarned', { xp: earnedBySource.get(source) ?? 0 })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
