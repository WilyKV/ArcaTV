import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ImportJobResponse } from '@bingelog/shared';

import { ProgressBar } from '../../../components/ui/ProgressBar.js';
import { StatusBadge } from './StatusBadge.js';

export interface ImportProgressProps {
  readonly job: ImportJobResponse;
}

/**
 * Live progress for an active import job: status badge, a progress bar driven
 * by processed/total records (indeterminate while `totalRecords` is unknown),
 * and a records-processed line.
 */
export function ImportProgress({ job }: ImportProgressProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3 rounded-md border border-slate-800 bg-slate-900/40 p-4">
      <StatusBadge status={job.status} />
      <ProgressBar value={job.processedRecords} max={job.totalRecords ?? 0} label={t('import.progress.label')} />
      <p className="text-sm text-slate-400">
        {job.totalRecords === null
          ? t('import.progress.processedOnly', { done: job.processedRecords })
          : t('import.progress.records', { done: job.processedRecords, total: job.totalRecords })}
      </p>
    </div>
  );
}
