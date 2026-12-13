import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { WatchProvider, WatchProvidersResponse } from '@arcatv/shared';

import { Spinner } from '../../../components/ui/Spinner.js';
import { posterUrl } from '../../../lib/media/poster.js';

export interface WhereToWatchProps {
  readonly data: WatchProvidersResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

/**
 * TMDB returns each category ordered by popularity (display priority), so the
 * first few are the best-known services. Show only those by default and let the
 * user expand to the full list — a category can otherwise list a dozen niche
 * providers.
 */
const VISIBLE_PROVIDER_LIMIT = 3;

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
  const [expanded, setExpanded] = useState(false);

  if (providers.length === 0) {
    return null;
  }

  const canCollapse = providers.length > VISIBLE_PROVIDER_LIMIT;
  const visible = expanded || !canCollapse ? providers : providers.slice(0, VISIBLE_PROVIDER_LIMIT);
  const hiddenCount = providers.length - VISIBLE_PROVIDER_LIMIT;

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium uppercase text-slate-400">{t(labelKey)}</span>
      <ProviderList providers={visible} />
      {canCollapse && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="self-start text-xs font-semibold text-sky-400 transition-colors hover:text-sky-300"
        >
          {expanded ? t('media.whereToWatch.showLess') : t('media.whereToWatch.showMore', { count: hiddenCount })}
        </button>
      )}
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
          <p className="text-xs text-slate-400">{t('privacy.justwatch')}</p>
        </div>
      ) : (
        <p className="text-sm text-slate-400">{t('media.whereToWatch.unavailable')}</p>
      )}
    </section>
  );
}
