/**
 * RED phase — T1b (Module C, front, auth).
 *
 * Production code under test does not exist yet (App.tsx wiring):
 *   - src/App.tsx must wrap the tree in `AuthProvider`, render a loading
 *     splash (an element with `role="status"`) instead of `RouterProvider`
 *     while `status === 'loading'`, and otherwise render
 *     `RouterProvider` passing `context={{ auth: { status } }}`.
 *
 * Scope note: this file only asserts on App.tsx's own conditional-render
 * logic (splash vs. routed content), not on the *contents* of whatever route
 * ends up rendered — that's covered by tests/router/auth-guard.spec.tsx and
 * belongs to T2/T3 for the real screens. We mock `auth.api` to control the
 * bootstrap outcome and drive both branches.
 *
 * NOTE for the Green-phase developer: tests/home-page.spec.tsx (pre-existing)
 * renders the real `<App />` and expects the home content to appear
 * immediately, without accounting for the new loading splash or for
 * `/auth/refresh` being called against its blanket fetch stub. Once App.tsx
 * and router.tsx change per T1b, that spec will very likely need to be
 * revisited (e.g. stub `/auth/refresh` explicitly, and/or account for the
 * splash-then-content transition). It has deliberately not been touched here.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccessTokenResponse, MeResponse } from '@arcatv/shared';

const authApi = vi.hoisted(() => ({
  register: vi.fn(),
  login: vi.fn(),
  refresh: vi.fn(),
  logout: vi.fn(),
  getMe: vi.fn(),
}));

vi.mock('../src/lib/api/endpoints/auth.api.js', () => authApi);

// Imported after the mock above so it is wired before App (and AuthContext) load.
import { App } from '../src/App.js';

const accessTokenResponse: AccessTokenResponse = {
  accessToken: 'app-spec-access-token',
  tokenType: 'Bearer',
  expiresIn: 900,
};

const meResponse: MeResponse = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'carol@example.com',
  displayName: 'Carol',
  createdAt: '2026-01-01T00:00:00.000Z',
  cloudEnabled: false,
  isAdmin: false,
  twoFactorEnabled: false,
};

describe('App', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('should show a loading splash (role="status") immediately on mount, before the auth bootstrap settles', () => {
    authApi.refresh.mockImplementation(() => new Promise<never>(() => {}));

    render(<App />);

    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('should hide the loading splash once the bootstrap resolves to an authenticated session', async () => {
    authApi.refresh.mockResolvedValue(accessTokenResponse);
    authApi.getMe.mockResolvedValue(meResponse);

    render(<App />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  });

  it('should hide the loading splash and render the public route without crashing when the bootstrap resolves to no session', async () => {
    authApi.refresh.mockRejectedValue(new Error('no session'));

    render(<App />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

    // Something replaced the splash — the app didn't just go blank/crash.
    expect(document.body.textContent?.length ?? 0).toBeGreaterThan(0);
  });
});
