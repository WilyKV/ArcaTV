import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { CsvImportFlow } from './components/CsvImportFlow.js';

interface ServiceInfo {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly url?: string;
}

// Services whose "download your data" export is a Title/Date CSV our importer
// understands. Netflix is the cleanest; the others go through their privacy /
// GDPR data-request portals and produce a compatible viewing-history file.
const CSV_SERVICES: readonly ServiceInfo[] = [
  { id: 'netflix', name: 'Netflix', icon: '🅽', url: 'https://www.netflix.com/viewingactivity' },
  { id: 'prime', name: 'Prime Video', icon: '📦', url: 'https://www.amazon.com/gp/privacycentral/dsar/preview.html' },
  { id: 'disney', name: 'Disney+', icon: '🏰', url: 'https://privacy.thewaltdisneycompany.com/en/for-parents/manage-your-data/' },
  { id: 'max', name: 'Max', icon: '🎬' },
  { id: 'apple', name: 'Apple TV', icon: '', url: 'https://privacy.apple.com/' },
];

// Account-connect integrations that need OAuth — shown with instructions and a
// "soon" badge until the connection flow ships.
const AUTO_SERVICES: readonly ServiceInfo[] = [
  { id: 'trakt', name: 'Trakt', icon: '🎟️', url: 'https://trakt.tv' },
  { id: 'plex', name: 'Plex', icon: '⧉', url: 'https://plex.tv' },
];

function ServiceInstructions({ service, soon = false }: { readonly service: ServiceInfo; readonly soon?: boolean }): JSX.Element {
  const { t } = useTranslation();
  return (
    <details className="group rounded-lg border border-slate-800 bg-slate-900/40 p-3 open:bg-slate-900/70">
      <summary className="flex cursor-pointer list-none items-center gap-3">
        <span aria-hidden="true" className="text-lg">{service.icon}</span>
        <span className="flex-1 font-medium text-slate-100">{service.name}</span>
        {soon && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-300">
            {t('connections.soon')}
          </span>
        )}
        <span className="text-slate-500 transition-transform group-open:rotate-90" aria-hidden="true">▸</span>
      </summary>
      <p className="mt-3 whitespace-pre-line text-sm text-slate-300">{t(`connections.services.${service.id}.how`)}</p>
      {service.url !== undefined && (
        <a
          href={service.url}
          target="_blank"
          rel="noreferrer noopener"
          className="mt-3 inline-block text-sm font-medium text-sky-400 hover:text-sky-300"
        >
          {t('connections.openService', { name: service.name })} ↗
        </a>
      )}
    </details>
  );
}

/**
 * "Connexions" — the space where users bring their viewing history from other
 * services into ArcaTV. Today: a working CSV importer (Netflix and the other
 * export-your-data services) that resolves titles and adds them to the library.
 * Coming next: one-click account sync for Trakt and Plex.
 */
export function ConnectionsPage(): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-2 rounded-2xl border border-slate-800 bg-gradient-to-br from-sky-950/60 to-slate-900 p-6">
        <h1 className="text-2xl font-bold text-slate-100">{t('connections.title')}</h1>
        <p className="text-sm text-slate-300">{t('connections.intro')}</p>
      </header>

      {/* Working now: CSV import */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-slate-100">{t('connections.import.title')}</h2>
          <p className="text-sm text-slate-400">{t('connections.import.subtitle')}</p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <CsvImportFlow />
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('connections.import.howto')}</p>
          {CSV_SERVICES.map((service) => (
            <ServiceInstructions key={service.id} service={service} />
          ))}
        </div>
      </section>

      {/* Coming next: account sync */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-slate-100">{t('connections.auto.title')}</h2>
          <p className="text-sm text-slate-400">{t('connections.auto.subtitle')}</p>
        </div>
        <div className="flex flex-col gap-2">
          {AUTO_SERVICES.map((service) => (
            <ServiceInstructions key={service.id} service={service} soon />
          ))}
        </div>
      </section>

      <p className="rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-xs text-slate-500">
        {t('connections.privacy')}
      </p>
    </div>
  );
}
