/**
 * Route wiring for the protected `/profile` route (the default landing).
 * Mirrors tests/router/stats-route.spec.tsx.
 */
import { cleanup, render, waitFor } from '@testing-library/react';
import { createMemoryHistory, createRouter, RouterProvider, type AnyRouter } from '@tanstack/react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { routeTree } from '../../src/router.js';

type AuthStatus = 'authenticated' | 'unauthenticated';

function renderAtPath(status: AuthStatus, initialEntry: string): AnyRouter {
  const history = createMemoryHistory({ initialEntries: [initialEntry] });
  const router = createRouter({ routeTree, history, context: { auth: { status } } });
  render(<RouterProvider router={router} />);
  return router;
}

describe('router /profile route', () => {
  afterEach(() => {
    cleanup();
  });

  it('redirects an unauthenticated user from /profile to /login', async () => {
    const router = renderAtPath('unauthenticated', '/profile');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    expect(router.state.location.search).toMatchObject({ redirect: '/profile' });
  });

  it('renders the protected /profile route for an authenticated user', async () => {
    const router = renderAtPath('authenticated', '/profile');

    // The protected route loads its profile and chart modules lazily.
    await waitFor(() => expect(router.state.status).not.toBe('pending'), { timeout: 5000 });

    expect(router.state.location.pathname).toBe('/profile');
  });
});
