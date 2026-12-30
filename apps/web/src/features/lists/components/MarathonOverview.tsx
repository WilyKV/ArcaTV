import type { ListItemResponse } from '@arcatv/shared';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { ProgressBar } from '../../../components/ui/ProgressBar.js';

export function MarathonOverview({ items }: { readonly items: readonly ListItemResponse[] }): JSX.Element | null {
  const { t } = useTranslation();
  if (items.length === 0) return null;

  const totals = items.reduce((sum, item) => {
    const viewing = item.viewing;
    return {
      minutes: sum.minutes + (viewing?.knownMinutes ?? 0),
      incomplete: sum.incomplete || viewing === undefined || viewing.totalUnits === 0 || viewing.missingDurationCount > 0,
      watched: sum.watched + (viewing?.watchedUnits ?? 0),
      units: sum.units + (viewing?.totalUnits ?? 0),
      missingProgress: sum.missingProgress || viewing === undefined || viewing.totalUnits === 0,
    };
  }, { minutes: 0, incomplete: false, watched: 0, units: 0, missingProgress: false });
  const percent = totals.units > 0
    ? totals.watched === totals.units ? 100 : Math.min(99, Math.floor(100 * totals.watched / totals.units))
    : null;
  const duration = totals.minutes === 0 ? t('lists.durationUnknown') : t(
    totals.minutes < 60 ? 'lists.durationMinutes' : 'lists.durationHours',
    { hours: Math.floor(totals.minutes / 60), minutes: totals.minutes % 60 },
  );
  const durationLabel = totals.incomplete && totals.minutes > 0 ? t('lists.durationMinimum', { duration }) : duration;

  return (
    <dl className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="rounded-xl border border-slate-700/70 bg-slate-950/45 p-4">
        <dt className="text-sm text-slate-300">{t('lists.totalDuration')}</dt>
        <dd className="mt-1 text-xl font-semibold text-slate-50">{durationLabel}</dd>
      </div>
      <div className="rounded-xl border border-slate-700/70 bg-slate-950/45 p-4">
        <dt className="text-sm text-slate-300">{t('lists.progress')}</dt>
        <dd className="mt-1 space-y-2">
          {percent === null ? <span className="text-sm text-slate-400">{t('lists.progressUnavailable')}</span> : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-xl font-semibold text-slate-50">{t('lists.watchedPercent', { percent })}</span>
                <span className="text-sm text-slate-400">{t('lists.remainingPercent', { percent: 100 - percent })}</span>
              </div>
              <ProgressBar value={totals.watched} max={totals.units} label={t('lists.progress')} />
              <p className="text-xs text-slate-400">{t('lists.unitsWatched', { watched: totals.watched, total: totals.units })}</p>
              {totals.missingProgress && <p className="text-xs text-slate-400">{t('lists.progressPartial')}</p>}
            </>
          )}
        </dd>
      </div>
    </dl>
  );
}
