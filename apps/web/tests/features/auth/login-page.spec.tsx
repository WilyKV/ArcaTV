/**
 * RED phase — T2 (Module C, front, auth screens).
 *
 * Production code under test does not exist yet:
 *   - src/features/auth/LoginPage.tsx
 *   - src/lib/errors/error-messages.ts (authErrorMessageKey — exercised
 *     indirectly through the INVALID_CREDENTIALS / ACCOUNT_LOCKED banners)
 *   - src/components/ui/{Field,Input,Button,ErrorBanner}.tsx (used by the page)
 *   - the `auth.login.*` / `errors.auth.*` / `errors.generic` i18n keys
 *
 * Mocking strategy (same as register-page.spec.tsx, see that file for the
 * full rationale):
 *   - `useAuth` is mocked directly, exposing `login` as a `vi.fn()`.
 *   - Navigation/search params are exercised through a real, page-local
 *     TanStack memory router with its own `/login` route (including a
 *     `validateSearch` for an optional `redirect` string, mirroring — but not
 *     importing — the `LoginSearch`/`parseLoginSearch` shape already defined
 *     in src/router.tsx) plus stub `/register`, `/library` and `/collections`
 *     routes as navigation targets. This keeps these tests independent of
 *     how/when router.tsx gets rewired to import LoginPage from
 *     src/features/auth.
 *   - i18n: real singleton instance, assertions go through `i18n.t('key')`,
 *     never hardcoded copy.
 *
 * i18n keys these tests expect to exist once Green is implemented:
 *   auth.login.title
 *   auth.login.emailLabel
 *   auth.login.passwordLabel
 *   auth.login.submit
 *   auth.login.registerLink
 *   errors.auth.INVALID_CREDENTIALS
 *   errors.auth.ACCOUNT_LOCKED
 *   errors.generic
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthErrorCode, createProblemDetails } from '@bingelog/shared';

// Default-importing the singleton also runs its side effects (i18next.init),
// so no separate side-effect import is needed.
import i18n from '../../../src/i18n/index.js';
import { ApiError } from '../../../src/lib/api/errors.js';

const authMocks = vi.hoisted(() => ({
  register: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}));

vi.mock('../../../src/context/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'unauthenticated' as const,
    user: null,
    login: authMocks.login,
    register: authMocks.register,
    logout: authMocks.logout,
  }),
}));

// Imported after the mock above so LoginPage resolves the mocked useAuth.
import { LoginPage } from '../../../src/features/auth/LoginPage.js';

interface LoginSearch {
  readonly redirect?: string;
}

function parseLoginSearch(search: Record<string, unknown>): LoginSearch {
  const redirectParam = search['redirect'];
  return typeof redirectParam === 'string' ? { redirect: redirectParam } : {};
}

function createTestRouter(initialPath: string) {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const loginRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/login',
    validateSearch: parseLoginSearch,
    component: LoginPage,
  });
  const registerRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/register',
    component: (): JSX.Element => <div>register page stub</div>,
  });
  const libraryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library',
    component: (): JSX.Element => <div>library page stub</div>,
  });
  const collectionsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/collections',
    component: (): JSX.Element => <div>collections page stub</div>,
  });
  const routeTree = rootRoute.addChildren([loginRoute, registerRoute, libraryRoute, collectionsRoute]);
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  return createRouter({ routeTree, history });
}

function renderLoginPage(initialPath = '/login'): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createTestRouter(initialPath);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function createDeferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('LoginPage', () => {
  beforeEach(() => {
    authMocks.register.mockReset();
    authMocks.login.mockReset();
    authMocks.logout.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should render the email and password fields with their i18n labels', async () => {
    renderLoginPage();

    expect(await screen.findByLabelText(i18n.t('auth.login.emailLabel'))).toBeInTheDocument();
    expect(screen.getByLabelText(i18n.t('auth.login.passwordLabel'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('auth.login.submit') })).toBeInTheDocument();
  });

  it('should render a link to the register page', async () => {
    renderLoginPage();

    const link = await screen.findByRole('link', { name: i18n.t('auth.login.registerLink') });
    expect(link).toHaveAttribute('href', '/register');
  });

  it('should not call login and should mark the fields invalid when submitted empty', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.click(await screen.findByRole('button', { name: i18n.t('auth.login.submit') }));

    await waitFor(() => expect(screen.getByLabelText(i18n.t('auth.login.emailLabel'))).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(authMocks.login).not.toHaveBeenCalled();
  });

  it('should call login with the entered credentials and navigate to /library when there is no redirect search param', async () => {
    authMocks.login.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    const router = renderLoginPage('/login');

    await user.type(await screen.findByLabelText(i18n.t('auth.login.emailLabel')), 'ada@example.com');
    await user.type(screen.getByLabelText(i18n.t('auth.login.passwordLabel')), 'whatever-password');
    await user.click(screen.getByRole('button', { name: i18n.t('auth.login.submit') }));

    await waitFor(() => expect(authMocks.login).toHaveBeenCalledWith('ada@example.com', 'whatever-password'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/library'));
  });

  it('should navigate to the redirect search param instead of /library when one is present', async () => {
    authMocks.login.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    const router = renderLoginPage('/login?redirect=%2Fcollections');

    await user.type(await screen.findByLabelText(i18n.t('auth.login.emailLabel')), 'ada@example.com');
    await user.type(screen.getByLabelText(i18n.t('auth.login.passwordLabel')), 'whatever-password');
    await user.click(screen.getByRole('button', { name: i18n.t('auth.login.submit') }));

    await waitFor(() => expect(authMocks.login).toHaveBeenCalledWith('ada@example.com', 'whatever-password'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/collections'));
  });

  it('should show the generic anti-enumeration message in a banner when login fails with INVALID_CREDENTIALS', async () => {
    authMocks.login.mockRejectedValueOnce(
      new ApiError(createProblemDetails({ title: 'Invalid credentials', status: 401, code: AuthErrorCode.INVALID_CREDENTIALS })),
    );
    const user = userEvent.setup();
    const router = renderLoginPage();

    await user.type(await screen.findByLabelText(i18n.t('auth.login.emailLabel')), 'ada@example.com');
    await user.type(screen.getByLabelText(i18n.t('auth.login.passwordLabel')), 'wrong-password');
    await user.click(screen.getByRole('button', { name: i18n.t('auth.login.submit') }));

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(i18n.t('errors.auth.INVALID_CREDENTIALS'));
    expect(router.state.location.pathname).toBe('/login');
  });

  it('should show the dedicated message in a banner when login fails with ACCOUNT_LOCKED', async () => {
    authMocks.login.mockRejectedValueOnce(
      new ApiError(createProblemDetails({ title: 'Account locked', status: 423, code: AuthErrorCode.ACCOUNT_LOCKED })),
    );
    const user = userEvent.setup();
    renderLoginPage();

    await user.type(await screen.findByLabelText(i18n.t('auth.login.emailLabel')), 'ada@example.com');
    await user.type(screen.getByLabelText(i18n.t('auth.login.passwordLabel')), 'whatever-password');
    await user.click(screen.getByRole('button', { name: i18n.t('auth.login.submit') }));

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(i18n.t('errors.auth.ACCOUNT_LOCKED'));
  });

  it('should disable the submit button and mark it aria-busy while the login mutation is pending', async () => {
    const deferred = createDeferred<void>();
    authMocks.login.mockReturnValueOnce(deferred.promise);
    const user = userEvent.setup();
    renderLoginPage();

    await user.type(await screen.findByLabelText(i18n.t('auth.login.emailLabel')), 'ada@example.com');
    await user.type(screen.getByLabelText(i18n.t('auth.login.passwordLabel')), 'whatever-password');
    await user.click(screen.getByRole('button', { name: i18n.t('auth.login.submit') }));

    const button = await screen.findByRole('button', { name: i18n.t('auth.login.submit') });
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveAttribute('aria-busy', 'true');

    deferred.resolve();
  });
});
