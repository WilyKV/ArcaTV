import { useLocation } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

interface BottomNavTab {
  readonly href: string;
  readonly labelKey: string;
  readonly icon: JSX.Element;
}

function ShowsIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="3" y="5" width="18" height="12" rx="1" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

function MoviesIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M3 8h18M3 8l2-4h3l-2 4M8 8l2-4h3l-2 4M13 8l2-4h3l-2 4" />
      <rect x="3" y="8" width="18" height="12" rx="1" />
    </svg>
  );
}

function ExploreIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4.5-4.5" />
    </svg>
  );
}

function ProfileIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" />
    </svg>
  );
}

function MoreIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}

const TABS: readonly BottomNavTab[] = [
  { href: '/shows', labelKey: 'nav.shows', icon: <ShowsIcon /> },
  { href: '/movies', labelKey: 'nav.movies', icon: <MoviesIcon /> },
  { href: '/search', labelKey: 'nav.explore', icon: <ExploreIcon /> },
  { href: '/profile', labelKey: 'nav.profile', icon: <ProfileIcon /> },
  { href: '/more', labelKey: 'nav.more', icon: <MoreIcon /> },
];

/**
 * Mobile-only fixed bottom tab bar (TV Time style, 5 tabs). Hidden on
 * desktop (`md:hidden`) where the header nav takes over.
 */
export function BottomNav(): JSX.Element {
  const { t } = useTranslation();
  const location = useLocation();

  return (
    <nav
      aria-label={t('nav.primary')}
      className="fixed inset-x-0 bottom-0 z-40 flex md:hidden border-t border-slate-800 bg-slate-950/95"
    >
      {TABS.map((tab) => {
        const isActive = tab.href === location.pathname;
        return (
          <a
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? 'page' : undefined}
            className={`flex flex-1 flex-col items-center gap-1 py-2 text-xs ${
              isActive ? 'text-sky-400' : 'text-slate-400'
            }`}
          >
            {tab.icon}
            <span>{t(tab.labelKey)}</span>
          </a>
        );
      })}
    </nav>
  );
}
