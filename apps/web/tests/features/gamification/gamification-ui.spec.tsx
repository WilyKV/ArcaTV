import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { BadgeStatus, ChallengeStatus, XpBreakdownEntry } from '@arcatv/shared';

const getAvatarsMock = vi.hoisted(() => vi.fn(() => Promise.resolve([])));
vi.mock('../../../src/lib/api/endpoints/avatars.api.js', () => ({ getAvatars: getAvatarsMock }));

import i18n from '../../../src/i18n/index.js';
import { BadgesGrid } from '../../../src/features/gamification/BadgesGrid.js';
import { DailyChallenges } from '../../../src/features/gamification/DailyChallenges.js';
import { PointsExplainer } from '../../../src/features/gamification/PointsExplainer.js';
import { AvatarBuilder } from '../../../src/features/gamification/AvatarBuilder.js';
import { DEFAULT_AVATARS, defaultAvatarSrc } from '../../../src/features/gamification/avatar-config.js';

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
  const first = DEFAULT_AVATARS[0]!;
  const second = DEFAULT_AVATARS[1]!;
  const baseConfig = { src: defaultAvatarSrc(first) };

  it('renders the default avatar choices', () => {
    render(withClient(<AvatarBuilder config={baseConfig} level={3} onChange={vi.fn()} />));
    expect(screen.getByRole('button', { name: first.id })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: second.id })).toBeInTheDocument();
  });

  it('calls onChange with the picked avatar src', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(withClient(<AvatarBuilder config={baseConfig} level={3} onChange={onChange} />));

    await user.click(screen.getByRole('button', { name: second.id }));
    expect(onChange).toHaveBeenCalledWith({ src: defaultAvatarSrc(second) });
  });
});
