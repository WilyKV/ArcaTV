/**
 * RED phase — T5b (Module C, front, fiches média — intégration progression +
 * marquage épisode/saison).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/components/NextEpisodePanel.tsx
 *   - the following i18n keys (developer-added, copy not fixed by these
 *     tests — only the keys and their interpolation variables are part of
 *     the contract under test):
 *       tracking.episodeCode  — interpolated with { s, e } → "S{{s}}E{{e}}"
 *                               (explicitly specified by the task brief)
 *       tracking.nextEpisode  — the "next episode" label. ASSUMPTION (not
 *                               fixed by the brief, documented here for the
 *                               developer): interpolated with
 *                               { code, title }, where `code` is the result
 *                               of `t('tracking.episodeCode', { s, e })` and
 *                               `title` is the episode's own (untranslated)
 *                               title. Only exercised end-to-end when the
 *                               episode has a non-null title (see below).
 *       tracking.markWatched  — the "J'ai regardé" button's accessible name
 *       tracking.upToDate     — the "fully caught up" message, shown instead
 *                               of any button when there is no next episode
 *
 * NextEpisodePanel is a pure presentational component (props only — no
 * hooks, no query/router context), so it is rendered here in isolation, with
 * no QueryClient/router wrapper. ShowFichePage's wiring of this component to
 * useNextEpisode/useMarkEpisodeWatched is covered separately in
 * show-fiche-page.spec.tsx.
 *
 * Deliberately NOT pinned down: the exact fallback copy used when
 * `nextEpisode.title` is `null` — the brief only says "title|fallback".
 * These tests assert the season/episode code still renders and that the
 * literal string "null" never leaks onto the screen, without dictating what
 * the fallback text itself says.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NextEpisodeSummary } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
// Imported after the type-only imports above; the module itself does not
// exist yet, so this import is expected to fail at collection time (RED).
import { NextEpisodePanel } from '../../../src/features/media/components/NextEpisodePanel.js';

const sampleNextEpisode: NextEpisodeSummary = {
  episodeId: '55555555-5555-4555-8555-555555555555',
  seasonNumber: 2,
  episodeNumber: 4,
  title: 'The Winds of Winter',
  airDate: '2016-06-26',
};

const untitledNextEpisode: NextEpisodeSummary = {
  ...sampleNextEpisode,
  title: null,
};

function episodeCode(episode: NextEpisodeSummary): string {
  return i18n.t('tracking.episodeCode', { s: episode.seasonNumber, e: episode.episodeNumber });
}

describe('NextEpisodePanel', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('when a next episode is provided', () => {
    it('should render the season/episode code', () => {
      render(<NextEpisodePanel nextEpisode={sampleNextEpisode} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.getByText(episodeCode(sampleNextEpisode), { exact: false })).toBeInTheDocument();
    });

    it("should render the episode's title", () => {
      render(<NextEpisodePanel nextEpisode={sampleNextEpisode} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.getByText('The Winds of Winter', { exact: false })).toBeInTheDocument();
    });

    it('should render a "J\'ai regardé" button', () => {
      render(<NextEpisodePanel nextEpisode={sampleNextEpisode} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.getByRole('button', { name: i18n.t('tracking.markWatched') })).toBeInTheDocument();
    });

    it("should not render the up-to-date message", () => {
      render(<NextEpisodePanel nextEpisode={sampleNextEpisode} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.queryByText(i18n.t('tracking.upToDate'))).not.toBeInTheDocument();
    });

    it("should call onMarkWatched with the next episode's episodeId when the button is clicked", async () => {
      const onMarkWatched = vi.fn();
      const user = userEvent.setup();
      render(<NextEpisodePanel nextEpisode={sampleNextEpisode} isMarking={false} onMarkWatched={onMarkWatched} />);

      await user.click(screen.getByRole('button', { name: i18n.t('tracking.markWatched') }));

      expect(onMarkWatched).toHaveBeenCalledWith(sampleNextEpisode.episodeId);
    });

    it('should render the button as enabled when isMarking is false', () => {
      render(<NextEpisodePanel nextEpisode={sampleNextEpisode} isMarking={false} onMarkWatched={vi.fn()} />);

      const button = screen.getByRole('button', { name: i18n.t('tracking.markWatched') });
      expect(button).toBeEnabled();
      expect(button).not.toHaveAttribute('aria-busy', 'true');
    });

    it('should render the button as disabled and aria-busy when isMarking is true', () => {
      render(<NextEpisodePanel nextEpisode={sampleNextEpisode} isMarking={true} onMarkWatched={vi.fn()} />);

      const button = screen.getByRole('button', { name: i18n.t('tracking.markWatched') });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-busy', 'true');
    });

    it('should not call onMarkWatched when the button is clicked while isMarking is true', async () => {
      const onMarkWatched = vi.fn();
      const user = userEvent.setup();
      render(<NextEpisodePanel nextEpisode={sampleNextEpisode} isMarking={true} onMarkWatched={onMarkWatched} />);

      await user.click(screen.getByRole('button', { name: i18n.t('tracking.markWatched') }));

      expect(onMarkWatched).not.toHaveBeenCalled();
    });
  });

  describe('when the next episode has no title', () => {
    it('should still render the season/episode code', () => {
      render(<NextEpisodePanel nextEpisode={untitledNextEpisode} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.getByText(episodeCode(untitledNextEpisode), { exact: false })).toBeInTheDocument();
    });

    it('should never render the literal string "null"', () => {
      render(<NextEpisodePanel nextEpisode={untitledNextEpisode} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.queryByText('null', { exact: false })).not.toBeInTheDocument();
    });

    it('should still render the "J\'ai regardé" button', () => {
      render(<NextEpisodePanel nextEpisode={untitledNextEpisode} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.getByRole('button', { name: i18n.t('tracking.markWatched') })).toBeInTheDocument();
    });
  });

  describe('when there is no next episode', () => {
    it('should render the up-to-date message', () => {
      render(<NextEpisodePanel nextEpisode={null} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.getByText(i18n.t('tracking.upToDate'))).toBeInTheDocument();
    });

    it('should render the up-to-date message in an accessible live region (role="status")', () => {
      render(<NextEpisodePanel nextEpisode={null} isMarking={false} onMarkWatched={vi.fn()} />);

      // Mirrors src/components/ui/Spinner.tsx's `role="status"` convention
      // for this kind of transient, non-interactive state text.
      expect(screen.getByRole('status')).toHaveTextContent(i18n.t('tracking.upToDate'));
    });

    it('should not render any button', () => {
      render(<NextEpisodePanel nextEpisode={null} isMarking={false} onMarkWatched={vi.fn()} />);

      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
  });
});
