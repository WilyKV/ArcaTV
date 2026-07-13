/**
 * RED phase — E1 tranche 2 (Module C, front, page d'accueil « Séance »).
 *
 * Production code under test does not exist yet:
 *   - src/router.tsx currently redirects the bare `/` index route to
 *     `/library` (see `indexRoute`'s `beforeLoad`); this spec pins the new
 *     target: `/home` (a protected route, nested like `/library`, that
 *     renders the new `src/features/home/HomePage.tsx`).
 *   - The `/home` route itself does not exist yet in `routeTree`, so even
 *     the "authenticated" scenario below fails until Green adds it.
 *
 * This exercises the *real* route wiring (not an isolated guard function)
 * via a memory router, mirroring tests/router/auth-guard.spec.tsx: build a
 * fresh `createRouter({ routeTree, history, context })` per scenario and
 * assert on `router.state.location` once navigation settles.
 *
 * IMPORTANT: RouterProvider resolves the initial route asynchronously, so
 * every assertion below goes through `waitFor`.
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

describe('router index redirect', () => {
  afterEach(() => {
    cleanup();
  });

  it('should redirect an authenticated user from / to /profile', async () => {
    const router = renderAtPath('authenticated', '/');

    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  });

  it('should no longer redirect an authenticated user from / to /library', async () => {
    const router = renderAtPath('authenticated', '/');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).not.toBe('/library');
  });

  it('should chain through /profile’s auth guard and redirect an unauthenticated user from / to /login', async () => {
    const router = renderAtPath('unauthenticated', '/');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    expect(router.state.location.search).toMatchObject({ redirect: '/profile' });
  });
});
