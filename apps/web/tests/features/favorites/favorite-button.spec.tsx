/**
 * RED phase — T6a (Module C, front, FAVORIS — bouton toggle).
 *
 * Production code under test does not exist yet:
 *   - src/features/favorites/components/FavoriteButton.tsx
 *
 * Mocking strategy: mock the three hooks it consumes directly
 * (`useFavoriteByTmdb`, `useAddFavorite`, `useRemoveFavorite`) via
 * `vi.mock` + `vi.hoisted` — one level above the network/query-cache
 * concerns covered by tests/features/favorites/use-favorites.spec.tsx.
 * FavoriteButton is an AUTONOMOUS component: its only props are
 * `{ tmdbId, mediaType }`, so its own tests never touch QueryClient/fetch.
 *
 * i18n keys expected (developer-added):
 *   favorites.add    — accessible name when NOT favorited
 *   favorites.remove — accessible name when favorited
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AddFavorite, FavoriteResponse } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';

interface UseFavoriteByTmdbResult {
  readonly data: FavoriteResponse | null | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseAddFavoriteResult {
  readonly mutate: (input: AddFavorite) => void;
  readonly isPending: boolean;
}

interface UseRemoveFavoriteResult {
  readonly mutate: (favoriteId: string) => void;
  readonly isPending: boolean;
}

const useFavoriteByTmdbMock = vi.hoisted(() => vi.fn<(tmdbId: number) => UseFavoriteByTmdbResult>());
const useAddFavoriteMock = vi.hoisted(() => vi.fn<() => UseAddFavoriteResult>());
const useRemoveFavoriteMock = vi.hoisted(() => vi.fn<() => UseRemoveFavoriteResult>());

vi.mock('../../../src/features/favorites/hooks/use-favorites.js', () => ({
  useFavoriteByTmdb: useFavoriteByTmdbMock,
  useAddFavorite: useAddFavoriteMock,
  useRemoveFavorite: useRemoveFavoriteMock,
}));

// Imported after the mocks above so FavoriteButton resolves the mocked hooks.
import { FavoriteButton } from '../../../src/features/favorites/components/FavoriteButton.js';

const FAVORITE_ID = '11111111-1111-4111-8111-111111111111';

const favoriteRecord: FavoriteResponse = {
  id: FAVORITE_ID,
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Game of Thrones',
  posterPath: '/poster.jpg',
  createdAt: new Date().toISOString(),
};

function notFavoriteState(): UseFavoriteByTmdbResult {
  return { data: null, isPending: false, isError: false, error: null };
}

function favoriteState(favorite: FavoriteResponse): UseFavoriteByTmdbResult {
  return { data: favorite, isPending: false, isError: false, error: null };
}

function idleAddMutation(mutate: (input: AddFavorite) => void = vi.fn()): UseAddFavoriteResult {
  return { mutate, isPending: false };
}

function idleRemoveMutation(mutate: (favoriteId: string) => void = vi.fn()): UseRemoveFavoriteResult {
  return { mutate, isPending: false };
}

describe('FavoriteButton', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('when the item is not favorited', () => {
    it('should render aria-pressed="false" with the "add" accessible name', () => {
      useFavoriteByTmdbMock.mockReturnValue(notFavoriteState());
      useAddFavoriteMock.mockReturnValue(idleAddMutation());
      useRemoveFavoriteMock.mockReturnValue(idleRemoveMutation());

      render(<FavoriteButton tmdbId={1399} mediaType="show" />);

      const button = screen.getByRole('button', { name: i18n.t('favorites.add') });
      expect(button).toHaveAttribute('aria-pressed', 'false');
    });

    it('should call addFavorite.mutate with tmdbId and mediaType when clicked', async () => {
      const mutate = vi.fn();
      useFavoriteByTmdbMock.mockReturnValue(notFavoriteState());
      useAddFavoriteMock.mockReturnValue(idleAddMutation(mutate));
      useRemoveFavoriteMock.mockReturnValue(idleRemoveMutation());
      const user = userEvent.setup();

      render(<FavoriteButton tmdbId={1399} mediaType="show" />);
      await user.click(screen.getByRole('button', { name: i18n.t('favorites.add') }));

      expect(mutate).toHaveBeenCalledWith({ tmdbId: 1399, mediaType: 'show' });
    });

    it('should not call removeFavorite.mutate when clicked', async () => {
      const removeMutate = vi.fn();
      useFavoriteByTmdbMock.mockReturnValue(notFavoriteState());
      useAddFavoriteMock.mockReturnValue(idleAddMutation());
      useRemoveFavoriteMock.mockReturnValue(idleRemoveMutation(removeMutate));
      const user = userEvent.setup();

      render(<FavoriteButton tmdbId={1399} mediaType="show" />);
      await user.click(screen.getByRole('button', { name: i18n.t('favorites.add') }));

      expect(removeMutate).not.toHaveBeenCalled();
    });
  });

  describe('when the item is already favorited', () => {
    it('should render aria-pressed="true" with the "remove" accessible name', () => {
      useFavoriteByTmdbMock.mockReturnValue(favoriteState(favoriteRecord));
      useAddFavoriteMock.mockReturnValue(idleAddMutation());
      useRemoveFavoriteMock.mockReturnValue(idleRemoveMutation());

      render(<FavoriteButton tmdbId={1399} mediaType="show" />);

      const button = screen.getByRole('button', { name: i18n.t('favorites.remove') });
      expect(button).toHaveAttribute('aria-pressed', 'true');
    });

    it("should call removeFavorite.mutate with the favorite's id when clicked", async () => {
      const mutate = vi.fn();
      useFavoriteByTmdbMock.mockReturnValue(favoriteState(favoriteRecord));
      useAddFavoriteMock.mockReturnValue(idleAddMutation());
      useRemoveFavoriteMock.mockReturnValue(idleRemoveMutation(mutate));
      const user = userEvent.setup();

      render(<FavoriteButton tmdbId={1399} mediaType="show" />);
      await user.click(screen.getByRole('button', { name: i18n.t('favorites.remove') }));

      expect(mutate).toHaveBeenCalledWith(FAVORITE_ID);
    });

    it('should not call addFavorite.mutate when clicked', async () => {
      const addMutate = vi.fn();
      useFavoriteByTmdbMock.mockReturnValue(favoriteState(favoriteRecord));
      useAddFavoriteMock.mockReturnValue(idleAddMutation(addMutate));
      useRemoveFavoriteMock.mockReturnValue(idleRemoveMutation());
      const user = userEvent.setup();

      render(<FavoriteButton tmdbId={1399} mediaType="show" />);
      await user.click(screen.getByRole('button', { name: i18n.t('favorites.remove') }));

      expect(addMutate).not.toHaveBeenCalled();
    });
  });

  describe('busy state', () => {
    it('should be disabled and aria-busy while addFavorite is pending', () => {
      useFavoriteByTmdbMock.mockReturnValue(notFavoriteState());
      useAddFavoriteMock.mockReturnValue({ mutate: vi.fn(), isPending: true });
      useRemoveFavoriteMock.mockReturnValue(idleRemoveMutation());

      render(<FavoriteButton tmdbId={1399} mediaType="show" />);

      const button = screen.getByRole('button', { name: i18n.t('favorites.add') });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-busy', 'true');
    });

    it('should be disabled and aria-busy while removeFavorite is pending', () => {
      useFavoriteByTmdbMock.mockReturnValue(favoriteState(favoriteRecord));
      useAddFavoriteMock.mockReturnValue(idleAddMutation());
      useRemoveFavoriteMock.mockReturnValue({ mutate: vi.fn(), isPending: true });

      render(<FavoriteButton tmdbId={1399} mediaType="show" />);

      const button = screen.getByRole('button', { name: i18n.t('favorites.remove') });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-busy', 'true');
    });
  });
});
