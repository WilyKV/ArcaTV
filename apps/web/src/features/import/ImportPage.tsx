import { useEffect, useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { ImportJobResponse } from '@bingelog/shared';

import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { ImportProgress } from './components/ImportProgress.js';
import { ImportReport } from './components/ImportReport.js';
import { ImportUploadForm } from './components/ImportUploadForm.js';
import { StatusBadge } from './components/StatusBadge.js';
import { useImportJob, useImportJobs, useUploadImport } from './hooks/use-import.js';
import { isImportTerminal } from './import.constants.js';

function byCreatedAtDesc(a: ImportJobResponse, b: ImportJobResponse): number {
  return b.createdAt.localeCompare(a.createdAt);
}

function HistoryRow({ job }: { readonly job: ImportJobResponse }): JSX.Element {
  return (
    <li className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-900/40 px-3 py-2 text-sm">
      <span className="text-slate-200">{job.fileName ?? job.id}</span>
      <StatusBadge status={job.status} />
    </li>
  );
}

/**
 * `/import` screen: upload a TV Time GDPR export, follow its progress, and see
 * the report + past import history.
 */
export function ImportPage(): JSX.Element {
  const { t } = useTranslation();

  const jobsQuery = useImportJobs();
  const jobs = jobsQuery.data ?? [];
  const sorted = [...jobs].sort(byCreatedAtDesc);
  const mostRecent = sorted[0];

  const [selectedJobId, setSelectedJobId] = useState<string | undefined>(undefined);
  const currentJobId = selectedJobId ?? mostRecent?.id;

  const jobQuery = useImportJob(currentJobId);
  const currentJob = jobQuery.data ?? mostRecent;
  const isActive = currentJob !== undefined && !isImportTerminal(currentJob.status);

  const upload = useUploadImport();

  const queryClient = useQueryClient();
  const currentStatus = currentJob?.status;
  useEffect(() => {
    if (currentStatus !== undefined && isImportTerminal(currentStatus)) {
      void queryClient.invalidateQueries({ queryKey: ['import', 'jobs'] });
    }
  }, [currentStatus, queryClient]);

  function handleUpload(file: File): void {
    upload.mutate(file, { onSuccess: (job) => setSelectedJobId(job.id) });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold text-slate-100">{t('import.title')}</h1>
        <p className="text-sm text-slate-400">{t('import.intro')}</p>
      </div>

      <ImportUploadForm onUpload={handleUpload} isUploading={upload.isPending} disabled={isActive} />

      {upload.isError && <ErrorBanner message={t('errors.generic')} />}

      {isActive && currentJob !== undefined && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-slate-400">{t('import.uploadDisabledActive')}</p>
          <ImportProgress job={currentJob} />
        </div>
      )}

      {currentJob !== undefined && isImportTerminal(currentJob.status) && <ImportReport job={currentJob} />}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-slate-100">{t('import.history.title')}</h2>
        {sorted.length === 0 ? (
          <EmptyState title={t('import.empty')} />
        ) : (
          <ul className="flex flex-col gap-2">
            {sorted.map((job) => (
              <HistoryRow key={job.id} job={job} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
