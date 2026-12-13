import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProfileResponse, StatsResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface QueryLike<T> {
  readonly data: T | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

const useProfileMock = vi.hoisted(() => vi.fn<() => QueryLike<ProfileResponse>>());
const useUpdateProfileMock = vi.hoisted(() =>
  vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
);
const useFavoritesMock = vi.hoisted(() => vi.fn(() => ({ data: { items: [] } })));
const useLibraryMock = vi.hoisted(() => vi.fn(() => ({ data: { items: [] } })));
const useListsMock = vi.hoisted(() => vi.fn(() => ({ data: { items: [] } })));
const useStatsMock = vi.hoisted(() => vi.fn<() => QueryLike<StatsResponse>>());

vi.mock('../../../src/features/profile/hooks/use-profile.js', () => ({
  useProfile: useProfileMock,
  useUpdateProfile: useUpdateProfileMock,
}));
vi.mock('../../../src/features/favorites/hooks/use-favorites.js', () => ({ useFavorites: useFavoritesMock }));
vi.mock('../../../src/features/library/hooks/use-library.js', () => ({ useLibrary: useLibraryMock }));
vi.mock('../../../src/features/lists/hooks/use-lists.js', () => ({ useLists: useListsMock }));
vi.mock('../../../src/features/stats/hooks/use-stats.js', () => ({ useStats: useStatsMock }));

// The gamification block (avatar builder, badges, challenges, points) reads
// useAuth + storage facades; it has its own tests. Stub the avatar hook (so the
// header avatar renders without an AuthProvider) and the section itself.
vi.mock('../../../src/features/gamification/hooks/use-avatar.js', () => ({
  useAvatar: () => ({ config: { style: 'avataaars', seed: 'test', backgroundColor: '0284c7' }, setConfig: vi.fn() }),
}));
vi.mock('../../../src/features/gamification/GamificationSection.js', () => ({
  GamificationSection: (): JSX.Element => <div data-testid="gamification-section" />,
}));
vi.mock('../../../src/features/gamification/BadgeCelebration.js', () => ({
  BadgeCelebration: (): null => null,
}));
vi.mock('../../../src/features/referrals/ReferralCard.js', () => ({
  ReferralCard: (): JSX.Element => <div data-testid="referral-card" />,
}));

import { ProfilePage } from '../../../src/features/profile/ProfilePage.js';

const sampleProfile: ProfileResponse = {
  displayName: 'Kevin Nicol',
  banner: null,
  followingCount: 12,
  followersCount: 34,
  commentCount: 5,
};

const sampleStats: StatsResponse = {
  watchedEpisodeCount: 120,
  watchedShowCount: 8,
  watchedMovieCount: 15,
  episodesRuntimeMinutes: 5400,
  moviesRuntimeMinutes: 1800,
  totalRuntimeMinutes: 7200,
};

function renderPage(): void {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const route = createRoute({ getParentRoute: () => rootRoute, path: '/profile', component: ProfilePage });
  const router = createRouter({
    routeTree: rootRoute.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/profile'] }),
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function ok<T>(data: T): QueryLike<T> {
  return { data, isPending: false, isError: false, error: null };
}

describe('ProfilePage', () => {
  beforeEach(() => {
    useUpdateProfileMock.mockReturnValue({ mutate: vi.fn(), isPending: false });
    useFavoritesMock.mockReturnValue({ data: { items: [] } });
    useLibraryMock.mockReturnValue({ data: { items: [] } });
    useListsMock.mockReturnValue({ data: { items: [] } });
    useStatsMock.mockReturnValue(ok(sampleStats));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders the display name', async () => {
    useProfileMock.mockReturnValue(ok(sampleProfile));

    renderPage();

    expect(await screen.findByText('Kevin Nicol')).toBeInTheDocument();
  });

  it('shows a spinner while the profile is pending', async () => {
    useProfileMock.mockReturnValue({ data: undefined, isPending: true, isError: false, error: null });

    renderPage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('shows an error banner when the profile fails', async () => {
    useProfileMock.mockReturnValue({ data: undefined, isPending: false, isError: true, error: new Error('x') });

    renderPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('renders the three social cards with their counts', async () => {
    useProfileMock.mockReturnValue(ok(sampleProfile));

    renderPage();

    const following = await screen.findByRole('group', { name: i18n.t('profile.stats.following') });
    expect(within(following).getByText('12')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: i18n.t('profile.stats.followers') })).getByText('34')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: i18n.t('profile.stats.comments') })).getByText('5')).toBeInTheDocument();
  });

  it('renders the stats section when stats are available', async () => {
    useProfileMock.mockReturnValue(ok(sampleProfile));

    renderPage();

    expect(await screen.findByText(i18n.t('profile.sections.stats'))).toBeInTheDocument();
  });

  it('renders the media section headings', async () => {
    useProfileMock.mockReturnValue(ok(sampleProfile));

    renderPage();

    // Query by heading role: the stat-tile labels ("Shows"/"Movies") share
    // text with these section titles, but only the sections are <h2>s.
    expect(await screen.findByRole('heading', { name: i18n.t('profile.sections.shows') })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: i18n.t('profile.sections.favoriteShows') })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: i18n.t('profile.sections.movies') })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: i18n.t('profile.sections.favoriteMovies') })).toBeInTheDocument();
  });

  it('opens the edit form when the edit button is clicked', async () => {
    useProfileMock.mockReturnValue(ok(sampleProfile));

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: i18n.t('profile.editButton') }));

    expect(screen.getByText(i18n.t('profile.edit.title'))).toBeInTheDocument();
  });
});
