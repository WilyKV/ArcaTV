import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { CsvImportFlow } from './components/CsvImportFlow.js';

interface ServiceInfo {
  readonly id: string;
  readonly name: string;
  readonly url?: string;
}

const SERVICES: readonly ServiceInfo[] = [
  { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com/viewingactivity' },
  { id: 'prime', name: 'Prime Video', url: 'https://www.amazon.fr/hz/privacy-central/data-requests/preview.html' },
  { id: 'canal', name: 'CANAL+', url: 'https://www.canalplus.com/confidentiality' },
  { id: 'ocs', name: 'CINÉ+ OCS', url: 'https://www.canalplus.com/redirection/abonnes-ocs/' },
  { id: 'other', name: '' },
];

function ServiceInstructions({ service }: { readonly service: ServiceInfo }): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3">
      <p className="whitespace-pre-line text-sm text-slate-300">{t(`connections.services.${service.id}.how`)}</p>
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
    </div>
  );
}

export function ConnectionsPage(): JSX.Element {
  const { t } = useTranslation();
  const [serviceId, setServiceId] = useState('netflix');
  const service = SERVICES.find(({ id }) => id === serviceId) ?? SERVICES[0];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-2 rounded-2xl border border-slate-800 bg-gradient-to-br from-sky-950/60 to-slate-900 p-6">
        <h1 className="text-2xl font-bold text-slate-100">{t('connections.title')}</h1>
        <p className="text-sm text-slate-300">{t('connections.intro')}</p>
      </header>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-slate-100">{t('connections.import.title')}</h2>
          <p className="text-sm text-slate-400">{t('connections.import.subtitle')}</p>
        </div>

        <label className="flex flex-col gap-2 text-sm text-slate-200">
          {t('connections.import.provider')}
          <select value={serviceId} onChange={(event) => setServiceId(event.target.value)}
            className="rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100">
            {SERVICES.map(({ id, name }) => <option key={id} value={id}>{name || t('connections.import.other')}</option>)}
          </select>
        </label>
        {service !== undefined && (
          <>
            <ServiceInstructions service={service} />
            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
              <CsvImportFlow key={service.id} format={service.id === 'netflix' ? 'netflix' : 'generic'} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
