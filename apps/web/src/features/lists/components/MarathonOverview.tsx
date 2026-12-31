import { marathonWatchedPercent, summarizeMarathonDuration, summarizeMarathonProgress, type ListItemResponse } from '@arcatv/shared';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { ProgressBar } from '../../../components/ui/ProgressBar.js';
import { useMarathonDuration } from '../hooks/use-marathon-duration.js';

export function MarathonOverview({ items }: { readonly items: readonly ListItemResponse[] }): JSX.Element | null {
  const { t } = useTranslation();
  const viewing = items.map((item) => item.viewing);
  const duration = useMarathonDuration(summarizeMarathonDuration(viewing));
  if (items.length === 0) return null;

  const progress = summarizeMarathonProgress(viewing);
  const percent = marathonWatchedPercent(progress);

  return (
    <dl className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="rounded-xl border border-slate-700/70 bg-slate-950/45 p-4">
        <dt className="text-sm text-slate-300">{t('lists.totalDuration')}</dt>
        <dd className="mt-1 text-xl font-semibold text-slate-50">{duration ?? t('lists.durationUnknown')}</dd>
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
              <ProgressBar value={progress.watchedUnits} max={progress.totalUnits} label={t('lists.progress')} />
              <p className="text-xs text-slate-400">{t('lists.unitsWatched', { watched: progress.watchedUnits, total: progress.totalUnits })}</p>
              {progress.partial && <p className="text-xs text-slate-400">{t('lists.progressPartial')}</p>}
            </>
          )}
        </dd>
      </div>
    </dl>
  );
}
