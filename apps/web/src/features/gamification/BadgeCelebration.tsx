import { useEffect, useMemo, useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { BadgeStatus } from '@arcatv/shared';

import { useAuth } from '../../context/AuthContext.js';
import {
  hasBadgeSeed,
  readSeenBadges,
  writeSeenBadges,
} from '../../lib/storage/local/badge-celebration-store.js';
import { BADGE_METRIC_ICON } from './badge-icons.js';
import { useGamification } from './hooks/use-gamification.js';

const ANONYMOUS = 'anonymous';

/**
 * Watches the user's earned badges and pops a congratulation modal whenever a
 * NEW one is earned (e.g. right after writing a first comment). On the very
 * first run for a user it silently seeds the "already seen" set so existing
 * badges are never celebrated retroactively. Rendered once, high in the tree
 * (profile page), independent of the collapsed gamification section.
 */
export function BadgeCelebration(): JSX.Element | null {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userId = user?.id ?? ANONYMOUS;
  const data = useGamification();

  const [celebrating, setCelebrating] = useState<BadgeStatus[]>([]);

  const earned = useMemo(() => (data?.badges ?? []).filter((b) => b.earned), [data]);
  const earnedKey = earned.map((b) => b.id).sort().join('|');

  useEffect(() => {
    if (data === null) return;
    const earnedIds = earnedKey === '' ? [] : earnedKey.split('|');

    if (!hasBadgeSeed(userId)) {
      writeSeenBadges(userId, earnedIds); // first run: seed, don't celebrate retroactively
      return;
    }

    const seen = new Set(readSeenBadges(userId));
    const fresh = earned.filter((b) => !seen.has(b.id));
    if (fresh.length > 0) {
      setCelebrating(fresh);
      writeSeenBadges(userId, earnedIds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- earnedKey is the stable signature of `earned`
  }, [earnedKey, userId, data === null]);

  useEffect(() => {
    if (celebrating.length === 0) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setCelebrating([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [celebrating.length]);

  if (celebrating.length === 0) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('gamification.celebrationTitle')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-amber-500/40 bg-slate-900 p-6 text-center shadow-2xl">
        <span className="text-4xl" aria-hidden="true">🎉</span>
        <h2 className="text-xl font-semibold text-slate-100">{t('gamification.celebrationTitle')}</h2>
        <p className="text-sm text-slate-400">{t('gamification.celebrationBody')}</p>
        <ul className="flex w-full flex-col gap-2">
          {celebrating.map((badge) => (
            <li
              key={badge.id}
              className="flex items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-left"
            >
              <span className="text-2xl" aria-hidden="true">{BADGE_METRIC_ICON[badge.metric]}</span>
              <span className="flex flex-col">
                <span className="text-sm font-semibold text-slate-100">{t(`gamification.badges.${badge.id}.name`)}</span>
                <span className="text-xs text-slate-400">
                  {t(`gamification.badges.${badge.id}.desc`, { count: badge.threshold })}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setCelebrating([])}
          className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
        >
          {t('gamification.celebrationClose')}
        </button>
      </div>
    </div>
  );
}
