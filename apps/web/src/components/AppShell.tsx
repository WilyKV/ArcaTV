import { Outlet, useNavigate } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuth } from '../context/AuthContext.js';
import { InstallButton } from '../features/pwa/InstallButton.js';
import { BottomNav } from './BottomNav.js';
import { Logo } from './ui/Logo.js';

/**
 * Protected-area layout: header (current user + logout, desktop-only) and
 * mobile bottom tab bar, with the routed screen rendered through `Outlet`.
 * Shared by every route nested under the app's authenticated section.
 */
export function AppShell(): JSX.Element {
  const { t } = useTranslation();
  const auth = useAuth();
  const navigate = useNavigate();

  async function handleLogout(): Promise<void> {
    await auth.logout();
    await navigate({ to: '/login' });
  }

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
        <div className="flex items-center gap-6">
          <Logo showWordmark />
          <nav className="hidden md:flex items-center gap-4 text-sm">
            <a href="/home" className="text-slate-300 hover:text-white">
              {t('nav.home')}
            </a>
            <a href="/library" className="text-slate-300 hover:text-white">
              {t('nav.media')}
            </a>
            <a href="/favorites" className="text-slate-300 hover:text-white">
              {t('nav.favorites')}
            </a>
            <a href="/lists" className="text-slate-300 hover:text-white">
              {t('nav.lists')}
            </a>
            <a href="/import" className="text-slate-300 hover:text-white">
              {t('nav.import')}
            </a>
            <a href="/stats" className="text-slate-300 hover:text-white">
              {t('nav.stats')}
            </a>
            <a href="/calendar" className="text-slate-300 hover:text-white">
              {t('nav.calendar')}
            </a>
            <a href="/blind-test" className="text-slate-300 hover:text-white">
              {t('nav.blindTest')}
            </a>
          </nav>
        </div>
        <div className="flex items-center gap-4 text-sm">
          {auth.user !== null && <span className="text-slate-400">{auth.user.displayName}</span>}
          <InstallButton />
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            {t('nav.logout')}
          </button>
        </div>
      </header>
      <main className="px-6 py-8 pb-24 md:pb-8">
        <Outlet />
      </main>
      <BottomNav />
    </div>
  );
}
