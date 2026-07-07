import { Outlet, createRootRouteWithContext, createRoute, createRouter, redirect } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

export interface RouterAuthContext {
  readonly status: 'authenticated' | 'unauthenticated';
}

interface RouterContext {
  readonly auth: RouterAuthContext;
}

interface LoginSearch {
  readonly redirect?: string;
}

function AppShell(): JSX.Element {
  const { t } = useTranslation();
  return (
    <div>
      <header>{t('app.name')}</header>
      <Outlet />
    </div>
  );
}

function LibraryPage(): JSX.Element {
  const { t } = useTranslation();
  return <div>{t('library.title')}</div>;
}

function LoginPage(): JSX.Element {
  const { t } = useTranslation();
  return <div>{t('login.title')}</div>;
}

function RegisterPage(): JSX.Element {
  const { t } = useTranslation();
  return <div>{t('register.title')}</div>;
}

function parseLoginSearch(search: Record<string, unknown>): LoginSearch {
  const redirectParam = search['redirect'];
  return typeof redirectParam === 'string' ? { redirect: redirectParam } : {};
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => <Outlet />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/library' });
  },
});

const protectedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'protected',
  component: AppShell,
  beforeLoad: ({ context, location }) => {
    if (context.auth.status !== 'authenticated') {
      throw redirect({ to: '/login', search: { redirect: location.href } });
    }
  },
});

const libraryRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/library',
  component: LibraryPage,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: parseLoginSearch,
  beforeLoad: ({ context }) => {
    if (context.auth.status === 'authenticated') {
      throw redirect({ to: '/library' });
    }
  },
  component: LoginPage,
});

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register',
  beforeLoad: ({ context }) => {
    if (context.auth.status === 'authenticated') {
      throw redirect({ to: '/library' });
    }
  },
  component: RegisterPage,
});

export const routeTree = rootRoute.addChildren([
  indexRoute,
  protectedRoute.addChildren([libraryRoute]),
  loginRoute,
  registerRoute,
]);

export const router = createRouter({
  routeTree,
  context: { auth: { status: 'unauthenticated' } },
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
