import { TrackStatus, type LibraryItem } from '@bingelog/shared';
import type { ChangeEvent, JSX } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Pagination } from '../../components/ui/Pagination.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { LibraryCard } from './components/LibraryCard.js';
import { useLibrary } from './hooks/use-library.js';

const STATUS_FILTER_OPTIONS = [
  TrackStatus.PLANNED,
  TrackStatus.WATCHING,
  TrackStatus.COMPLETED,
  TrackStatus.DROPPED,
] as const;

function isStatusFilter(value: string): value is TrackStatus {
  return (STATUS_FILTER_OPTIONS as readonly string[]).includes(value);
}

function StatusFilter({
  value,
  onChange,
}: {
  readonly value: TrackStatus | undefined;
  readonly onChange: (status: TrackStatus | undefined) => void;
}): JSX.Element {
  const { t } = useTranslation();

  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    const raw = event.target.value;
    onChange(isStatusFilter(raw) ? raw : undefined);
  }

  return (
    <label className="flex items-center gap-2 text-sm text-slate-300">
      {t('library.filterLabel')}
      <select
        value={value ?? ''}
        onChange={handleChange}
        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
      >
        <option value="">{t('library.filterAll').toUpperCase()}</option>
        {STATUS_FILTER_OPTIONS.map((status) => (
          // Uppercased so a filter option's visible text never collides with
          // a same-status card badge (which renders the same i18n key in
          // sentence case) for text-based accessibility queries.
          <option key={status} value={status}>
            {t(`tracking.status.${status}`).toUpperCase()}
          </option>
        ))}
      </select>
    </label>
  );
}

function LibraryGrid({ items }: { readonly items: readonly LibraryItem[] }): JSX.Element {
  const { t } = useTranslation();

  if (items.length === 0) {
    return (
      <EmptyState
        title={t('library.emptyTitle')}
        description={t('library.emptyDescription')}
        action={<a href="/search">{t('library.emptyCta')}</a>}
      />
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {items.map((item) => (
        <LibraryCard key={item.trackedItemId} item={item} />
      ))}
    </div>
  );
}

export function LibraryPage(): JSX.Element {
  const { t } = useTranslation();
  const [status, setStatus] = useState<TrackStatus | undefined>(undefined);
  const [page, setPage] = useState<number>(1);
  const params = status === undefined ? { page } : { status, page };
  const { data, isPending, isError } = useLibrary(params);

  function handleStatusChange(next: TrackStatus | undefined): void {
    setStatus(next);
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-slate-100">{t('library.title')}</h1>
        <StatusFilter value={status} onChange={handleStatusChange} />
      </div>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {!isPending && !isError && (
        <>
          <LibraryGrid items={data.items} />
          <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
