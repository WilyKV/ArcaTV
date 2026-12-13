import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { BadgeStatus, ChallengeStatus, XpBreakdownEntry } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';
import { BadgesGrid } from '../../../src/features/gamification/BadgesGrid.js';
import { DailyChallenges } from '../../../src/features/gamification/DailyChallenges.js';
import { PointsExplainer } from '../../../src/features/gamification/PointsExplainer.js';
import { AvatarBuilder } from '../../../src/features/gamification/AvatarBuilder.js';
import { AVATAR_CATEGORIES, DEFAULT_AVATAR } from '../../../src/features/gamification/avatar-config.js';

function withClient(node: ReactNode): JSX.Element {
  return <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>;
}

describe('BadgesGrid', () => {
  const badges: BadgeStatus[] = [
    { id: 'first-episode', metric: 'episodes', threshold: 1, current: 3, earned: true, progressPercent: 100 },
    { id: 'episodes-50', metric: 'episodes', threshold: 50, current: 25, earned: false, progressPercent: 50 },
  ];

  it('renders a localized name per badge and the earned summary', () => {
    render(<BadgesGrid badges={badges} earnedCount={1} />);
    expect(screen.getByText(i18n.t('gamification.badges.first-episode.name'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('gamification.badges.episodes-50.name'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('gamification.badgesCount', { earned: 1, total: 2 }))).toBeInTheDocument();
  });
});

describe('DailyChallenges', () => {
  const challenges: ChallengeStatus[] = [
    { id: 'watch-1-episode', metric: 'episodesToday', target: 1, current: 1, done: true, progressPercent: 100 },
    { id: 'watch-3-episodes', metric: 'episodesToday', target: 3, current: 1, done: false, progressPercent: 33 },
  ];

  it('renders each challenge title and the done summary', () => {
    render(<DailyChallenges challenges={challenges} />);
    // The not-done challenge renders its title with no ✅ prefix (exact match).
    expect(screen.getByText(i18n.t('gamification.challenges.watch-3-episodes', { count: 3 }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('gamification.challengesDone', { done: 1, total: 2 }))).toBeInTheDocument();
  });
});

describe('PointsExplainer', () => {
  const breakdown: XpBreakdownEntry[] = [
    { source: 'runtime', xp: 300 },
    { source: 'episodes', xp: 50 },
    { source: 'movies', xp: 20 },
    { source: 'ratings', xp: 45 },
    { source: 'comments', xp: 25 },
  ];

  it('renders the points title and a per-source earned amount', () => {
    render(<PointsExplainer breakdown={breakdown} />);
    expect(screen.getByText(i18n.t('gamification.pointsTitle'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('gamification.pointsEarned', { xp: 300 }))).toBeInTheDocument();
  });
});

describe('AvatarBuilder', () => {
  const topCategory = AVATAR_CATEGORIES[0]!;
  const skinCategory = AVATAR_CATEGORIES.find((c) => c.key === 'skinColor')!;

  it('renders the first category choices as selectable buttons', () => {
    render(withClient(<AvatarBuilder config={DEFAULT_AVATAR} level={3} onChange={vi.fn()} />));
    const firstValue = topCategory.values[0]!;
    expect(screen.getByRole('button', { name: firstValue })).toBeInTheDocument();
  });

  it('calls onChange merging the picked value into the config', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(withClient(<AvatarBuilder config={DEFAULT_AVATAR} level={3} onChange={onChange} />));

    const pick = topCategory.values.find((v) => v !== DEFAULT_AVATAR.topType)!;
    await user.click(screen.getByRole('button', { name: pick }));
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_AVATAR, topType: pick });
  });

  it('switches category via the tab row and picks a colour swatch', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(withClient(<AvatarBuilder config={DEFAULT_AVATAR} level={3} onChange={onChange} />));

    await user.click(
      screen.getByRole('button', {
        name: new RegExp(i18n.t(`gamification.avatarCategory.${skinCategory.labelKey}`)),
      }),
    );
    const pick = skinCategory.values.find((v) => v !== DEFAULT_AVATAR.skinColor)!;
    await user.click(screen.getByRole('button', { name: pick }));
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_AVATAR, skinColor: pick });
  });
});
