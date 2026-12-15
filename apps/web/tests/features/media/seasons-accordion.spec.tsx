/**
 * RED phase — tranche 3b-i (Module « fiche série épisodes enrichie »),
 * front, `SeasonsAccordion`.
 *
 * Production code under test does NOT exist yet:
 *   - src/features/media/components/SeasonsAccordion.tsx
 *   - the `media.episodes.specials` / `media.episodes.markSeason` /
 *     `media.episodes.untitled` / `media.episodes.toggleWatched` i18n keys
 *     (fr + en) — see the report handed back to the orchestrator for the
 *     exact key list.
 *
 * Every test below imports `SeasonsAccordion` from a module that does not
 * exist on disk yet, so the whole suite fails at collection time
 * (`Cannot find module '.../SeasonsAccordion.js'`) — that IS the Red phase.
 * The Green-phase developer must create the component (and the i18n keys)
 * to make these pass, without touching this file.
 *
 * Rendered in isolation (no router/query wrapper) — `SeasonsAccordion` is a
 * pure presentational component: seasons come in via props, and it only
 * ever calls the two callback props, it never fetches or mutates state on
 * its own (that's the container's job, out of scope for this component).
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ShowEpisodesViewResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';
import { SeasonsAccordion } from '../../../src/features/media/components/SeasonsAccordion.js';

type Seasons = ShowEpisodesViewResponse['seasons'];

// --- Fixtures --------------------------------------------------------------
// Conforming to the `.strict()` shared schema
// (`showEpisodesViewSeasonSchema` / `showEpisodesViewEpisodeSchema` in
// packages/shared/src/contracts/tracking.contract.ts): every field present,
// no extras.

const season1Partial: Seasons[number] = {
  seasonNumber: 1,
  watchedCount: 1,
  totalCount: 2,
  isComplete: false,
  episodes: [
    {
      episodeId: '11111111-1111-4111-8111-111111111111',
      episodeNumber: 1,
      title: 'Pilot',
      airDate: '2020-01-01',
      watched: true,
    },
    {
      episodeId: '22222222-2222-4222-8222-222222222222',
      episodeNumber: 2,
      title: null,
      airDate: '2020-01-08',
      watched: false,
    },
  ],
};

const season2Complete: Seasons[number] = {
  seasonNumber: 2,
  watchedCount: 1,
  totalCount: 1,
  isComplete: true,
  episodes: [
    {
      episodeId: '33333333-3333-4333-8333-333333333333',
      episodeNumber: 1,
      title: 'Homecoming',
      airDate: '2021-03-05',
      watched: true,
    },
  ],
};

const season0Specials: Seasons[number] = {
  seasonNumber: 0,
  watchedCount: 0,
  totalCount: 1,
  isComplete: false,
  episodes: [
    {
      episodeId: '44444444-4444-4444-8444-444444444444',
      episodeNumber: 3,
      title: 'Behind the scenes',
      airDate: null,
      watched: false,
    },
  ],
};

const seasonEmpty: Seasons[number] = {
  seasonNumber: 3,
  watchedCount: 0,
  totalCount: 0,
  isComplete: false,
  episodes: [],
};

function renderAccordion(seasons: Seasons) {
  const onToggleEpisodeWatched = vi.fn();
  const onToggleSeasonWatched = vi.fn();
  render(
    <SeasonsAccordion
      seasons={seasons}
      onToggleEpisodeWatched={onToggleEpisodeWatched}
      onToggleSeasonWatched={onToggleSeasonWatched}
    />,
  );
  return { onToggleEpisodeWatched, onToggleSeasonWatched };
}

describe('SeasonsAccordion', () => {
  it('offers reversible exclusion without marking any episodes', async () => {
    const user = userEvent.setup();
    const props = {
      seasons: [season0Specials],
      onToggleEpisodeWatched: vi.fn(),
      onToggleSeasonWatched: vi.fn(),
      onSetIgnored: vi.fn(),
    };
    const { rerender } = render(<SeasonsAccordion {...props} />);
    await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.episodes.specials')) }));
    await user.click(screen.getByRole('button', { name: i18n.t('media.episodes.ignore') }));
    expect(props.onSetIgnored).toHaveBeenCalledWith(0, true);
    rerender(<SeasonsAccordion {...props} ignoredSeasons={[0]} />);
    await user.click(screen.getByRole('button', { name: i18n.t('media.episodes.restore') }));
    expect(props.onSetIgnored).toHaveBeenCalledWith(0, false);
    expect(props.onToggleSeasonWatched).not.toHaveBeenCalled();
    expect(props.onToggleEpisodeWatched).not.toHaveBeenCalled();
  });

  describe('season headers', () => {
    it('should render one collapsed header button per season, labelled "Saison {n}", when given regular seasons', () => {
      renderAccordion([season1Partial, season2Complete]);

      const season1Header = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) });
      const season2Header = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 2 })) });

      expect(season1Header).toHaveAttribute('aria-expanded', 'false');
      expect(season2Header).toHaveAttribute('aria-expanded', 'false');
    });

    it('should label season 0 with the specials i18n key instead of "Saison 0"', () => {
      renderAccordion([season0Specials]);

      expect(
        screen.getByRole('button', { name: new RegExp(i18n.t('media.episodes.specials')) }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Saison 0/)).not.toBeInTheDocument();
    });

    it('should display the "{watchedCount}/{totalCount}" counter in the season header', () => {
      renderAccordion([season1Partial]);

      const header = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) });

      expect(within(header).getByText('1/2')).toBeInTheDocument();
    });

    it('should render a progressbar per season with aria-valuenow/min/max matching watchedCount/0/totalCount', () => {
      renderAccordion([season1Partial]);

      const progressbar = screen.getByRole('progressbar');

      expect(progressbar).toHaveAttribute('aria-valuenow', '1');
      expect(progressbar).toHaveAttribute('aria-valuemin', '0');
      expect(progressbar).toHaveAttribute('aria-valuemax', '2');
    });

    it('should render a progressbar whose aria-valuenow equals aria-valuemax when the season isComplete', () => {
      renderAccordion([season2Complete]);

      const progressbar = screen.getByRole('progressbar');

      expect(progressbar).toHaveAttribute('aria-valuenow', '1');
      expect(progressbar).toHaveAttribute('aria-valuemax', '1');
    });

    it('should render an empty season (0 episodes) without throwing, with a 0/0 progressbar', () => {
      renderAccordion([seasonEmpty]);

      const header = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 3 })) });
      const progressbar = screen.getByRole('progressbar');

      expect(header).toBeInTheDocument();
      expect(progressbar).toHaveAttribute('aria-valuenow', '0');
      expect(progressbar).toHaveAttribute('aria-valuemax', '0');
    });

    it('should render seasons in the exact order received in props, without re-sorting', () => {
      // Specials (season 0) passed FIRST here on purpose: the component must
      // not re-sort — the backend is the one responsible for putting
      // specials last (see tracking.contract.ts's showEpisodesViewResponseSchema
      // doc comment). Rendering order is asserted via DOM position of the
      // accessible season headers, each located through the same i18n keys
      // used elsewhere in this suite (no hardcoded French/English copy here).
      renderAccordion([season0Specials, season1Partial, season2Complete]);

      const specialsHeader = screen.getByRole('button', { name: new RegExp(i18n.t('media.episodes.specials')) });
      const season1Header = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) });
      const season2Header = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 2 })) });

      // DOCUMENT_POSITION_FOLLOWING (4) on `a.compareDocumentPosition(b)` means
      // b comes after a in the DOM — i.e. a precedes b.
      expect(specialsHeader.compareDocumentPosition(season1Header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(season1Header.compareDocumentPosition(season2Header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  describe('toggling a season open/closed', () => {
    it('should not render any episode row before a season header is clicked', () => {
      renderAccordion([season1Partial]);

      expect(screen.queryByText('Pilot')).not.toBeInTheDocument();
    });

    it('should set aria-expanded=true and reveal the episode rows when the season header is clicked', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial]);

      const header = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) });
      await user.click(header);

      expect(header).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('Pilot')).toBeInTheDocument();
    });

    it('should collapse the season back (aria-expanded=false, episodes hidden) on a second click', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial]);

      const header = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) });
      await user.click(header);
      await user.click(header);

      expect(header).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('Pilot')).not.toBeInTheDocument();
    });

    it('should let two seasons be open independently at the same time', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial, season2Complete]);

      const header1 = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) });
      const header2 = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 2 })) });
      await user.click(header1);
      await user.click(header2);

      expect(header1).toHaveAttribute('aria-expanded', 'true');
      expect(header2).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('Pilot')).toBeInTheDocument();
      expect(screen.getByText('Homecoming')).toBeInTheDocument();
    });

    it('should keep season 1 open when season 2 is toggled closed again', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial, season2Complete]);

      const header1 = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) });
      const header2 = screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 2 })) });
      await user.click(header1);
      await user.click(header2);
      await user.click(header2);

      expect(header1).toHaveAttribute('aria-expanded', 'true');
      expect(header2).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByText('Pilot')).toBeInTheDocument();
      expect(screen.queryByText('Homecoming')).not.toBeInTheDocument();
    });
  });

  describe('episode rows (season expanded)', () => {
    it('should render the zero-padded "S{season}E{episode}" code for each episode', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }));

      expect(screen.getByText('S01E01')).toBeInTheDocument();
      expect(screen.getByText('S01E02')).toBeInTheDocument();
    });

    it('should zero-pad the season number to 2 digits for season 0 episodes (S00Exx)', async () => {
      const user = userEvent.setup();
      renderAccordion([season0Specials]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.episodes.specials')) }));

      expect(screen.getByText('S00E03')).toBeInTheDocument();
    });

    it('should render the episode title when present', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }));

      expect(screen.getByText('Pilot')).toBeInTheDocument();
    });

    it('should fall back to the untitled i18n key (interpolated with the episode number) when title is null', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }));

      expect(
        screen.getByText(i18n.t('media.episodes.untitled', { number: 2 })),
      ).toBeInTheDocument();
    });

    it('should render episodes in the exact order received in props, without re-sorting', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }));

      const [code1, code2] = [screen.getByText('S01E01'), screen.getByText('S01E02')];
      // Episode 1 (watched) must precede episode 2 (unwatched) in the DOM —
      // `compareDocumentPosition` reports DOCUMENT_POSITION_FOLLOWING (4) for
      // code2 relative to code1 when code1 comes first.
      expect(code1.compareDocumentPosition(code2) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  describe('per-episode watched toggle', () => {
    it('should expose a watched-toggle control per episode with aria-checked/aria-pressed reflecting `watched`', async () => {
      const user = userEvent.setup();
      renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }));

      const watchedToggle = screen.getByRole('checkbox', { name: i18n.t('media.episodes.toggleWatched'), checked: true });
      const unwatchedToggle = screen.getByRole('checkbox', { name: i18n.t('media.episodes.toggleWatched'), checked: false });

      expect(watchedToggle).toBeInTheDocument();
      expect(unwatchedToggle).toBeInTheDocument();
    });

    it('should call onToggleEpisodeWatched(episodeId, false) when clicking the toggle of a watched episode', async () => {
      const user = userEvent.setup();
      const { onToggleEpisodeWatched } = renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }));
      const watchedToggle = screen.getByRole('checkbox', { name: i18n.t('media.episodes.toggleWatched'), checked: true });
      await user.click(watchedToggle);

      expect(onToggleEpisodeWatched).toHaveBeenCalledTimes(1);
      expect(onToggleEpisodeWatched).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', false);
    });

    it('should call onToggleEpisodeWatched(episodeId, true) when clicking the toggle of an unwatched episode', async () => {
      const user = userEvent.setup();
      const { onToggleEpisodeWatched } = renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }));
      const unwatchedToggle = screen.getByRole('checkbox', { name: i18n.t('media.episodes.toggleWatched'), checked: false });
      await user.click(unwatchedToggle);

      expect(onToggleEpisodeWatched).toHaveBeenCalledTimes(1);
      expect(onToggleEpisodeWatched).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222', true);
    });

    it('should not call onToggleSeasonWatched when toggling a single episode', async () => {
      const user = userEvent.setup();
      const { onToggleSeasonWatched } = renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }));
      const unwatchedToggle = screen.getByRole('checkbox', { name: i18n.t('media.episodes.toggleWatched'), checked: false });
      await user.click(unwatchedToggle);

      expect(onToggleSeasonWatched).not.toHaveBeenCalled();
    });
  });

  describe('"mark season watched" toggle button', () => {
    it('should render a "mark season watched" button per season labelled with the markSeason i18n key', () => {
      renderAccordion([season1Partial]);

      expect(
        screen.getByRole('button', { name: i18n.t('media.episodes.markSeason') }),
      ).toBeInTheDocument();
    });

    it('should call onToggleSeasonWatched(seasonNumber, true) for an incomplete season, and never onToggleEpisodeWatched', async () => {
      const user = userEvent.setup();
      const { onToggleSeasonWatched, onToggleEpisodeWatched } = renderAccordion([season1Partial]);

      await user.click(screen.getByRole('button', { name: i18n.t('media.episodes.markSeason') }));

      expect(onToggleSeasonWatched).toHaveBeenCalledTimes(1);
      expect(onToggleSeasonWatched).toHaveBeenCalledWith(1, true);
      expect(onToggleEpisodeWatched).not.toHaveBeenCalled();
    });

    it('should call onToggleSeasonWatched(seasonNumber, false) for a season that is already complete (unmark)', async () => {
      const user = userEvent.setup();
      const { onToggleSeasonWatched } = renderAccordion([season2Complete]);

      await user.click(screen.getByRole('button', { name: i18n.t('media.episodes.markSeason') }));

      expect(onToggleSeasonWatched).toHaveBeenCalledWith(2, false);
    });

    it('should reflect the season completeness via aria-pressed on the toggle button', () => {
      renderAccordion([season2Complete]);

      expect(screen.getByRole('button', { name: i18n.t('media.episodes.markSeason') })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    it('should call onToggleSeasonWatched(0, true) for the incomplete specials season', async () => {
      const user = userEvent.setup();
      const { onToggleSeasonWatched } = renderAccordion([season0Specials]);

      const markSeasonButton = screen.getAllByRole('button', { name: i18n.t('media.episodes.markSeason') })[0]!;
      await user.click(markSeasonButton);

      expect(onToggleSeasonWatched).toHaveBeenCalledWith(0, true);
    });

    it('should still render a "mark season watched" button for an empty season without throwing', () => {
      renderAccordion([seasonEmpty]);

      expect(
        screen.getByRole('button', { name: i18n.t('media.episodes.markSeason') }),
      ).toBeInTheDocument();
    });
  });

  describe('multiple seasons rendered together', () => {
    it('should render one "mark season watched" button and one progressbar per season, matching the number of seasons passed', () => {
      renderAccordion([season0Specials, season1Partial, season2Complete, seasonEmpty]);

      expect(screen.getAllByRole('button', { name: i18n.t('media.episodes.markSeason') })).toHaveLength(4);
      expect(screen.getAllByRole('progressbar')).toHaveLength(4);
    });
  });
});
