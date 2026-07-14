import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type LibraryItem } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

const trackingHookMocks = vi.hoisted(() => ({
  useTrackedItemByTmdb: vi.fn<() => { data: LibraryItem | null | undefined }>(),
}));
const favoritesHookMocks = vi.hoisted(() => ({
  useFavoriteByTmdb: vi.fn<() => { data: { id: string } | null | undefined }>(),
  useAddFavorite: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useRemoveFavorite: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));
const trackingApiMocks = vi.hoisted(() => ({
  addTrackedItem: vi.fn(() => Promise.resolve({ id: 'new-ti' })),
  updateTrackedItemStatus: vi.fn(() => Promise.resolve({})),
  markShowWatched: vi.fn(() => Promise.resolve({ markedCount: 0 })),
  unmarkShowWatched: vi.fn(() => Promise.resolve({ markedCount: 0 })),
  deleteTrackedItem: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../../src/features/tracking/hooks/use-tracked-item.js', () => trackingHookMocks);
vi.mock('../../../src/features/favorites/hooks/use-favorites.js', () => favoritesHookMocks);
vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

import { MediaActionBar } from '../../../src/features/media/components/MediaActionBar.js';

function trackedShow(overrides: Partial<LibraryItem> = {}): LibraryItem {
  return {
    trackedItemId: 'ti-1',
    mediaType: 'show',
    tmdbId: 1399,
    title: 'GoT',
    posterPath: null,
    status: TrackStatus.WATCHING,
    effectiveStatus: TrackStatus.WATCHING,
    rating: null,
    progress: { mediaType: 'show', watchedEpisodes: 1, totalEpisodes: 10, percent: 10 },
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function renderBar(mediaType: 'show' | 'movie' = 'show'): void {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MediaActionBar tmdbId={1399} mediaType={mediaType} />
    </QueryClientProvider>,
  );
}

describe('MediaActionBar', () => {
  beforeEach(() => {
    trackingHookMocks.useTrackedItemByTmdb.mockReturnValue({ data: null });
    favoritesHookMocks.useFavoriteByTmdb.mockReturnValue({ data: null });
    favoritesHookMocks.useAddFavorite.mockReturnValue({ mutate: vi.fn(), isPending: false });
    favoritesHookMocks.useRemoveFavorite.mockReturnValue({ mutate: vi.fn(), isPending: false });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders favorite, "à voir" and "déjà regardé" buttons', () => {
    renderBar();

    expect(screen.getByRole('button', { name: i18n.t('favorites.add') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('media.actions.toWatch') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('media.actions.watched') })).toBeInTheDocument();
  });

  it('marks the favorite button pressed when the item is favorited', () => {
    favoritesHookMocks.useFavoriteByTmdb.mockReturnValue({ data: { id: 'fav-1' } });

    renderBar();

    expect(screen.getByRole('button', { name: i18n.t('favorites.remove') })).toHaveAttribute('aria-pressed', 'true');
  });

  it('marks "à voir" active when the effective status is PLANNED', () => {
    trackingHookMocks.useTrackedItemByTmdb.mockReturnValue({
      data: trackedShow({ status: TrackStatus.PLANNED, effectiveStatus: TrackStatus.PLANNED }),
    });

    renderBar();

    expect(screen.getByRole('button', { name: i18n.t('media.actions.toWatch') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Mutually exclusive: "vu" cannot be active at the same time.
    expect(screen.getByRole('button', { name: i18n.t('media.actions.watched') })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('untracks the item when the active "à voir" button is clicked again (toggle off)', async () => {
    trackingHookMocks.useTrackedItemByTmdb.mockReturnValue({
      data: trackedShow({ status: TrackStatus.PLANNED, effectiveStatus: TrackStatus.PLANNED }),
    });
    const user = userEvent.setup();
    renderBar('show');

    await user.click(screen.getByRole('button', { name: i18n.t('media.actions.toWatch') }));

    await waitFor(() => expect(trackingApiMocks.deleteTrackedItem).toHaveBeenCalledWith('ti-1'));
  });

  it('unmarks the whole show when the active "déjà regardé" button is clicked again (toggle off)', async () => {
    trackingHookMocks.useTrackedItemByTmdb.mockReturnValue({
      data: trackedShow({ effectiveStatus: TrackStatus.COMPLETED }),
    });
    const user = userEvent.setup();
    renderBar('show');

    await user.click(screen.getByRole('button', { name: i18n.t('media.actions.watched') }));

    await waitFor(() => expect(trackingApiMocks.unmarkShowWatched).toHaveBeenCalledWith('ti-1'));
  });

  it('adds the item as PLANNED when "à voir" is clicked and it is not tracked yet', async () => {
    const user = userEvent.setup();
    renderBar('show');

    await user.click(screen.getByRole('button', { name: i18n.t('media.actions.toWatch') }));

    await waitFor(() =>
      expect(trackingApiMocks.addTrackedItem).toHaveBeenCalledWith({
        tmdbId: 1399,
        mediaType: 'show',
        status: 'PLANNED',
      }),
    );
  });

  it('marks the whole show watched when "déjà regardé" is clicked on a tracked show', async () => {
    trackingHookMocks.useTrackedItemByTmdb.mockReturnValue({ data: trackedShow() });
    const user = userEvent.setup();
    renderBar('show');

    await user.click(screen.getByRole('button', { name: i18n.t('media.actions.watched') }));

    await waitFor(() => expect(trackingApiMocks.markShowWatched).toHaveBeenCalledWith('ti-1'));
  });

  it('adds a movie as COMPLETED when "déjà regardé" is clicked and it is not tracked', async () => {
    const user = userEvent.setup();
    renderBar('movie');

    await user.click(screen.getByRole('button', { name: i18n.t('media.actions.watched') }));

    await waitFor(() =>
      expect(trackingApiMocks.addTrackedItem).toHaveBeenCalledWith({
        tmdbId: 1399,
        mediaType: 'movie',
        status: 'COMPLETED',
      }),
    );
    expect(trackingApiMocks.markShowWatched).not.toHaveBeenCalled();
  });

  it('marks "déjà regardé" active for a movie whose status is COMPLETED', () => {
    trackingHookMocks.useTrackedItemByTmdb.mockReturnValue({
      data: trackedShow({ mediaType: 'movie', status: TrackStatus.COMPLETED, effectiveStatus: TrackStatus.COMPLETED }),
    });

    renderBar('movie');

    expect(screen.getByRole('button', { name: i18n.t('media.actions.watched') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
