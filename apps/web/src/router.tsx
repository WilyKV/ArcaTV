import { Outlet, createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent, redirect } from '@tanstack/react-router';

import { AppShell } from './components/AppShell.js';
import { parseChallenge, type ChallengeSearch } from './features/blindtest/blindtest-share.js';
import { CalendarPage } from './features/calendar/CalendarPage.js';
import { LoginPage } from './features/auth/LoginPage.js';
import { RegisterPage } from './features/auth/RegisterPage.js';
import { HomePage } from './features/home/HomePage.js';
import { PublicLandingPage } from './features/landing/PublicLandingPage.js';
import { CatalogPage, MediaLibraryPage } from './features/library/MediaLibraryPage.js';
import { ListDetailPage } from './features/lists/ListDetailPage.js';
import { ListsPage } from './features/lists/ListsPage.js';
import { MovieFichePage } from './features/media/MovieFichePage.js';
import { ShowFichePage } from './features/media/ShowFichePage.js';
import { MorePage } from './features/more/MorePage.js';
import { AssistantConsentPage } from './features/settings/AssistantConsentPage.js';
import { SettingsPage } from './features/settings/SettingsPage.js';
import { invitationTokenSchema, marathonShareIdSchema, type CatalogSearchType } from '@arcatv/shared';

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
  return typeof redirectParam === 'string' && redirectParam.startsWith('/')
    && !redirectParam.startsWith('//') && !/[\\\r\n\t]/u.test(redirectParam)
    ? { redirect: redirectParam }
    : {};
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => <Outlet />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: ({ context }) => {
    if (context.auth.status === 'authenticated') redirect({ to: '/profile', throw: true });
  },
  component: PublicLandingPage,
});

const protectedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'protected',
  component: AppShell,
  beforeLoad: ({ context, location }) => {
    if (context.auth.status !== 'authenticated') {
      redirect({ to: '/login', search: { redirect: location.href }, throw: true });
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
  validateSearch: (search: Record<string, unknown>): { view?: 'favorites' } =>
    search['view'] === 'favorites' ? { view: 'favorites' } : {},
  component: () => {
    const { view } = libraryRoute.useSearch();
    const navigate = libraryRoute.useNavigate();
    return (
      <MediaLibraryPage
        favorites={view === 'favorites'}
        onChangeView={(favorites) => void navigate({ search: favorites ? { view: 'favorites' } : {} })}
      />
    );
  },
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
    return <CatalogPage initialQuery={q} initialType={type} />;
  },
});

const favoritesRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/favorites',
  beforeLoad: () => {
    redirect({ to: '/library', search: { view: 'favorites' }, replace: true, throw: true });
  },
});

const listsRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/lists',
  component: ListsPage,
});

const importRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/import',
  component: lazyRouteComponent(() => import('./features/import/ImportPage.js'), 'ImportPage'),
});

const connectionsRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/connexions',
  component: lazyRouteComponent(() => import('./features/connections/ConnectionsPage.js'), 'ConnectionsPage'),
});

const statsRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/stats',
  component: lazyRouteComponent(() => import('./features/stats/StatsPage.js'), 'StatsPage'),
});

const calendarRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/calendar',
  component: CalendarPage,
});

function parseBlindTestSearch(search: Record<string, unknown>): ChallengeSearch {
  const result: Record<string, string> = {};
  for (const key of ['seed', 'media', 'shows', 'movies', 'modes', 'answer', 'diff', 'timer', 'rating', 'sd', 'p', 'sc'] as const) {
    const raw = search[key];
    if (typeof raw === 'string' && raw.length > 0) result[key] = raw;
  }
  return result;
}

const BlindTestRoutePage = lazyRouteComponent(() => import('./features/blindtest/BlindTestPage.js'), 'BlindTestPage');

const blindTestRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/blind-test',
  validateSearch: parseBlindTestSearch,
  component: () => {
    const search = blindTestRoute.useSearch();
    return <BlindTestRoutePage challenge={parseChallenge(search)} />;
  },
});

const profileRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/profile',
  component: lazyRouteComponent(() => import('./features/profile/ProfilePage.js'), 'ProfilePage'),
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
  component: () => <MediaLibraryPage initialMediaType="show" />,
});

const moviesRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/movies',
  component: () => <MediaLibraryPage initialMediaType="movie" />,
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

const assistantConsentRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/assistant/autoriser/$requestId',
  component: () => {
    const { requestId } = assistantConsentRoute.useParams();
    return <AssistantConsentPage key={requestId} requestId={requestId} />;
  },
});

const adminRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: '/admin',
  component: lazyRouteComponent(() => import('./features/admin/AdminPage.js'), 'AdminPage'),
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: parseLoginSearch,
  beforeLoad: ({ context, search }) => {
    if (context.auth.status === 'authenticated') {
      if (search.redirect !== undefined && /^\/assistant\/autoriser\/[A-Za-z0-9_-]{43}$/.test(search.redirect)) {
        redirect({ href: search.redirect, throw: true });
      }
      if (search.redirect?.startsWith('/marathon/') && marathonShareIdSchema.safeParse(search.redirect.slice('/marathon/'.length)).success) {
        redirect({ href: search.redirect, throw: true });
      }
      redirect({ to: search.redirect === '/supprimer-compte' ? '/supprimer-compte' : '/library', throw: true });
    }
  },
  component: LoginPage,
});

const sharedMarathonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/marathon/$shareId',
  component: lazyRouteComponent(() => import('./features/lists/SharedMarathonPage.js'), 'SharedMarathonPage'),
});

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register',
  validateSearch: (query: Record<string, unknown>): { invitation?: string } => {
    const invitation = invitationTokenSchema.safeParse(query['invitation']);
    return invitation.success ? { invitation: invitation.data } : {};
  },
  beforeLoad: ({ context }) => {
    if (context.auth.status === 'authenticated') {
      redirect({ to: '/library', throw: true });
    }
  },
  component: () => <RegisterPage invitation={registerRoute.useSearch().invitation} />,
});

const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/confidentialite',
  component: lazyRouteComponent(() => import('./features/settings/PrivacyPage.js'), 'PrivacyPage'),
});

const accountDeletionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/supprimer-compte',
  component: lazyRouteComponent(() => import('./features/settings/PrivacyPage.js'), 'AccountDeletionPage'),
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
    blindTestRoute,
    profileRoute,
    listDetailRoute,
    showFicheRoute,
    movieFicheRoute,
    showsRoute,
    moviesRoute,
    moreRoute,
    settingsRoute,
    assistantConsentRoute,
    adminRoute,
  ]),
  loginRoute,
  sharedMarathonRoute,
  registerRoute,
  privacyRoute,
  accountDeletionRoute,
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
