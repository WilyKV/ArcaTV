import type { SharedMarathon } from '@arcatv/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { SharedMarathonChecklist } from '../../../src/features/lists/components/SharedMarathonChecklist.js';
import i18n from '../../../src/i18n/index.js';

const marathon: SharedMarathon = {
  name: 'Soirée cinéma',
  description: null,
  duration: { knownMinutes: 150, partial: false },
  items: [
    { mediaType: 'movie', tmdbId: 7, title: 'Un film' },
    { mediaType: 'show', tmdbId: 8, seasonNumber: 1, title: 'Une série' },
    { mediaType: 'show', tmdbId: 8, seasonNumber: 2, title: 'Une série' },
  ],
  ownerProgress: [
    { totalUnits: 1, watchedUnits: 1 },
    { totalUnits: 2, watchedUnits: 1 },
    { totalUnits: 2, watchedUnits: 0 },
  ],
};

function open(storageKey: string, snapshot = marathon) {
  return render(<SharedMarathonChecklist storageKey={storageKey} marathon={snapshot} canTrack />);
}

describe('shared marathon checklist', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('fr');
  });

  it('tracks a distinct set of titles without using or changing the creator’s viewing state', async () => {
    const user = userEvent.setup();
    const first = open('first-link:guest');
    const ownerBar = screen.getByRole('progressbar', { name: 'Progression du créateur' });
    const personal = () => screen.getByRole('progressbar', { name: 'Ma progression' });
    const season = () => screen.getByRole('checkbox', { name: /Une série.*Saison 2/ });
    expect(ownerBar).toHaveAttribute('aria-valuenow', '2');
    expect(personal()).toHaveAttribute('aria-valuenow', '0');
    await user.click(season());
    expect(ownerBar).toHaveAttribute('aria-valuenow', '2');
    expect(personal()).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByRole('checkbox', { name: /Une série.*Saison 1/ })).not.toBeChecked();
    first.unmount();

    const second = open('first-link:guest', { ...marathon, items: [...marathon.items].reverse(), ownerProgress: undefined });
    expect(screen.queryByRole('progressbar', { name: 'Progression du créateur' })).toBeNull();
    expect(season()).toBeChecked();
    expect(personal()).toHaveAttribute('aria-valuenow', '1');
    second.unmount();
    open('first-link:another-account');
    expect(season()).not.toBeChecked();
    expect(personal()).toHaveAttribute('aria-valuenow', '0');
  });
});
