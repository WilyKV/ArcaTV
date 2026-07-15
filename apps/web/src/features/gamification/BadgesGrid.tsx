import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { BadgeMetric, BadgeStatus } from '@arcatv/shared';

const METRIC_ICON: Record<BadgeMetric, string> = {
  episodes: '📺',
  movies: '🎬',
  shows: '🗂️',
  hours: '⏱️',
  ratings: '⭐',
  comments: '💬',
  level: '🏆',
};

function BadgeCard({ badge }: { readonly badge: BadgeStatus }): JSX.Element {
  const { t } = useTranslation();
  const name = t(`gamification.badges.${badge.id}.name`);
  const desc = t(`gamification.badges.${badge.id}.desc`, { count: badge.threshold });
  return (
    <li
      className={`flex flex-col items-center gap-1 rounded-lg border p-3 text-center transition-colors ${
        badge.earned ? 'border-amber-500/60 bg-amber-500/10' : 'border-slate-800 bg-slate-900/40 opacity-70'
      }`}
    >
      <span className={`text-2xl ${badge.earned ? '' : 'grayscale'}`} aria-hidden="true">
        {METRIC_ICON[badge.metric]}
      </span>
      <span className="text-xs font-semibold text-slate-100">{name}</span>
      <span className="text-[11px] leading-tight text-slate-400">{desc}</span>
      {!badge.earned && (
        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800" aria-hidden="true">
          <div className="h-full rounded-full bg-amber-500" style={{ width: `${String(badge.progressPercent)}%` }} />
        </div>
      )}
      {badge.earned && <span className="text-[11px] font-medium text-amber-400">{t('gamification.earned')}</span>}
    </li>
  );
}

export function BadgesGrid({
  badges,
  earnedCount,
}: {
  readonly badges: readonly BadgeStatus[];
  readonly earnedCount: number;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-100">{t('gamification.badgesTitle')}</h2>
        <span className="text-sm text-slate-400">{t('gamification.badgesCount', { earned: earnedCount, total: badges.length })}</span>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
        {badges.map((badge) => (
          <BadgeCard key={badge.id} badge={badge} />
        ))}
      </ul>
    </section>
  );
}
