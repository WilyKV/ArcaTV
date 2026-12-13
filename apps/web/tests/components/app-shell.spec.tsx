/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/components/AppShell.tsx (new standalone, exported component;
 *     replaces the local unexported `AppShell` currently defined inline in
 *     src/router.tsx — router.tsx is expected to import it from here once
 *     Green is implemented)
 *   - the `nav.library` / `nav.search` / `nav.logout` i18n keys
 *
 * Mocking strategy:
 *   - `useAuth` is mocked directly (same pattern as login-page.spec.tsx),
 *     returning a fixed authenticated user and a `logout` spy.
 *   - Navigation is exercised through a real, test-local TanStack memory
 *     router with a pathless layout route rendering `AppShell` as parent of
 *     `/library` and `/search` stub routes, plus a standalone `/login`
 *     stub route as the logout redirect target. This keeps the spec
 *     independent from how/when src/router.tsx gets rewired to import
 *     AppShell from here.
 *   - i18n: real singleton instance, assertions go through `i18n.t('key')`,
 *     never hardcoded copy.
 *
 * IMPORTANT: RouterProvider resolves the initial route asynchronously, so
 * the first DOM query in every test uses `findBy*`/`waitFor`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@arcatv/shared';

import i18n from '../../src/i18n/index.js';

const authMocks = vi.hoisted(() => ({ logout: vi.fn() }));

// RED — PWA install visibility: AppShell must render <InstallButton />
// (src/features/pwa/InstallButton.tsx, new) in its header, next to the
// logout button, so the install affordance is visible on desktop. The hook
// it depends on (src/features/pwa/use-install-prompt.ts) is mocked here —
// its own beforeinstallprompt/appinstalled capture logic is covered by
// tests/features/pwa/use-install-prompt.spec.tsx — defaulting to
// `canInstall: false` so the unrelated tests above are unaffected (mirrors
// the InstallButton "renders nothing" contract from install-button.spec.tsx).
const installPromptMocks = vi.hoisted(() => ({ useInstallPrompt: vi.fn() }));

vi.mock('../../src/features/pwa/use-install-prompt.js', () => ({
  useInstallPrompt: installPromptMocks.useInstallPrompt,
}));

const currentUser: MeResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'jane@example.com',
  displayName: 'Jane Doe',
  createdAt: new Date().toISOString(),
  cloudEnabled: false,
  isAdmin: false,
  twoFactorEnabled: false,
};

vi.mock('../../src/context/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated' as const,
    user: currentUser,
    login: vi.fn(),
    register: vi.fn(),
    logout: authMocks.logout,
  }),
}));

// Imported after the mock above so AppShell resolves the mocked useAuth.
import { AppShell } from '../../src/components/AppShell.js';

function LibraryStub(): JSX.Element {
  return <div>library page stub</div>;
}

function SearchStub(): JSX.Element {
  return <div>search page stub</div>;
}

function LoginStub(): JSX.Element {
  return <div>login page stub</div>;
}

function createTestRouter(initialPath: string): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const shellRoute = createRoute({ getParentRoute: () => rootRoute, id: 'shell', component: AppShell });
  const libraryRoute = createRoute({ getParentRoute: () => shellRoute, path: '/library', component: LibraryStub });
  const searchRoute = createRoute({ getParentRoute: () => shellRoute, path: '/search', component: SearchStub });
  const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: '/login', component: LoginStub });
  const routeTree = rootRoute.addChildren([shellRoute.addChildren([libraryRoute, searchRoute]), loginRoute]);
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  return createRouter({ routeTree, history });
}

function renderAppShell(initialPath = '/library'): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createTestRouter(initialPath);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('AppShell', () => {
  beforeEach(() => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: false, promptInstall: vi.fn() });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should display the current user displayName in the header', async () => {
    renderAppShell();

    expect(await screen.findByText('Jane Doe')).toBeInTheDocument();
  });

  it('should render a nav link to the unified media library screen', async () => {
    renderAppShell();

    // "Médiathèque" appears in both the header nav and the mobile bottom nav.
    const links = await screen.findAllByRole('link', { name: i18n.t('nav.media') });
    expect(links.some((link) => link.getAttribute('href') === '/library')).toBe(true);
  });

  it('should render a nav link to the favorites screen', async () => {
    renderAppShell();

    const links = await screen.findAllByRole('link', { name: i18n.t('nav.favorites') });
    expect(links.some((link) => link.getAttribute('href') === '/favorites')).toBe(true);
  });

  // RED — M1 import T-g.7: AppShell must gain a nav link to the /import
  // screen (i18n key `nav.import`). Green wires the <a href="/import"> into
  // src/components/AppShell.tsx and adds `nav.import` to both locales. This
  // new test fails until then; the existing nav tests above stay green.
  it('should render a nav link to the import screen', async () => {
    renderAppShell();

    const link = await screen.findByRole('link', { name: i18n.t('nav.import') });
    expect(link).toHaveAttribute('href', '/import');
  });

  // RED — E1 tranche 2: AppShell must gain a nav link to the new /home
  // "Séance" screen (i18n key `nav.home`, e.g. "Accueil"/"Home"). Green wires
  // the <a href="/home"> into src/components/AppShell.tsx and adds
  // `nav.home` to both locales. This new test fails until then; the
  // existing nav tests above stay green.
  it('should render a nav link to the home screen', async () => {
    renderAppShell();

    const link = await screen.findByRole('link', { name: i18n.t('nav.home') });
    expect(link).toHaveAttribute('href', '/home');
  });

  // RED — E6 tranche 2: AppShell must gain a nav link to the new /stats
  // "Statistiques" screen (i18n key `nav.stats`). Green wires the
  // <a href="/stats"> into src/components/AppShell.tsx and adds `nav.stats`
  // to both locales. This new test fails until then; the existing nav tests
  // above stay green.
  it('should render a nav link to the stats screen', async () => {
    renderAppShell();

    const link = await screen.findByRole('link', { name: i18n.t('nav.stats') });
    expect(link).toHaveAttribute('href', '/stats');
  });

  it('should render the routed child content via the Outlet', async () => {
    renderAppShell('/search');

    expect(await screen.findByText('search page stub')).toBeInTheDocument();
  });

  it('should call logout and then navigate to /login when the logout button is clicked', async () => {
    const user = userEvent.setup();
    const router = renderAppShell();

    const logoutButton = await screen.findByRole('button', { name: i18n.t('nav.logout') });
    await user.click(logoutButton);

    await waitFor(() => expect(authMocks.logout).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });

  // RED — mobile bottom navigation bar (TV Time style, 5 tabs). AppShell must
  // render <BottomNav /> (src/components/BottomNav.tsx, new) alongside the
  // existing header nav, which becomes desktop-only (`hidden md:flex`) —
  // CSS visibility classes are not asserted here (not accessibility-relevant),
  // only that the bottom nav's own labelled landmark exists in the DOM. This
  // test fails until Green wires <BottomNav /> into AppShell and adds the
  // `nav.primary` i18n key to both locales. The header's own <nav> currently
  // has no aria-label, so it cannot collide with this name-scoped query.
  it('should render the mobile bottom navigation landmark', async () => {
    renderAppShell();

    expect(await screen.findByRole('navigation', { name: i18n.t('nav.primary') })).toBeInTheDocument();
  });

  // RED — PWA install visibility. Green wires <InstallButton /> into the
  // header of src/components/AppShell.tsx (next to the logout button).
  it('should render the InstallButton in the header when an install prompt is available', async () => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: true, promptInstall: vi.fn() });

    renderAppShell();

    expect(await screen.findByRole('button', { name: i18n.t('pwa.install') })).toBeInTheDocument();
  });

  it('should not render an install button when no install prompt is available', async () => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: false, promptInstall: vi.fn() });

    renderAppShell();
    await screen.findByText('Jane Doe'); // wait for the router to settle first

    expect(screen.queryByRole('button', { name: i18n.t('pwa.install') })).not.toBeInTheDocument();
  });
});
