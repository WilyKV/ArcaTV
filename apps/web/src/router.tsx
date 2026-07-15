import { Outlet, createRootRouteWithContext, createRoute, createRouter, redirect } from '@tanstack/react-router';

import { AppShell } from './components/AppShell.js';
import { CalendarPage } from './features/calendar/CalendarPage.js';
import { LoginPage } from './features/auth/LoginPage.js';
import { RegisterPage } from './features/auth/RegisterPage.js';
import { FavoritesPage } from './features/favorites/FavoritesPage.js';
import { HomePage } from './features/home/HomePage.js';
import { ImportPage } from './features/import/ImportPage.js';
import { ConnectionsPage } from './features/connections/ConnectionsPage.js';
import { LibraryPage } from './features/library/LibraryPage.js';
import { ListDetailPage } from './features/lists/ListDetailPage.js';
import { ListsPage } from './features/lists/ListsPage.js';
import { MovieFichePage } from './features/media/MovieFichePage.js';
import { ShowFichePage } from './features/media/ShowFichePage.js';
import { MorePage } from './features/more/MorePage.js';
import { SettingsPage } from './features/settings/SettingsPage.js';
import { AdminPage } from './features/admin/AdminPage.js';
import { ProfilePage } from './features/profile/ProfilePage.js';
import { SearchPage } from './features/search/SearchPage.js';
import type { CatalogSearchType } from '@arcatv/shared';
import { StatsPage } from './features/stats/StatsPage.js';

export interface RouterAuthContext {
  readonly status: 'authenticated' | 'unauthenticated';
}

interface RouterContext {
  readonly auth: RouterAuthContext;
}

interface LoginSearch {
  readonly redirect?: string;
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
    throw redirect({ to: '/profile' });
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

const homeRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/home',
  component: HomePage,
});

const libraryRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/library',
  component: LibraryPage,
});

interface CatalogSearchParams {
  readonly q?: string;
  readonly type?: CatalogSearchType;
}

function parseCatalogSearch(search: Record<string, unknown>): CatalogSearchParams {
  const rawQ = search['q'];
  const q = typeof rawQ === 'string' && rawQ.length > 0 ? rawQ : undefined;
  const rawType = search['type'];
  const type = rawType === 'show' || rawType === 'movie' || rawType === 'all' ? rawType : undefined;
  return { ...(q !== undefined ? { q } : {}), ...(type !== undefined ? { type } : {}) };
}

const searchRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/search',
  validateSearch: parseCatalogSearch,
  component: () => {
    const { q, type } = searchRoute.useSearch();
    return <SearchPage initialQuery={q} initialType={type} />;
  },
});

const favoritesRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/favorites',
  component: FavoritesPage,
});

const listsRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/lists',
  component: ListsPage,
});

const importRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/import',
  component: ImportPage,
});

const connectionsRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/connexions',
  component: ConnectionsPage,
});

const statsRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/stats',
  component: StatsPage,
});

const calendarRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/calendar',
  component: CalendarPage,
});

const profileRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/profile',
  component: ProfilePage,
});

const listDetailRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/lists/$listId',
  component: ListDetailPage,
});

const showFicheRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/shows/$tmdbId',
  component: ShowFichePage,
});

const movieFicheRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/movies/$tmdbId',
  component: MovieFichePage,
});

const showsRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/shows',
  component: () => <LibraryPage initialMediaType="show" />,
});

const moviesRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/movies',
  component: () => <LibraryPage initialMediaType="movie" />,
});

const moreRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/more',
  component: MorePage,
});

const settingsRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/settings',
  component: SettingsPage,
});

const adminRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin',
  component: AdminPage,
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
  protectedRoute.addChildren([
    homeRoute,
    libraryRoute,
    searchRoute,
    favoritesRoute,
    listsRoute,
    importRoute,
    connectionsRoute,
    statsRoute,
    calendarRoute,
    profileRoute,
    listDetailRoute,
    showFicheRoute,
    movieFicheRoute,
    showsRoute,
    moviesRoute,
    moreRoute,
    settingsRoute,
    adminRoute,
  ]),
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
