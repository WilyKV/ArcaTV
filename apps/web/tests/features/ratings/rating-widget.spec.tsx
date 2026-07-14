/**
 * RED phase — T6b (Module C, front, NOTES ⭐ — widget de notation), targets
 * show/movie only (season/episode out of scope for this tranche).
 *
 * Production code under test does not exist yet:
 *   - src/features/ratings/components/RatingWidget.tsx
 *
 * Mocking strategy: mock the three hooks it consumes directly
 * (`useRatingByTarget`, `useUpsertRating`, `useDeleteRating`) via `vi.mock`
 * + `vi.hoisted` — one level above the network/query-cache concerns covered
 * by tests/features/ratings/use-rating.spec.tsx. RatingWidget is an
 * AUTONOMOUS component: its only props are `{ targetType, tmdbId }`, so its
 * own tests never touch QueryClient/fetch — mirrors
 * tests/features/favorites/favorite-button.spec.tsx.
 *
 * UI contract asserted here (documented for the developer):
 *   - A `role="radiogroup"` container wrapping 10 star controls, each
 *     `role="radio"` with `aria-checked` and an accessible name from the
 *     i18n key `ratings.rateLabel`, interpolated with `{{ n }}` (e.g.
 *     "Noter {{n}}/10").
 *   - Clicking the Nth star calls `useUpsertRating().mutate({ targetType,
 *     tmdbId, score: N })`.
 *   - When the target IS already rated (`useRatingByTarget().data` is a
 *     `RatingResponse`), exactly the first `score` radios are
 *     `aria-checked="true"` (the rest `"false"`), and a "Retirer ma note"
 *     button (i18n key `ratings.remove`) is rendered, calling
 *     `useDeleteRating(target).mutate(rating.id)` when clicked.
 *   - When NOT rated (`data === null`), no radio is checked and the
 *     "Retirer ma note" button is absent.
 *   - While either mutation (`useUpsertRating`/`useDeleteRating`) is
 *     pending, the `role="radiogroup"` container is `aria-busy="true"` and
 *     every star radio is disabled.
 *   - While the initial `useRatingByTarget` query is pending (`data ===
 *     undefined`), a `role="status"` loading indicator is shown INSTEAD OF
 *     the star controls (no radios rendered).
 *
 * i18n keys expected (developer-added, copy not fixed by these tests, only
 * the keys and their interpolation variables):
 *   ratings.rateLabel — interpolated with {{ n }}, the accessible name of
 *                       each star radio ("Noter {{n}}/10")
 *   ratings.remove    — the "remove my rating" button's accessible name
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RatingResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface RatingTarget {
  readonly targetType: 'show' | 'movie';
  readonly tmdbId: number;
}

interface UpsertRatingVars extends RatingTarget {
  readonly score: number;
  readonly comment?: string;
}

interface UseRatingByTargetResult {
  readonly data: RatingResponse | null | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseUpsertRatingResult {
  readonly mutate: (input: UpsertRatingVars) => void;
  readonly isPending: boolean;
}

interface UseDeleteRatingResult {
  readonly mutate: (ratingId: string) => void;
  readonly isPending: boolean;
}

const useRatingByTargetMock = vi.hoisted(() => vi.fn<(target: RatingTarget) => UseRatingByTargetResult>());
const useUpsertRatingMock = vi.hoisted(() => vi.fn<() => UseUpsertRatingResult>());
const useDeleteRatingMock = vi.hoisted(() => vi.fn<(target: RatingTarget) => UseDeleteRatingResult>());

vi.mock('../../../src/features/ratings/hooks/use-rating.js', () => ({
  useRatingByTarget: useRatingByTargetMock,
  useUpsertRating: useUpsertRatingMock,
  useDeleteRating: useDeleteRatingMock,
}));

// Imported after the mocks above so RatingWidget resolves the mocked hooks.
import { RatingWidget } from '../../../src/features/ratings/components/RatingWidget.js';

const RATING_ID = '11111111-1111-4111-8111-111111111111';

const showRating: RatingResponse = {
  id: RATING_ID,
  target: { targetType: 'show', tmdbId: 1399 },
  score: 7,
  comment: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function notRatedState(): UseRatingByTargetResult {
  return { data: null, isPending: false, isError: false, error: null };
}

function ratedState(rating: RatingResponse): UseRatingByTargetResult {
  return { data: rating, isPending: false, isError: false, error: null };
}

function pendingState(): UseRatingByTargetResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function idleUpsertMutation(mutate: (input: UpsertRatingVars) => void = vi.fn()): UseUpsertRatingResult {
  return { mutate, isPending: false };
}

function idleDeleteMutation(mutate: (ratingId: string) => void = vi.fn()): UseDeleteRatingResult {
  return { mutate, isPending: false };
}

function starRadio(n: number): HTMLElement {
  return screen.getByRole('radio', { name: i18n.t('ratings.rateLabel', { n }) });
}

describe('RatingWidget', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('when the target has not been rated yet', () => {
    it('should render 10 star radios with none checked', () => {
      useRatingByTargetMock.mockReturnValue(notRatedState());
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      const radios = screen.getAllByRole('radio');
      expect(radios).toHaveLength(10);
      expect(radios.every((radio) => radio.getAttribute('aria-checked') === 'false')).toBe(true);
    });

    it('should call useUpsertRating().mutate with the clicked score when a star is clicked', async () => {
      const mutate = vi.fn();
      useRatingByTargetMock.mockReturnValue(notRatedState());
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation(mutate));
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());
      const user = userEvent.setup();

      render(<RatingWidget targetType="show" tmdbId={1399} />);
      await user.click(starRadio(8));

      expect(mutate).toHaveBeenCalledWith({ targetType: 'show', tmdbId: 1399, score: 8 });
    });

    it('should call useUpsertRating().mutate with the movie target when clicked on a movie fiche', async () => {
      const mutate = vi.fn();
      useRatingByTargetMock.mockReturnValue(notRatedState());
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation(mutate));
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());
      const user = userEvent.setup();

      render(<RatingWidget targetType="movie" tmdbId={603} />);
      await user.click(starRadio(5));

      expect(mutate).toHaveBeenCalledWith({ targetType: 'movie', tmdbId: 603, score: 5 });
    });

    it('should NOT render a "remove my rating" button', () => {
      useRatingByTargetMock.mockReturnValue(notRatedState());
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(screen.queryByRole('button', { name: i18n.t('ratings.remove') })).not.toBeInTheDocument();
    });
  });

  describe('when the target is already rated (score 7)', () => {
    it('should mark exactly the first 7 star radios as checked', () => {
      useRatingByTargetMock.mockReturnValue(ratedState(showRating));
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      for (let n = 1; n <= 7; n += 1) {
        expect(starRadio(n)).toHaveAttribute('aria-checked', 'true');
      }
      for (let n = 8; n <= 10; n += 1) {
        expect(starRadio(n)).toHaveAttribute('aria-checked', 'false');
      }
    });

    it('should render a "Retirer ma note" button', () => {
      useRatingByTargetMock.mockReturnValue(ratedState(showRating));
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(screen.getByRole('button', { name: i18n.t('ratings.remove') })).toBeInTheDocument();
    });

    it('should call useDeleteRating(target).mutate with the rating id when "Retirer ma note" is clicked', async () => {
      const mutate = vi.fn();
      useRatingByTargetMock.mockReturnValue(ratedState(showRating));
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation(mutate));
      const user = userEvent.setup();

      render(<RatingWidget targetType="show" tmdbId={1399} />);
      await user.click(screen.getByRole('button', { name: i18n.t('ratings.remove') }));

      expect(mutate).toHaveBeenCalledWith(RATING_ID);
    });

    it('should call useDeleteRating with the widget target', () => {
      useRatingByTargetMock.mockReturnValue(ratedState(showRating));
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(useDeleteRatingMock).toHaveBeenCalledWith({ targetType: 'show', tmdbId: 1399 });
    });

    it('should still allow re-rating (call useUpsertRating().mutate with the new score) when a different star is clicked', async () => {
      const mutate = vi.fn();
      useRatingByTargetMock.mockReturnValue(ratedState(showRating));
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation(mutate));
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());
      const user = userEvent.setup();

      render(<RatingWidget targetType="show" tmdbId={1399} />);
      await user.click(starRadio(3));

      expect(mutate).toHaveBeenCalledWith({ targetType: 'show', tmdbId: 1399, score: 3 });
    });
  });

  describe('busy state', () => {
    it('should be aria-busy and disable every star while upsertRating is pending', () => {
      useRatingByTargetMock.mockReturnValue(notRatedState());
      useUpsertRatingMock.mockReturnValue({ mutate: vi.fn(), isPending: true });
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-busy', 'true');
      for (const radio of screen.getAllByRole('radio')) {
        expect(radio).toBeDisabled();
      }
    });

    it('should be aria-busy and disable every star while deleteRating is pending', () => {
      useRatingByTargetMock.mockReturnValue(ratedState(showRating));
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue({ mutate: vi.fn(), isPending: true });

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-busy', 'true');
      for (const radio of screen.getAllByRole('radio')) {
        expect(radio).toBeDisabled();
      }
    });

    it('should NOT be aria-busy when neither mutation is pending', () => {
      useRatingByTargetMock.mockReturnValue(notRatedState());
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-busy', 'false');
    });
  });

  describe('five-star rendering over the /10 scale', () => {
    function fillWidths(): string[] {
      const group = screen.getByRole('radiogroup');
      return Array.from(group.querySelectorAll<HTMLElement>('span[style]')).map((span) => span.style.width);
    }

    it('renders five visual stars (one amber fill layer each)', () => {
      useRatingByTargetMock.mockReturnValue(notRatedState());
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(fillWidths()).toHaveLength(5);
    });

    it('fills a half star for an odd /10 score (7 → 3½ stars) and shows the numeric score', () => {
      useRatingByTargetMock.mockReturnValue(ratedState(showRating)); // score 7
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(fillWidths()).toEqual(['100%', '100%', '100%', '50%', '0%']);
      expect(screen.getByText('7/10')).toBeInTheDocument();
    });

    it('leaves every star empty when unrated', () => {
      useRatingByTargetMock.mockReturnValue(notRatedState());
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(fillWidths()).toEqual(['0%', '0%', '0%', '0%', '0%']);
    });
  });

  describe('initial loading state', () => {
    it('should render a loading indicator instead of the star controls while the rating query is pending', () => {
      useRatingByTargetMock.mockReturnValue(pendingState());
      useUpsertRatingMock.mockReturnValue(idleUpsertMutation());
      useDeleteRatingMock.mockReturnValue(idleDeleteMutation());

      render(<RatingWidget targetType="show" tmdbId={1399} />);

      expect(screen.getByRole('status')).toBeInTheDocument();
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    });
  });
});
