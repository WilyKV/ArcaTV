import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ImportJobResponse } from '@bingelog/shared';

import { StatusBadge } from './StatusBadge.js';
import { UnresolvedRecordsList } from './UnresolvedRecordsList.js';

export interface ImportReportProps {
  readonly job: ImportJobResponse;
}

/**
 * Terminal-state report for a finished import job. Headline and highlighted
 * counts depend on the terminal status; the detailed `summary` block only
 * renders when the job actually carries a summary.
 */
export function ImportReport({ job }: ImportReportProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3 rounded-md border border-slate-800 bg-slate-900/40 p-4">
      <StatusBadge status={job.status} />

      {job.status === 'COMPLETED' && (
        <>
          <p className="text-base font-medium text-slate-100">{t('import.report.success')}</p>
          <p className="text-sm text-slate-400">{t('import.report.processed', { count: job.processedRecords })}</p>
        </>
      )}

      {job.status === 'COMPLETED_WITH_ERRORS' && (
        <>
          <p className="text-base font-medium text-slate-100">{t('import.report.withErrors')}</p>
          <p className="text-sm text-slate-400">{t('import.report.processed', { count: job.processedRecords })}</p>
          <p className="text-sm font-medium text-amber-400">{t('import.report.unresolved', { count: job.unresolvedRecords })}</p>
        </>
      )}

      {job.status === 'FAILED' && (
        <p className="text-base font-medium text-red-400">{t('import.report.failed')}</p>
      )}

      {job.summary !== undefined && (
        <dl data-testid="import-summary" className="grid grid-cols-2 gap-2 text-sm text-slate-300">
          <div>
            <dt className="text-slate-500">{t('import.report.summary.shows')}</dt>
            <dd>{job.summary.shows}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('import.report.summary.episodes')}</dt>
            <dd>{job.summary.episodesWatched}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('import.report.summary.movies')}</dt>
            <dd>{job.summary.movies}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('import.report.summary.favorites')}</dt>
            <dd>{job.summary.favorites}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('import.report.summary.ratings')}</dt>
            <dd>{job.summary.ratings}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('import.report.summary.lists')}</dt>
            <dd>{job.summary.lists}</dd>
          </div>
        </dl>
      )}

      {job.status === 'COMPLETED_WITH_ERRORS' && job.unresolvedRecords > 0 && (
        <UnresolvedRecordsList jobId={job.id} unresolvedCount={job.unresolvedRecords} />
      )}
    </div>
  );
}
