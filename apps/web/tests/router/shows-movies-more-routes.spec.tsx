/**
 * RED phase — mobile bottom navigation bar (TV Time style): new /shows,
 * /movies and /more routes.
 *
 * Production code under test does not exist yet:
 *   - `src/router.tsx`'s `routeTree` does not declare static `/shows`,
 *     `/movies` or `/more` routes yet (only the existing DYNAMIC detail
 *     routes `/shows/$tmdbId` and `/movies/$tmdbId` are registered today).
 *     `/shows` and `/movies` are expected to render `LibraryPage`
 *     pre-filtered (`initialMediaType="show"` / `"movie"`), and `/more` is
 *     expected to render the new `MorePage`, all nested under the same
 *     protected (AppShell) layout as `/library`/`/stats`.
 *
 * Mirrors tests/router/stats-route.spec.tsx exactly: exercises the *real*
 * route wiring (not an isolated guard function) via a memory router with an
 * injected `context: { auth: { status } }`, asserting on
 * `router.state.location` once navigation settles.
 *
 * Why this is genuinely RED right now (not just an assertion tweak): since
 * `/shows`, `/movies` and `/more` are not registered under `protectedRoute`
 * today, hitting them does NOT run the protected route's `beforeLoad` guard
 * at all (there is no matching route to trigger it) — so an unauthenticated
 * hit does NOT redirect to `/login` today; the location simply stays on the
 * requested (unmatched) path. Once the routes are added under
 * `protectedRoute`, the exact same guard that protects `/library`/`/stats`
 * will fire and produce the `/login?redirect=...` redirect asserted below.
 * This is the same genuine red/green differentiator already used by
 * stats-route.spec.tsx for `/stats`.
 *
 * Deliberately does not assert on rendered LibraryPage/MorePage content
 * (that belongs to tests/features/library/library-page.spec.tsx and
 * tests/features/more/more-page.spec.tsx, which mock/isolate their data
 * hooks) — only the route-tree wiring belongs here.
 */
import { cleanup, render, waitFor } from '@testing-library/react';
import { createMemoryHistory, createRouter, RouterProvider, type AnyRouter } from '@tanstack/react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { routeTree } from '../../src/router.js';

type AuthStatus = 'authenticated' | 'unauthenticated';

function renderAtPath(status: AuthStatus, initialEntry: string): AnyRouter {
  const history = createMemoryHistory({ initialEntries: [initialEntry] });
  const router = createRouter({
    routeTree,
    history,
    context: { auth: { status } },
  });

  render(<RouterProvider router={router} />);

  return router;
}

describe('router /shows route', () => {
  afterEach(() => {
    cleanup();
  });

  it('should redirect to /login with a redirect search param when an unauthenticated user hits /shows', async () => {
    const router = renderAtPath('unauthenticated', '/shows');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    expect(router.state.location.search).toMatchObject({ redirect: '/shows' });
  });

  it('should render the protected /shows route (no redirect) when an authenticated user hits it', async () => {
    const router = renderAtPath('authenticated', '/shows');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/shows');
  });
});

describe('router /movies route', () => {
  afterEach(() => {
    cleanup();
  });

  it('should redirect to /login with a redirect search param when an unauthenticated user hits /movies', async () => {
    const router = renderAtPath('unauthenticated', '/movies');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    expect(router.state.location.search).toMatchObject({ redirect: '/movies' });
  });

  it('should render the protected /movies route (no redirect) when an authenticated user hits it', async () => {
    const router = renderAtPath('authenticated', '/movies');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/movies');
  });
});

describe('router /more route', () => {
  afterEach(() => {
    cleanup();
  });

  it('should redirect to /login with a redirect search param when an unauthenticated user hits /more', async () => {
    const router = renderAtPath('unauthenticated', '/more');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    expect(router.state.location.search).toMatchObject({ redirect: '/more' });
  });

  it('should render the protected /more route (no redirect) when an authenticated user hits it', async () => {
    const router = renderAtPath('authenticated', '/more');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/more');
  });
});

describe('router /shows/$tmdbId and /movies/$tmdbId detail routes (no regression)', () => {
  afterEach(() => {
    cleanup();
  });

  it('should still render the /shows/$tmdbId detail route (no redirect) for an authenticated user', async () => {
    const router = renderAtPath('authenticated', '/shows/1399');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/shows/1399');
  });

  it('should still render the /movies/$tmdbId detail route (no redirect) for an authenticated user', async () => {
    const router = renderAtPath('authenticated', '/movies/603');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/movies/603');
  });
});
