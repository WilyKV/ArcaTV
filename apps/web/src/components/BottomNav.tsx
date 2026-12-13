import { useLocation } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

interface BottomNavTab {
  readonly href: string;
  readonly labelKey: string;
  readonly icon: JSX.Element;
}

function MediaIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M10 8.5v4l3.5-2z" fill="currentColor" stroke="none" />
      <path d="M7 21h10" />
    </svg>
  );
}

function FavoritesIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 20s-7-4.4-9.2-8.2C1.3 9 2.4 5.6 5.6 5.1 7.6 4.8 9.3 6 12 8.3 14.7 6 16.4 4.8 18.4 5.1c3.2.5 4.3 3.9 2.8 6.7C19 15.6 12 20 12 20z" />
    </svg>
  );
}

function CalendarIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M3 9h18M8 2v4M16 2v4" />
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
  { href: '/library', labelKey: 'nav.media', icon: <MediaIcon /> },
  { href: '/favorites', labelKey: 'nav.favorites', icon: <FavoritesIcon /> },
  { href: '/calendar', labelKey: 'nav.calendar', icon: <CalendarIcon /> },
  { href: '/profile', labelKey: 'nav.profile', icon: <ProfileIcon /> },
  { href: '/more', labelKey: 'nav.more', icon: <MoreIcon /> },
];

/**
 * Mobile-only fixed bottom tab bar (5 tabs). The former Séries / Films /
 * Explorer tabs are unified into a single "Médiathèque" tab (/library).
 * Hidden on desktop (`md:hidden`) where the header nav takes over.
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
