/**
 * E4 (Calendrier « À venir », routing).
 *
 * Mirrors tests/router/stats-route.spec.tsx: exercises the real route wiring
 * via a memory router with an injected `context: { auth: { status } }`,
 * asserting on `router.state.location` once navigation settles. `/calendar`
 * is nested under the same protected (AppShell) layout as `/library`, so an
 * unauthenticated hit must redirect to `/login?redirect=/calendar`, and an
 * authenticated hit must render it without redirecting.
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

describe('router /calendar route', () => {
  afterEach(() => {
    cleanup();
  });

  it('should redirect to /login with a redirect search param when an unauthenticated user hits /calendar', async () => {
    const router = renderAtPath('unauthenticated', '/calendar');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    expect(router.state.location.search).toMatchObject({ redirect: '/calendar' });
  });

  it('should render the protected /calendar route (no redirect) when an authenticated user hits it', async () => {
    const router = renderAtPath('authenticated', '/calendar');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/calendar');
  });
});
