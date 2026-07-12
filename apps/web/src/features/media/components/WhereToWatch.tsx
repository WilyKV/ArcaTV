import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { WatchProvider, WatchProvidersResponse } from '@bingelog/shared';

import { Spinner } from '../../../components/ui/Spinner.js';
import { posterUrl } from '../../../lib/media/poster.js';

export interface WhereToWatchProps {
  readonly data: WatchProvidersResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

function ProviderList({ providers }: { readonly providers: readonly WatchProvider[] }): JSX.Element {
  return (
    <div role="list" className="flex flex-wrap gap-3">
      {providers.map((provider) => (
        <div key={provider.providerId} role="listitem" className="flex items-center gap-2 text-sm text-slate-200">
          {provider.logoPath !== null && (
            <img src={posterUrl(provider.logoPath, 'w92') ?? undefined} alt={provider.name} className="h-8 w-8 rounded" />
          )}
          <span>{provider.name}</span>
        </div>
      ))}
    </div>
  );
}

function ProviderGroup({
  labelKey,
  providers,
}: {
  readonly labelKey: string;
  readonly providers: readonly WatchProvider[];
}): JSX.Element | null {
  const { t } = useTranslation();

  if (providers.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium uppercase text-slate-400">{t(labelKey)}</span>
      <ProviderList providers={providers} />
    </div>
  );
}

export function WhereToWatch({ data, isPending, isError }: WhereToWatchProps): JSX.Element | null {
  const { t } = useTranslation();

  if (isError) {
    return null;
  }

  if (isPending) {
    return <Spinner />;
  }

  if (data === undefined) {
    return null;
  }

  const hasProviders = data.flatrate.length > 0 || data.rent.length > 0 || data.buy.length > 0;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-slate-100">{t('media.whereToWatch.title')}</h2>
      {hasProviders ? (
        <div className="flex flex-col gap-3">
          <ProviderGroup labelKey="media.whereToWatch.flatrate" providers={data.flatrate} />
          <ProviderGroup labelKey="media.whereToWatch.rent" providers={data.rent} />
          <ProviderGroup labelKey="media.whereToWatch.buy" providers={data.buy} />
        </div>
      ) : (
        <p className="text-sm text-slate-400">{t('media.whereToWatch.unavailable')}</p>
      )}
    </section>
  );
}
