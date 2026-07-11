import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ImportRecord } from '@bingelog/shared';

import { Button } from '../../../components/ui/Button.js';
import { ErrorBanner } from '../../../components/ui/ErrorBanner.js';
import { Spinner } from '../../../components/ui/Spinner.js';
import { downloadTextFile } from '../../../lib/browser/download-file.js';
import { useImportRecords, useRetryImport } from '../hooks/use-import.js';
import { recordsToCsv } from '../lib/records-csv.js';

export interface UnresolvedRecordsListProps {
  readonly jobId: string;
  readonly unresolvedCount: number;
}

/**
 * Section listing the UNRESOLVED records of a finished import, with two
 * actions: download the loaded records as CSV, or re-queue the whole job.
 * Defensively renders nothing when there is nothing unresolved to show.
 */
export function UnresolvedRecordsList({ jobId, unresolvedCount }: UnresolvedRecordsListProps): JSX.Element | null {
  const { t } = useTranslation();
  const { data, isPending, isError, error } = useImportRecords(jobId);
  const retry = useRetryImport();

  if (unresolvedCount <= 0) {
    return null;
  }

  const items: ImportRecord[] = data?.items ?? [];

  const handleDownload = (): void => {
    if (items.length === 0) return;
    downloadTextFile(`import-unresolved-${jobId}.csv`, recordsToCsv(items), 'text/csv');
  };

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-medium text-slate-100">{t('import.unresolved.title', { count: unresolvedCount })}</h3>

      <div className="flex gap-2">
        <Button type="button" onClick={handleDownload} disabled={items.length === 0}>
          {t('import.unresolved.download')}
        </Button>
        <Button
          type="button"
          onClick={() => {
            retry.mutate(jobId);
          }}
          isLoading={retry.isPending}
        >
          {retry.isPending ? t('import.unresolved.retrying') : t('import.unresolved.retry')}
        </Button>
      </div>

      {isPending ? (
        <Spinner />
      ) : isError ? (
        <ErrorBanner message={error?.message ?? t('import.unresolved.empty')} />
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-400">{t('import.unresolved.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="grid grid-cols-3 gap-2 rounded-md border border-slate-800 bg-slate-900/40 px-3 py-2 text-sm"
            >
              <span>
                <span className="text-slate-500">{t('import.unresolved.column.row')}</span>{' '}
                {item.rowNumber !== null && <span className="text-slate-200">{item.rowNumber}</span>}
              </span>
              <span>
                <span className="text-slate-500">{t('import.unresolved.column.file')}</span>{' '}
                <span className="text-slate-200">{item.fileTag}</span>
              </span>
              <span>
                <span className="text-slate-500">{t('import.unresolved.column.reason')}</span>{' '}
                {item.resolutionNote !== null && <span className="text-slate-200">{item.resolutionNote}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
