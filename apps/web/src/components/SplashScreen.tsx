import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

/** The ArcaTV logo (matches public/icons/favicon.svg), inlined for the splash. */
function Logo(): JSX.Element {
  return (
    <svg viewBox="0 0 96 96" width="72" height="72" role="img" aria-label="ArcaTV">
      <defs>
        <linearGradient id="splash-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#38BDF8" />
          <stop offset="1" stopColor="#0369A1" />
        </linearGradient>
      </defs>
      <rect width="96" height="96" rx="22" fill="url(#splash-bg)" />
      <path d="M48 20 L27 76" fill="none" stroke="#F8FAFC" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M48 20 L69 76" fill="none" stroke="#F8FAFC" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M40 38 L40 68 L67 53 Z" fill="#F59E0B" stroke="#F8FAFC" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Full-screen branded loading screen shown while the app boots (auth bootstrap).
 * Mirrors the pre-mount splash baked into index.html so the transition from
 * "page loading" to "app booting" is seamless.
 */
export function SplashScreen(): JSX.Element {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 flex flex-col items-center justify-center gap-6 bg-slate-950 text-slate-100"
    >
      <div className="motion-safe:animate-pulse rounded-3xl shadow-2xl shadow-sky-500/20">
        <Logo />
      </div>
      <div className="flex flex-col items-center gap-3">
        <span className="text-xl font-semibold tracking-wide">ArcaTV</span>
        <span className="h-1.5 w-40 overflow-hidden rounded-full bg-slate-800">
          <span className="block h-full w-1/2 rounded-full bg-sky-500 motion-safe:animate-[splash-slide_1.1s_ease-in-out_infinite]" />
        </span>
        <span className="text-sm text-slate-400">{t('app.loading')}</span>
      </div>
    </div>
  );
}
