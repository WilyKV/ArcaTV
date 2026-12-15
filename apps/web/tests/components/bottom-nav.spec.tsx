/**
 * Mobile bottom navigation bar (5 tabs). The former Séries / Films / Explorer
 * tabs are unified into a single "Médiathèque" tab (/library).
 *
 * Markup contract:
 *   - A single <nav> landmark labelled via aria-label={t('nav.primary')}.
 *   - Exactly 5 <a href> children, each with an aria-hidden icon plus a visible
 *     i18n label that IS the accessible name:
 *       "Médiathèque" -> /library    (nav.media)
 *       "Recherche"     -> /search  (nav.search)
 *       "Calendrier"  -> /calendar   (nav.calendar)
 *       "Profil"      -> /profile    (nav.profile)
 *       "Autre"       -> /more       (nav.more)
 *   - `aria-current="page"` on the <a> whose href matches the current route.
 *
 * IMPORTANT: RouterProvider resolves the initial route asynchronously, so the
 * first DOM query in every test uses `findBy*`.
 */
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import i18n from '../../src/i18n/index.js';

import { BottomNav } from '../../src/components/BottomNav.js';

const TAB_PATHS = ['/library', '/calendar', '/search', '/profile', '/more'];

function createTestRouter(initialPath: string): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const routes = TAB_PATHS.map((path) => createRoute({ getParentRoute: () => rootRoute, path, component: BottomNav }));
  const routeTree = rootRoute.addChildren(routes);
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  return createRouter({ routeTree, history });
}

function renderBottomNavAt(initialPath: string): ReturnType<typeof createTestRouter> {
  const router = createTestRouter(initialPath);
  render(<RouterProvider router={router} />);
  return router;
}

describe('BottomNav', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render a nav landmark labelled via nav.primary', async () => {
    renderBottomNavAt('/profile');
    expect(await screen.findByRole('navigation', { name: i18n.t('nav.primary') })).toBeInTheDocument();
  });

  it('should render a link to /library labelled nav.media', async () => {
    renderBottomNavAt('/profile');
    const link = await screen.findByRole('link', { name: i18n.t('nav.media') });
    expect(link).toHaveAttribute('href', '/library');
  });

  it('should render a link to /search labelled nav.search', async () => {
    renderBottomNavAt('/profile');
    const link = await screen.findByRole('link', { name: i18n.t('nav.search') });
    expect(link).toHaveAttribute('href', '/search');
  });

  it('should render a link to /calendar labelled nav.calendar', async () => {
    renderBottomNavAt('/profile');
    const link = await screen.findByRole('link', { name: i18n.t('nav.calendar') });
    expect(link).toHaveAttribute('href', '/calendar');
  });

  it('should render a link to /profile labelled nav.profile', async () => {
    renderBottomNavAt('/library');
    const link = await screen.findByRole('link', { name: i18n.t('nav.profile') });
    expect(link).toHaveAttribute('href', '/profile');
  });

  it('should render a link to /more labelled nav.more', async () => {
    renderBottomNavAt('/profile');
    const link = await screen.findByRole('link', { name: i18n.t('nav.more') });
    expect(link).toHaveAttribute('href', '/more');
  });

  it('should render exactly 5 tab links', async () => {
    renderBottomNavAt('/profile');
    await screen.findByRole('link', { name: i18n.t('nav.media') });
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(TAB_PATHS);
  });

  it('should mark the "Médiathèque" tab as current at /library, and no other tab', async () => {
    renderBottomNavAt('/library');

    const mediaLink = await screen.findByRole('link', { name: i18n.t('nav.media') });
    expect(mediaLink).toHaveAttribute('aria-current', 'page');

    expect(screen.getByRole('link', { name: i18n.t('nav.search') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.calendar') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.profile') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.more') })).not.toHaveAttribute('aria-current');
  });

  it('should mark the "Profil" tab as current at /profile, and no other tab', async () => {
    renderBottomNavAt('/profile');

    const profileLink = await screen.findByRole('link', { name: i18n.t('nav.profile') });
    expect(profileLink).toHaveAttribute('aria-current', 'page');

    expect(screen.getByRole('link', { name: i18n.t('nav.media') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.search') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.calendar') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.more') })).not.toHaveAttribute('aria-current');
  });
});
