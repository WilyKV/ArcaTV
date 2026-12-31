import { Link } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuth } from '../../context/AuthContext.js';
import { DeleteAccountSection } from './DeleteAccountSection.js';

const pageClass = 'mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-5 py-10 text-slate-100';
const linkClass = 'font-medium text-sky-300 underline underline-offset-4';

export function PrivacyPage(): JSX.Element {
  const { t } = useTranslation();
  return (
    <main className={pageClass}>
      <Link to="/" className={linkClass}>ArcaTV</Link>
      <h1 className="text-2xl font-bold">{t('privacy.title')}</h1>
      {(['account', 'history', 'sharing', 'providers', 'rights'] as const).map((topic) => (
        <section key={topic} className="space-y-2">
          <h2 className="text-lg font-semibold">{t(`privacy.${topic}.title`)}</h2>
          <p className="text-slate-300">{t(`privacy.${topic}.body`)}</p>
        </section>
      ))}
      <Link to="/supprimer-compte" className={linkClass}>{t('accountDeletion.title')}</Link>
      <section className="space-y-2 border-t border-slate-700 pt-4">
        <h2 className="text-lg font-semibold">{t('privacy.credits')}</h2>
        <a href="https://www.themoviedb.org/" className="inline-block" rel="noreferrer">
          <img src="/tmdb-blue-short.svg" alt="The Movie Database (TMDB)" width={96} height={13} />
        </a>
        <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        <p>{t('privacy.justwatch')}</p>
      </section>
    </main>
  );
}

export function AccountDeletionPage(): JSX.Element {
  const { t } = useTranslation();
  const { user, status } = useAuth();
  return (
    <main className={pageClass}>
      <Link to="/" className={linkClass}>ArcaTV</Link>
      <h1 className="text-2xl font-bold">{t('accountDeletion.title')}</h1>
      {user !== null ? <DeleteAccountSection userId={user.id} showTitle={false} /> : null}
      {status === 'unauthenticated' ? (
        <>
          <p>{t('accountDeletion.description')}</p>
          <Link to="/login" search={{ redirect: '/supprimer-compte' }} className={linkClass}>
            {t('accountDeletion.signIn')}
          </Link>
        </>
      ) : null}
      <Link to="/confidentialite" className={linkClass}>{t('privacy.title')}</Link>
    </main>
  );
}
