import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Logo } from './ui/Logo.js';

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
      <div aria-hidden="true" className="motion-safe:animate-pulse rounded-3xl shadow-2xl shadow-sky-500/20">
        <Logo size={72} />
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
