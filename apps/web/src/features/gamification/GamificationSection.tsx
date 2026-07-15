import type { JSX } from 'react';

import type { AvatarConfig } from './avatar-config.js';
import { AvatarBuilder } from './AvatarBuilder.js';
import { BadgesGrid } from './BadgesGrid.js';
import { DailyChallenges } from './DailyChallenges.js';
import { PointsExplainer } from './PointsExplainer.js';
import { useGamification } from './hooks/use-gamification.js';

/**
 * The profile's gamification block: daily challenges, points explainer, badges
 * grid and the avatar builder. Renders nothing until the gamification
 * read-model (derived from stats) is ready. The avatar config/setter is lifted
 * to the page so the header avatar and the builder stay in sync.
 */
export function GamificationSection({
  avatarConfig,
  onAvatarChange,
}: {
  readonly avatarConfig: AvatarConfig;
  readonly onAvatarChange: (next: AvatarConfig) => void;
}): JSX.Element | null {
  const data = useGamification();
  if (data === null) return null;

  return (
    <div className="flex flex-col gap-4">
      <DailyChallenges challenges={data.challenges} />
      <PointsExplainer breakdown={data.breakdown} />
      <BadgesGrid badges={data.badges} earnedCount={data.earnedBadges} />
      <AvatarBuilder config={avatarConfig} level={data.level.level} onChange={onAvatarChange} />
    </div>
  );
}
