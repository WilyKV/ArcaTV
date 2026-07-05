import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { useHealth } from '../hooks/use-health.js';

export function HomePage(): JSX.Element {
  const { t } = useTranslation();
  const health = useHealth();

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-slate-950 px-6 text-center text-slate-100">
      <h1 className="text-3xl font-semibold tracking-tight">{t('home.title')}</h1>
      <p className="max-w-prose text-slate-400">{t('home.subtitle')}</p>

      <div
        className="mt-6 rounded-lg border border-slate-800 bg-slate-900 px-4 py-3 text-sm"
        role="status"
        aria-live="polite"
      >
        <span className="font-medium text-slate-300">{t('home.status')} : </span>
        {health.isPending && <span>{t('health.loading')}</span>}
        {health.isError && <span className="text-red-400">{t('health.error')}</span>}
        {health.isSuccess && <span className="text-emerald-400">{t('health.ok')}</span>}
      </div>
    </main>
  );
}
