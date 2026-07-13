/**
 * RED phase — mobile bottom navigation bar (TV Time style, 5 tabs).
 *
 * Production code under test does not exist yet:
 *   - src/components/BottomNav.tsx (new: fixed bottom-of-viewport tab bar,
 *     visible on mobile only, hidden on desktop — `fixed bottom-0 ... md:hidden`)
 *   - the `nav.shows` / `nav.movies` / `nav.explore` / `nav.profile` /
 *     `nav.more` / `nav.primary` i18n keys (fr/en)
 *
 * Markup contract assumed by these tests (a Green implementation must
 * satisfy it, but stays free to choose everything else — inline SVG icons,
 * exact classes, etc.):
 *   - A single <nav> landmark labelled via aria-label={t('nav.primary')}.
 *   - Exactly 5 <a href> children, each with an icon marked `aria-hidden`
 *     (so it never contributes to the accessible name) plus a visible i18n
 *     text label that IS the accessible name:
 *       "Séries"   -> /shows   (nav.shows)
 *       "Films"    -> /movies  (nav.movies)
 *       "Explorer" -> /search  (nav.explore)
 *       "Profil"   -> /profile    (nav.profile)
 *       "Autre"    -> /more    (nav.more)
 *   - `aria-current="page"` is set on the <a> whose href matches the
 *     current route pathname (derived from TanStack Router's location), and
 *     is absent on every other tab.
 *
 * Route mounting: a local TanStack memory router with 5 leaf routes (one per
 * tab target), each simply rendering <BottomNav /> — mirrors the
 * "page-local router" convention used across this suite (see
 * library-page.spec.tsx, favorites-page.spec.tsx) rather than importing the
 * real src/router.tsx, so this spec stays independent from route-tree
 * wiring (covered separately by tests/router/*.spec.tsx).
 *
 * IMPORTANT: RouterProvider resolves the initial route asynchronously, so
 * the first DOM query in every test uses `findBy*`.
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

// Imported directly: BottomNav has no data dependency, only TanStack
// Router's location — nothing needs mocking here.
import { BottomNav } from '../../src/components/BottomNav.js';

const TAB_PATHS = ['/shows', '/movies', '/search', '/profile', '/more'];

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

  it('should render a link to /shows labelled nav.shows', async () => {
    renderBottomNavAt('/profile');

    const link = await screen.findByRole('link', { name: i18n.t('nav.shows') });
    expect(link).toHaveAttribute('href', '/shows');
  });

  it('should render a link to /movies labelled nav.movies', async () => {
    renderBottomNavAt('/profile');

    const link = await screen.findByRole('link', { name: i18n.t('nav.movies') });
    expect(link).toHaveAttribute('href', '/movies');
  });

  it('should render a link to /search labelled nav.explore', async () => {
    renderBottomNavAt('/profile');

    const link = await screen.findByRole('link', { name: i18n.t('nav.explore') });
    expect(link).toHaveAttribute('href', '/search');
  });

  it('should render a link to /profile labelled nav.profile', async () => {
    renderBottomNavAt('/shows');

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

    await screen.findByRole('link', { name: i18n.t('nav.shows') });
    expect(screen.getAllByRole('link')).toHaveLength(5);
  });

  it('should mark the "Séries" tab as the current page when rendered at /shows, and no other tab', async () => {
    renderBottomNavAt('/shows');

    const showsLink = await screen.findByRole('link', { name: i18n.t('nav.shows') });
    expect(showsLink).toHaveAttribute('aria-current', 'page');

    expect(screen.getByRole('link', { name: i18n.t('nav.movies') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.explore') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.profile') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.more') })).not.toHaveAttribute('aria-current');
  });

  it('should mark the "Profil" tab as the current page when rendered at /profile, and no other tab', async () => {
    renderBottomNavAt('/profile');

    const profileLink = await screen.findByRole('link', { name: i18n.t('nav.profile') });
    expect(profileLink).toHaveAttribute('aria-current', 'page');

    expect(screen.getByRole('link', { name: i18n.t('nav.shows') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.movies') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.explore') })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: i18n.t('nav.more') })).not.toHaveAttribute('aria-current');
  });
});
