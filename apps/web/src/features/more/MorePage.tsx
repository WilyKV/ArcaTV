import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuth } from '../../context/AuthContext.js';
import { projectSourceUrl } from '../../lib/project-links.js';
import { InstallButton } from '../pwa/InstallButton.js';

interface MoreLink {
  readonly href: string;
  readonly labelKey: string;
}

const MORE_LINKS: readonly MoreLink[] = [
  { href: '/library', labelKey: 'nav.library' },
  { href: '/favorites', labelKey: 'nav.favorites' },
  { href: '/lists', labelKey: 'nav.lists' },
  { href: '/import', labelKey: 'nav.import' },
  { href: '/connexions', labelKey: 'nav.connections' },
  { href: '/stats', labelKey: 'nav.stats' },
  { href: '/calendar', labelKey: 'nav.calendar' },
  { href: '/blind-test', labelKey: 'nav.blindTest' },
  { href: '/profile', labelKey: 'nav.profile' },
  { href: '/settings', labelKey: 'nav.settings' },
];

/**
 * "More" tab page (5th bottom-nav tab): lists the secondary protected
 * pages that don't get their own bottom-nav slot.
 */
export function MorePage(): JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const links = user?.isAdmin === true ? [...MORE_LINKS, { href: '/admin', labelKey: 'nav.admin' }] : MORE_LINKS;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold text-slate-100">{t('more.title')}</h1>
      <nav className="flex flex-col gap-2">
        {links.map((link) => (
          <a key={link.href} href={link.href} className="rounded-md border border-slate-800 px-4 py-3 text-slate-200 hover:bg-slate-900">
            {t(link.labelKey)}
          </a>
        ))}
      </nav>
      {projectSourceUrl !== undefined && (
        <a href={projectSourceUrl} rel="noreferrer" className="w-fit rounded-md border border-slate-800 px-4 py-3 text-slate-200 hover:bg-slate-900">
          {t('landing.source')}
        </a>
      )}
      <InstallButton />
    </div>
  );
}
