import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { AvatarConfig } from './avatar-config.js';
import { AvatarBuilder } from './AvatarBuilder.js';
import { BadgesGrid } from './BadgesGrid.js';
import { DailyChallenges } from './DailyChallenges.js';
import { PointsExplainer } from './PointsExplainer.js';
import { useGamification } from './hooks/use-gamification.js';

/**
 * The profile's gamification block, COLLAPSED by default behind a summary
 * toggle (level + badge count) — clicking reveals daily challenges, the points
 * explainer, the badges grid and the avatar builder. Renders nothing until the
 * gamification read-model (derived from stats) is ready. The avatar
 * config/setter is lifted to the page so the header avatar and the builder stay
 * in sync.
 */
export function GamificationSection({
  avatarConfig,
  onAvatarChange,
}: {
  readonly avatarConfig: AvatarConfig;
  readonly onAvatarChange: (next: AvatarConfig) => void;
}): JSX.Element | null {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const data = useGamification();
  if (data === null) return null;

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="flex items-center justify-between gap-3 text-left"
      >
        <span className="flex flex-col">
          <span className="text-lg font-semibold text-slate-100">{t('gamification.sectionTitle')}</span>
          <span className="text-sm text-slate-400">
            {t('gamification.sectionSummary', {
              level: data.level.level,
              earned: data.earnedBadges,
              total: data.badges.length,
            })}
          </span>
        </span>
        <span className="text-sm text-sky-400">
          {expanded ? t('gamification.hide') : t('gamification.show')} {expanded ? '▲' : '▼'}
        </span>
      </button>

      {expanded && (
        <div className="flex flex-col gap-4">
          <DailyChallenges challenges={data.challenges} />
          <PointsExplainer breakdown={data.breakdown} />
          <BadgesGrid badges={data.badges} earnedCount={data.earnedBadges} />
          <AvatarBuilder config={avatarConfig} level={data.level.level} onChange={onAvatarChange} />
        </div>
      )}
    </section>
  );
}
