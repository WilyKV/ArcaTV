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

function SearchIcon(): JSX.Element {
  return (
    <span className="-mt-5 flex h-[42px] w-[42px] items-center justify-center rounded-full bg-sky-400 text-slate-950 shadow-lg shadow-sky-500/25 ring-4 ring-slate-950 group-aria-[current=page]:bg-sky-200">
      <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="2.3" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="7" />
        <path d="m16 16 5 5" strokeLinecap="round" />
      </svg>
    </span>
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
  { href: '/calendar', labelKey: 'nav.calendar', icon: <CalendarIcon /> },
  { href: '/search', labelKey: 'nav.search', icon: <SearchIcon /> },
  { href: '/profile', labelKey: 'nav.profile', icon: <ProfileIcon /> },
  { href: '/more', labelKey: 'nav.more', icon: <MoreIcon /> },
];

/**
 * Five mobile destinations with catalog search in the center.
 * Hidden on desktop (`md:hidden`) where the header nav takes over.
 */
export function BottomNav(): JSX.Element {
  const { t } = useTranslation();
  const location = useLocation();

  return (
    <nav
      aria-label={t('nav.primary')}
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 pb-[env(safe-area-inset-bottom)] md:hidden border-t border-slate-800 bg-slate-950/95"
    >
      {TABS.map((tab) => {
        const isActive = tab.href === location.pathname;
        return (
          <a
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? 'page' : undefined}
            className={`group flex flex-col items-center gap-1 py-2 text-[10px] min-[380px]:text-[11px] sm:text-xs ${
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
