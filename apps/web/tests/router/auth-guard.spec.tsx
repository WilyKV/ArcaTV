/**
 * RED phase — T1b (Module C, front, auth).
 *
 * Production code under test does not exist yet:
 *   - src/router.tsx must export a `routeTree` (in addition to the `router`
 *     singleton it already exports for main.tsx/App.tsx) so tests can build
 *     an isolated router instance with a memory history and an injected
 *     `context: { auth: { status } }`.
 *   - The route tree must contain: a protected route at `/library` (behind a
 *     pathless `AppShell`-style layout whose `beforeLoad` redirects to
 *     `/login` with `search: { redirect }` when unauthenticated), and public
 *     `/login` / `/register` routes that redirect an already-authenticated
 *     user to `/library`.
 *
 * These tests exercise the *real* route wiring (not an isolated guard
 * function) via a memory router, per the T1b brief: build a fresh
 * `createRouter({ routeTree, history, context })` per scenario and assert on
 * `router.state.location` once navigation settles. This deliberately avoids
 * asserting on rendered placeholder content — the actual screens are T2/T3;
 * only the redirect wiring belongs to T1b.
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

describe('router auth guard', () => {
  afterEach(() => {
    cleanup();
  });

  it('should redirect to /login with a redirect search param when an unauthenticated user hits a protected route', async () => {
    const router = renderAtPath('unauthenticated', '/library');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));

    expect(router.state.location.search).toMatchObject({ redirect: '/library' });
  });

  it('should render the protected route (no redirect) when an authenticated user hits it', async () => {
    const router = renderAtPath('authenticated', '/library');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/library');
  });

  it('should redirect an authenticated user away from /login to /library', async () => {
    const router = renderAtPath('authenticated', '/login');

    await waitFor(() => expect(router.state.location.pathname).toBe('/library'));
  });

  it('should leave an unauthenticated user on /login without redirecting', async () => {
    const router = renderAtPath('unauthenticated', '/login');

    await waitFor(() => expect(router.state.status).not.toBe('pending'));

    expect(router.state.location.pathname).toBe('/login');
  });

  it('should redirect an authenticated user away from /register to /library', async () => {
    const router = renderAtPath('authenticated', '/register');

    await waitFor(() => expect(router.state.location.pathname).toBe('/library'));
  });
});
