import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ImportRecord } from '@arcatv/shared';

import { Button } from '../../../components/ui/Button.js';
import { ErrorBanner } from '../../../components/ui/ErrorBanner.js';
import { Spinner } from '../../../components/ui/Spinner.js';
import { downloadTextFile } from '../../../lib/browser/download-file.js';
import { useImportRecords, useResolveImportRecord, useRetryImport } from '../hooks/use-import.js';
import { recordsToCsv } from '../lib/records-csv.js';

export interface UnresolvedRecordsListProps {
  readonly jobId: string;
  readonly unresolvedCount: number;
}

/**
 * Deep-link to the search page pre-filled with this record's title (and its
 * show/movie type when known), so the user can find and re-add a failed item
 * in one click. Returns null when there is no title to search for.
 */
function buildSearchHref(item: ImportRecord): string | null {
  if (item.title === null) {
    return null;
  }
  const params = new URLSearchParams({ q: item.title });
  if (item.mediaType !== null) {
    params.set('type', item.mediaType);
  }
  return `/search?${params.toString()}`;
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
  const resolve = useResolveImportRecord();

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
          {items.map((item) => {
            const searchHref = buildSearchHref(item);
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md border border-slate-800 bg-slate-900/40 px-3 py-2 text-sm"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium text-slate-100 break-words">
                    {item.title ?? t('import.unresolved.unknownTitle')}
                  </span>
                  {item.resolutionNote !== null && (
                    <span className="text-xs text-slate-400 break-words">{item.resolutionNote}</span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {searchHref !== null && (
                    <a
                      href={searchHref}
                      className="whitespace-nowrap rounded-md border border-sky-700 px-3 py-1 text-xs text-sky-300 transition-colors hover:bg-sky-900/40"
                    >
                      {t('import.unresolved.search')}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      resolve.mutate({ jobId, recordId: item.id });
                    }}
                    disabled={resolve.isPending && resolve.variables?.recordId === item.id}
                    className="whitespace-nowrap rounded-md border border-emerald-700 px-3 py-1 text-xs text-emerald-300 transition-colors hover:bg-emerald-900/40 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {t('import.unresolved.markResolved')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
