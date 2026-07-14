import {
  TrackStatus,
  type LibraryItem,
  type LibrarySort,
  type LibrarySortOrder,
  type TrackedItemMediaType,
} from '@arcatv/shared';
import type { ChangeEvent, JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { Pagination } from '../../components/ui/Pagination.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useDebouncedValue } from '../../lib/hooks/use-debounced-value.js';
import { LibraryCard } from './components/LibraryCard.js';
import { LibraryList } from './components/LibraryList.js';
import { useLibrary, type UseLibraryParams } from './hooks/use-library.js';

type LibraryViewMode = 'grid' | 'list';

const SEARCH_DEBOUNCE_MS = 300;

const MEDIA_TYPE_OPTIONS: readonly TrackedItemMediaType[] = ['show', 'movie'];
const RATING_OPTIONS: readonly number[] = Array.from({ length: 10 }, (_, index) => index + 1);
const SORT_OPTIONS: readonly LibrarySort[] = ['title', 'rating', 'progress', 'updatedAt', 'addedAt'];
const ORDER_OPTIONS: readonly LibrarySortOrder[] = ['asc', 'desc'];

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

function MediaTypeFilter({
  value,
  onChange,
}: {
  readonly value: TrackedItemMediaType | undefined;
  readonly onChange: (mediaType: TrackedItemMediaType | undefined) => void;
}): JSX.Element {
  const { t } = useTranslation();

  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    const raw = event.target.value;
    onChange(raw === '' ? undefined : (raw as TrackedItemMediaType));
  }

  return (
    <label className="flex items-center gap-2 text-sm text-slate-300">
      {t('library.mediaTypeFilterLabel')}
      <select
        value={value ?? ''}
        onChange={handleChange}
        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
      >
        <option value="">{t('library.mediaTypeAll')}</option>
        {MEDIA_TYPE_OPTIONS.map((mediaType) => (
          <option key={mediaType} value={mediaType}>
            {t(`media.type.${mediaType}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

function RatingFilter({
  value,
  onChange,
}: {
  readonly value: number | undefined;
  readonly onChange: (ratingMin: number | undefined) => void;
}): JSX.Element {
  const { t } = useTranslation();

  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    const raw = event.target.value;
    onChange(raw === '' ? undefined : Number(raw));
  }

  return (
    <label className="flex items-center gap-2 text-sm text-slate-300">
      {t('library.ratingFilterLabel')}
      <select
        value={value === undefined ? '' : String(value)}
        onChange={handleChange}
        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
      >
        <option value="">{t('library.ratingFilterAny')}</option>
        {RATING_OPTIONS.map((rating) => (
          <option key={rating} value={rating}>
            {rating}
          </option>
        ))}
      </select>
    </label>
  );
}

function SortFilter({
  value,
  onChange,
}: {
  readonly value: LibrarySort | undefined;
  readonly onChange: (sort: LibrarySort | undefined) => void;
}): JSX.Element {
  const { t } = useTranslation();

  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    const raw = event.target.value;
    onChange(raw === '' ? undefined : (raw as LibrarySort));
  }

  return (
    <label className="flex items-center gap-2 text-sm text-slate-300">
      {t('library.sortLabel')}
      <select
        value={value ?? ''}
        onChange={handleChange}
        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
      >
        <option value="">{t('library.sort.default')}</option>
        {SORT_OPTIONS.map((sort) => (
          <option key={sort} value={sort}>
            {t(`library.sort.${sort}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

function OrderFilter({
  value,
  onChange,
}: {
  readonly value: LibrarySortOrder | undefined;
  readonly onChange: (order: LibrarySortOrder | undefined) => void;
}): JSX.Element {
  const { t } = useTranslation();

  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    const raw = event.target.value;
    onChange(raw === '' ? undefined : (raw as LibrarySortOrder));
  }

  return (
    <label className="flex items-center gap-2 text-sm text-slate-300">
      {t('library.orderLabel')}
      <select
        value={value ?? ''}
        onChange={handleChange}
        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
      >
        <option value="">{t('library.order.default')}</option>
        {ORDER_OPTIONS.map((order) => (
          <option key={order} value={order}>
            {t(`library.order.${order}`)}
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

function ViewToggle({
  mode,
  onChange,
}: {
  readonly mode: LibraryViewMode;
  readonly onChange: (mode: LibraryViewMode) => void;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <div role="group" aria-label={t('library.viewToggleLabel')} className="flex gap-2">
      <button
        type="button"
        aria-pressed={mode === 'grid'}
        onClick={() => onChange('grid')}
        className="rounded-md border border-slate-700 px-2 py-1 text-sm text-slate-300 aria-pressed:border-sky-500 aria-pressed:text-sky-400"
      >
        {t('library.viewGrid')}
      </button>
      <button
        type="button"
        aria-pressed={mode === 'list'}
        onClick={() => onChange('list')}
        className="rounded-md border border-slate-700 px-2 py-1 text-sm text-slate-300 aria-pressed:border-sky-500 aria-pressed:text-sky-400"
      >
        {t('library.viewList')}
      </button>
    </div>
  );
}

interface LibraryFilters {
  readonly status: TrackStatus | undefined;
  readonly page: number;
  readonly mediaType: TrackedItemMediaType | undefined;
  readonly ratingMin: number | undefined;
  readonly sort: LibrarySort | undefined;
  readonly order: LibrarySortOrder | undefined;
  readonly search: string;
}

function buildLibraryParams(filters: LibraryFilters): UseLibraryParams {
  const trimmedSearch = filters.search.trim();
  return {
    page: filters.page,
    ...(filters.status !== undefined ? { status: filters.status } : {}),
    ...(filters.mediaType !== undefined ? { mediaType: filters.mediaType } : {}),
    ...(filters.ratingMin !== undefined ? { ratingMin: filters.ratingMin } : {}),
    ...(filters.sort !== undefined ? { sort: filters.sort } : {}),
    ...(filters.order !== undefined ? { order: filters.order } : {}),
    ...(trimmedSearch.length > 0 ? { search: trimmedSearch } : {}),
  };
}

function withPageReset<T>(setValue: (value: T) => void, resetPage: () => void): (value: T) => void {
  return (value: T) => {
    setValue(value);
    resetPage();
  };
}

/**
 * Holds every library filter/sort/page/search state and wires the debounced
 * search field: once the debounce elapses (and only after the first render),
 * the page resets to 1, exactly like every other filter change.
 *
 * `initialMediaType` only seeds the media type filter's initial state (first
 * render) — it stays freely changeable afterwards via the media type select.
 */
function useLibraryFilters(initialMediaType?: TrackedItemMediaType) {
  const [status, setStatus] = useState<TrackStatus | undefined>(undefined);
  const [mediaType, setMediaType] = useState<TrackedItemMediaType | undefined>(initialMediaType);
  const [ratingMin, setRatingMin] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<LibrarySort | undefined>(undefined);
  const [order, setOrder] = useState<LibrarySortOrder | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [rawSearch, setRawSearch] = useState('');
  const debouncedSearch = useDebouncedValue(rawSearch, SEARCH_DEBOUNCE_MS);
  const isFirstDebounce = useRef(true);
  const resetPage = (): void => setPage(1);
  const reset = (): void => {
    setStatus(undefined);
    setMediaType(initialMediaType);
    setRatingMin(undefined);
    setSort(undefined);
    setOrder(undefined);
    setRawSearch('');
    setPage(1);
  };

  useEffect(() => {
    if (isFirstDebounce.current) {
      isFirstDebounce.current = false;
      return;
    }
    resetPage();
  }, [debouncedSearch]);

  return {
    status,
    mediaType,
    ratingMin,
    sort,
    order,
    page,
    rawSearch,
    debouncedSearch,
    setPage,
    setRawSearch,
    reset,
    onStatusChange: withPageReset(setStatus, resetPage),
    onMediaTypeChange: withPageReset(setMediaType, resetPage),
    onRatingChange: withPageReset(setRatingMin, resetPage),
    onSortChange: withPageReset(setSort, resetPage),
    onOrderChange: withPageReset(setOrder, resetPage),
  };
}

export interface LibraryPageProps {
  readonly initialMediaType?: TrackedItemMediaType;
}

export function LibraryPage({ initialMediaType }: LibraryPageProps = {}): JSX.Element {
  const { t } = useTranslation();
  const filters = useLibraryFilters(initialMediaType);
  const [viewMode, setViewMode] = useState<LibraryViewMode>('grid');
  const params = buildLibraryParams({ ...filters, search: filters.debouncedSearch });
  const { data, isPending, isError } = useLibrary(params);

  function handleSearchChange(event: ChangeEvent<HTMLInputElement>): void {
    filters.setRawSearch(event.target.value);
  }

  const activeFilterCount =
    (filters.status !== undefined ? 1 : 0) +
    (filters.ratingMin !== undefined ? 1 : 0) +
    (filters.sort !== undefined ? 1 : 0) +
    (filters.order !== undefined ? 1 : 0) +
    (filters.mediaType !== initialMediaType ? 1 : 0);
  const canReset = activeFilterCount > 0 || filters.rawSearch.trim().length > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-100">{t('library.title')}</h1>
        <ViewToggle mode={viewMode} onChange={setViewMode} />
      </div>

      {/* Search stays always visible; filters/sort collapse into a compact
          native disclosure so they don't dominate the screen. */}
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <Field id="library-search" label={t('library.searchLabel')} type="search" value={filters.rawSearch} onChange={handleSearchChange} />
        </div>
      </div>

      <details className="group rounded-md border border-slate-800 bg-slate-900/40">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm text-slate-300 [&::-webkit-details-marker]:hidden">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M3 5h18M6 12h12M10 19h4" />
          </svg>
          <span>{t('library.filtersToggle')}</span>
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-sky-600 px-2 py-0.5 text-xs font-semibold text-white">{activeFilterCount}</span>
          )}
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
            className="ml-auto shrink-0 text-slate-500 transition-transform group-open:rotate-180"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-slate-800 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatusFilter value={filters.status} onChange={filters.onStatusChange} />
          <MediaTypeFilter value={filters.mediaType} onChange={filters.onMediaTypeChange} />
          <RatingFilter value={filters.ratingMin} onChange={filters.onRatingChange} />
          <SortFilter value={filters.sort} onChange={filters.onSortChange} />
          <OrderFilter value={filters.order} onChange={filters.onOrderChange} />
          {canReset && (
            <button
              type="button"
              onClick={filters.reset}
              className="justify-self-start self-end rounded-md border border-slate-700 px-3 py-1 text-sm text-slate-300 hover:border-slate-500"
            >
              {t('library.resetFilters')}
            </button>
          )}
        </div>
      </details>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {!isPending && !isError && (
        <>
          {viewMode === 'grid' ? <LibraryGrid items={data.items} /> : <LibraryList items={data.items} />}
          <Pagination page={data.page} totalPages={data.totalPages} onPageChange={filters.setPage} />
        </>
      )}
    </div>
  );
}
