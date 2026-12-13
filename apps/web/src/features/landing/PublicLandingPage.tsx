import { Link } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Logo } from '../../components/ui/Logo.js';
import { projectContactUrl, projectSourceUrl } from '../../lib/project-links.js';

import { PublicLibraryPreview } from './PublicLibraryPreview.js';

const linkStyle = 'underline decoration-slate-500 underline-offset-4 hover:text-sky-200';

export function PublicLandingPage(): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100">
      <header className="mx-auto max-w-6xl px-5 py-5 sm:px-8">
        <Logo size={36} showWordmark />
      </header>

      <main className="mx-auto max-w-6xl px-5 pt-9 pb-14 sm:px-8 sm:pt-14">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:gap-12">
          <section aria-labelledby="landing-title" className="space-y-5">
            <p className="text-sm font-semibold text-sky-300">{t('landing.privateLabel')}</p>
            <h1 id="landing-title" className="max-w-[18ch] text-4xl font-bold tracking-tight sm:text-5xl">
              {t('landing.title')}
            </h1>
            <p className="max-w-lg text-base leading-relaxed text-slate-300 sm:text-lg">{t('landing.description')}</p>
            <p className="max-w-lg text-sm leading-relaxed text-slate-400">{t('landing.access')}</p>
            {projectSourceUrl !== undefined && (
              <a href={projectSourceUrl} rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-sky-300 px-4 font-semibold text-slate-950 hover:bg-sky-200">
                {t('landing.source')}
              </a>
            )}
          </section>

          <PublicLibraryPreview />
        </div>

        <section aria-labelledby="landing-code" className="mt-12 border-t border-slate-800 pt-6 sm:mt-16">
          <h2 id="landing-code" className="text-base font-semibold">{t('landing.licenseTitle')}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">{t('landing.licenseDescription')}</p>
          {projectContactUrl !== undefined && (
            <a href={projectContactUrl} rel="noreferrer" className={`mt-4 inline-flex min-h-11 items-center text-sm text-sky-300 ${linkStyle}`}>
              {t('landing.contact')}
            </a>
          )}
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-3 border-t border-slate-800 px-5 py-5 text-sm text-slate-400 sm:px-8">
        <Link to="/confidentialite" className={linkStyle}>{t('privacy.title')}</Link>
        <a href="https://spdx.org/licenses/AGPL-3.0-only.html" rel="noreferrer" className={linkStyle}>
          GNU AGPL 3.0
        </a>
        <a href="/third-party-licenses.txt" className={linkStyle}>{t('landing.thirdPartyLicenses')}</a>
        <Link to="/login" className={`sm:ml-auto ${linkStyle}`}>{t('landing.signIn')}</Link>
      </footer>
    </div>
  );
}
