/**
 * RED phase — E6 tranche 2 (page Statistiques, routage).
 *
 * Production code under test does not exist yet:
 *   - `src/router.tsx`'s `routeTree` does not declare a `/stats` route yet
 *     (nor a `StatsPage` component to render there).
 *
 * Mirrors tests/router/auth-guard.spec.tsx exactly: exercises the *real*
 * route wiring (not an isolated guard function) via a memory router with an
 * injected `context: { auth: { status } }`, asserting on
 * `router.state.location` once navigation settles. `/stats` is expected to
 * be nested under the same protected (AppShell) layout as `/library`, so an
 * unauthenticated hit must redirect to `/login?redirect=/stats`, and an
 * authenticated hit must render it without redirecting.
 *
 * Deliberately does not assert on rendered StatsPage content (that belongs
 * to tests/features/stats/stats-page.spec.tsx, which mocks `useStats`) —
 * only the route-tree wiring belongs here.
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

describe('router /stats route', () => {
  afterEach(() => {
    cleanup();
  });

  it('should redirect to /login with a redirect search param when an unauthenticated user hits /stats', async () => {
    const router = renderAtPath('unauthenticated', '/stats');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    expect(router.state.location.search).toMatchObject({ redirect: '/stats' });
  });

  it('should render the protected /stats route (no redirect) when an authenticated user hits it', async () => {
    const router = renderAtPath('authenticated', '/stats');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/stats');
  });
});
