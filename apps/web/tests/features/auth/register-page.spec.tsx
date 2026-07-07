/**
 * RED phase — T2 (Module C, front, auth screens).
 *
 * Production code under test does not exist yet:
 *   - src/features/auth/RegisterPage.tsx
 *   - src/lib/errors/error-messages.ts (authErrorMessageKey — exercised
 *     indirectly here through the field-level API error message; see
 *     tests/lib/errors/error-messages.spec.ts for the direct unit tests)
 *   - src/components/ui/{Field,Input,Button,ErrorBanner}.tsx (used by the page)
 *   - the `auth.register.*` / `errors.auth.*` / `errors.generic` i18n keys in
 *     src/i18n/locales/fr.json (and en.json)
 *
 * Mocking strategy (documented per the T2 brief):
 *   - `useAuth` is mocked directly (`vi.mock('.../AuthContext.js', ...)`),
 *     exposing `register` as a `vi.fn()`. This is more isolated than mocking
 *     `auth.api` + wrapping in a real `AuthProvider`: RegisterPage only ever
 *     talks to `useAuth().register`, so there is no value in exercising
 *     AuthProvider's bootstrap/session logic here (that's already covered by
 *     tests/context/auth-context.spec.tsx).
 *   - Navigation is exercised through a REAL, but minimal and page-local,
 *     TanStack memory router (`createMemoryHistory` + `createRouter` +
 *     `RouterProvider`), not the app's real `routeTree` from src/router.tsx.
 *     This avoids coupling these tests to how/when router.tsx gets rewired to
 *     import RegisterPage from src/features/auth (a Green-phase detail), while
 *     still asserting on genuine `useNavigate()`/routing behaviour rather than
 *     a mocked navigate function. `router.state.location.pathname` is the
 *     assertion surface, matching the precedent in
 *     tests/router/auth-guard.spec.tsx.
 *   - i18n: the real singleton instance (`src/i18n/index.ts`) is initialised
 *     via a side-effect import, and all textual assertions go through
 *     `i18n.t('some.key')` rather than hardcoded copy or direct `fr.json`
 *     property access — the latter would not type-check yet since the
 *     `auth`/`errors` namespaces don't exist in fr.json. This means the tests
 *     validate key *presence* and *usage*, not specific wording, and will
 *     naturally keep passing once the developer fills in the copy.
 *
 * i18n keys these tests expect to exist once Green is implemented:
 *   auth.register.title
 *   auth.register.displayNameLabel
 *   auth.register.emailLabel
 *   auth.register.passwordLabel
 *   auth.register.submit
 *   auth.register.loginLink
 *   errors.auth.EMAIL_ALREADY_EXISTS
 *   errors.generic
 *
 * Note: no "confirm password" field is included — the T2 brief left it
 * optional and RegisterPage's contract here is display name + email +
 * password only, validated against `registerRequestSchema` from
 * `@bingelog/shared` before calling `useAuth().register`.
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

// Imported after the mock above so RegisterPage resolves the mocked useAuth.
import { RegisterPage } from '../../../src/features/auth/RegisterPage.js';

const STRONG_PASSWORD = 'StrongPass1!';

function createTestRouter(initialPath: string) {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const registerRoute = createRoute({ getParentRoute: () => rootRoute, path: '/register', component: RegisterPage });
  const loginRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/login',
    component: (): JSX.Element => <div>login page stub</div>,
  });
  const libraryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library',
    component: (): JSX.Element => <div>library page stub</div>,
  });
  const routeTree = rootRoute.addChildren([registerRoute, loginRoute, libraryRoute]);
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  return createRouter({ routeTree, history });
}

function renderRegisterPage(): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createTestRouter('/register');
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

async function fillValidForm(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.type(await screen.findByLabelText(i18n.t('auth.register.displayNameLabel')), 'Ada Lovelace');
  await user.type(screen.getByLabelText(i18n.t('auth.register.emailLabel')), 'ada@example.com');
  await user.type(screen.getByLabelText(i18n.t('auth.register.passwordLabel')), STRONG_PASSWORD);
}

describe('RegisterPage', () => {
  beforeEach(() => {
    authMocks.register.mockReset();
    authMocks.login.mockReset();
    authMocks.logout.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should render the display name, email and password fields with their i18n labels', async () => {
    renderRegisterPage();

    expect(await screen.findByLabelText(i18n.t('auth.register.displayNameLabel'))).toBeInTheDocument();
    expect(screen.getByLabelText(i18n.t('auth.register.emailLabel'))).toBeInTheDocument();
    expect(screen.getByLabelText(i18n.t('auth.register.passwordLabel'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('auth.register.submit') })).toBeInTheDocument();
  });

  it('should render a link to the login page', async () => {
    renderRegisterPage();

    const link = await screen.findByRole('link', { name: i18n.t('auth.register.loginLink') });
    expect(link).toHaveAttribute('href', '/login');
  });

  it('should not call register and should mark the password field invalid when the password fails the strength policy', async () => {
    const user = userEvent.setup();
    renderRegisterPage();

    await user.type(await screen.findByLabelText(i18n.t('auth.register.displayNameLabel')), 'Ada Lovelace');
    await user.type(screen.getByLabelText(i18n.t('auth.register.emailLabel')), 'ada@example.com');
    await user.type(screen.getByLabelText(i18n.t('auth.register.passwordLabel')), 'alllowercase1');
    await user.click(screen.getByRole('button', { name: i18n.t('auth.register.submit') }));

    const passwordInput = await screen.findByLabelText(i18n.t('auth.register.passwordLabel'));
    await waitFor(() => expect(passwordInput).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(authMocks.register).not.toHaveBeenCalled();
  });

  it('should not call register and should mark the email field invalid when the email is not well-formed', async () => {
    const user = userEvent.setup();
    renderRegisterPage();

    await user.type(await screen.findByLabelText(i18n.t('auth.register.displayNameLabel')), 'Ada Lovelace');
    await user.type(screen.getByLabelText(i18n.t('auth.register.emailLabel')), 'not-an-email');
    await user.type(screen.getByLabelText(i18n.t('auth.register.passwordLabel')), STRONG_PASSWORD);
    await user.click(screen.getByRole('button', { name: i18n.t('auth.register.submit') }));

    const emailInput = await screen.findByLabelText(i18n.t('auth.register.emailLabel'));
    await waitFor(() => expect(emailInput).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(authMocks.register).not.toHaveBeenCalled();
  });

  it('should call register with the exact payload and navigate to /login on success', async () => {
    authMocks.register.mockResolvedValueOnce({
      id: '33333333-3333-4333-8333-333333333333',
      email: 'ada@example.com',
      displayName: 'Ada Lovelace',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const user = userEvent.setup();
    const router = renderRegisterPage();

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: i18n.t('auth.register.submit') }));

    await waitFor(() =>
      expect(authMocks.register).toHaveBeenCalledWith({
        displayName: 'Ada Lovelace',
        email: 'ada@example.com',
        password: STRONG_PASSWORD,
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });

  it('should disable the submit button and mark it aria-busy while the register mutation is pending', async () => {
    const deferred = createDeferred<{ id: string; email: string; displayName: string; createdAt: string }>();
    authMocks.register.mockReturnValueOnce(deferred.promise);
    const user = userEvent.setup();
    renderRegisterPage();

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: i18n.t('auth.register.submit') }));

    const button = await screen.findByRole('button', { name: i18n.t('auth.register.submit') });
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveAttribute('aria-busy', 'true');

    deferred.resolve({
      id: '44444444-4444-4444-8444-444444444444',
      email: 'ada@example.com',
      displayName: 'Ada Lovelace',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('should display the EMAIL_ALREADY_EXISTS error under the email field and stay on the register page', async () => {
    authMocks.register.mockRejectedValueOnce(
      new ApiError(
        createProblemDetails({ title: 'Email already exists', status: 409, code: AuthErrorCode.EMAIL_ALREADY_EXISTS }),
      ),
    );
    const user = userEvent.setup();
    const router = renderRegisterPage();

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: i18n.t('auth.register.submit') }));

    const emailInput = await screen.findByLabelText(i18n.t('auth.register.emailLabel'));
    await waitFor(() => expect(emailInput).toHaveAttribute('aria-invalid', 'true'));

    const describedBy = emailInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    // eslint-disable-next-line testing-library/no-node-access -- resolving the described-by id is the only way to check the linkage
    const errorElement = document.getElementById(describedBy ?? '');
    expect(errorElement).not.toBeNull();
    expect(errorElement).toHaveAttribute('role', 'alert');
    expect(errorElement).toHaveTextContent(i18n.t('errors.auth.EMAIL_ALREADY_EXISTS'));

    expect(router.state.location.pathname).toBe('/register');
  });
});
