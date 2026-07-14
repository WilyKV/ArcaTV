import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/ui/Button.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Logo } from '../../components/ui/Logo.js';
import { joinWaitlist } from '../../lib/api/endpoints/waitlist.api.js';
import { BackupSection } from '../settings/BackupSection.js';

function WaitlistForm(): JSX.Element {
  const { t, i18n } = useTranslation();
  const [email, setEmail] = useState('');
  const mutation = useMutation({
    mutationFn: () => joinWaitlist(email, i18n.language),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (email.trim().length > 0) mutation.mutate();
  }

  if (mutation.isSuccess) {
    return (
      <p role="status" className="text-sm font-medium text-emerald-400">
        {t('home.welcome.cloud.success')}
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder={t('home.welcome.cloud.emailPlaceholder')}
          aria-label={t('home.welcome.cloud.emailPlaceholder')}
          className="min-w-[10rem] flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        />
        <button
          type="submit"
          disabled={mutation.isPending}
          className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {t('home.welcome.cloud.submit')}
        </button>
      </div>
      {mutation.isError && <ErrorBanner message={t('home.welcome.cloud.error')} />}
    </form>
  );
}

/**
 * First-connection welcome — also the general "accueil" and empty-state. Explains
 * ArcaTV's purpose, how on-device storage works, teases the cloud (with a
 * waiting-list e-mail capture), points to import, and surfaces backup/restore.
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

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-5">
          <div className="mb-2 text-2xl" aria-hidden="true">
            🗄️
          </div>
          <h2 className="font-semibold text-slate-100">{t('home.welcome.local.title')}</h2>
          <p className="mt-1 text-sm text-slate-400">{t('home.welcome.local.body')}</p>
        </section>

        <section className="rounded-xl border border-amber-900/60 bg-amber-950/20 p-5">
          <div className="mb-2 text-2xl" aria-hidden="true">
            ☁️
          </div>
          <h2 className="font-semibold text-slate-100">{t('home.welcome.cloud.title')}</h2>
          <p className="mb-3 mt-1 text-sm text-slate-400">{t('home.welcome.cloud.body')}</p>
          <WaitlistForm />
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
