import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui/Button.js';
import { Logo } from '../../components/ui/Logo.js';
import { BackupSection } from '../settings/BackupSection.js';

/**
 * Welcome and empty state with local storage, imports and backups.
 * When `onDismiss` is provided a "Commencer" button lets the user leave it
 * (first-visit flow); without it the panel simply serves as the home content.
 */
export function WelcomePanel({ onDismiss }: { readonly onDismiss?: () => void }): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <section className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-b from-sky-950/40 to-slate-950 p-8">
        <div className="flex flex-col items-start gap-4">
          <Logo size={44} />
          <span className="text-xs font-bold uppercase tracking-[0.16em] text-sky-400">{t('home.welcome.eyebrow')}</span>
          <h1 className="max-w-[18ch] text-3xl font-extrabold leading-tight tracking-tight text-slate-50">
            {t('home.welcome.title')}
          </h1>
          <p className="max-w-[56ch] text-slate-300">{t('home.welcome.subtitle')}</p>
          <div className="flex flex-wrap gap-3">
            <a
              href="/import"
              className="rounded-lg bg-gradient-to-b from-sky-500 to-sky-700 px-4 py-2 text-sm font-semibold text-white"
            >
              {t('home.welcome.ctaImport')}
            </a>
            <a href="/search" className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-100">
              {t('home.welcome.ctaExplore')}
            </a>
          </div>
          <span className="text-sm font-medium text-emerald-400">● {t('home.welcome.freeTag')}</span>
        </div>
      </section>

      <div className="grid gap-4">
        <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
          <div className="mb-2 text-2xl" aria-hidden="true">
            🗄️
          </div>
          <h2 className="font-semibold text-slate-100">{t('home.welcome.local.title')}</h2>
          <p className="mt-1 text-sm text-slate-400">{t('home.welcome.local.body')}</p>
        </section>

      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
        <div className="mb-2 text-2xl" aria-hidden="true">
          ⬇️
        </div>
        <h2 className="font-semibold text-slate-100">{t('home.welcome.import.title')}</h2>
        <p className="mt-1 text-sm text-slate-400">{t('home.welcome.import.body')}</p>
        <a href="/import" className="mt-3 inline-block text-sm font-semibold text-sky-400 hover:text-sky-300">
          {t('home.welcome.import.cta')} →
        </a>
      </section>

      <BackupSection />

      {onDismiss !== undefined && (
        <div className="flex justify-end">
          <Button type="button" onClick={onDismiss}>
            {t('home.welcome.start')}
          </Button>
        </div>
      )}
    </div>
  );
}
