import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { levelForXp } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';
import { LevelRing } from '../../../src/features/profile/LevelRing.js';

describe('LevelRing', () => {
  it('shows the level number and progress caption', () => {
    // 2000 XP → level 2, 50% toward level 3.
    render(<LevelRing progress={levelForXp(2000)} />);

    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText(i18n.t('profile.level.title', { level: 2 }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('profile.level.progress', { percent: 50, next: 3 }))).toBeInTheDocument();
  });
});
