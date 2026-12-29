import {
  TrackStatus,
  type CatalogSearchType,
  type LibraryItem,
  type LibrarySort,
  type LibrarySortOrder,
  type MediaSearchResult,
  type TrackedItemMediaType,
} from '@arcatv/shared';
import { Link } from '@tanstack/react-router';
import type { ChangeEvent, JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { MediaCard } from '../../components/MediaCard.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { Pagination } from '../../components/ui/Pagination.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useDebouncedValue } from '../../lib/hooks/use-debounced-value.js';
import { mediaAccent } from '../../lib/media/media-accent.js';
import { toWireMediaType } from '../../lib/media/media-type.js';
import { FavoritesPage } from '../favorites/FavoritesPage.js';
import { MarathonQuickAddDialog, type MarathonChoice } from '../lists/components/MarathonQuickAddDialog.js';
import { useRecommendations, useTrending } from '../search/hooks/use-discover.js';
import { useSearch } from '../search/hooks/use-search.js';
import { LibraryCard } from './components/LibraryCard.js';
import { LibraryList } from './components/LibraryList.js';
import { useLibrary, type UseLibraryParams } from './hooks/use-library.js';

type LibraryViewMode = 'grid' | 'list';
/** 'all' plus the two wire media types — the top-level segmented filter. */
type MediaTypeFacet = 'all' | TrackedItemMediaType;

const SEARCH_DEBOUNCE_MS = 300;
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

function catalogType(facet: MediaTypeFacet): CatalogSearchType {
  return facet === 'all' ? 'all' : facet;
}

/** Prominent segmented control: Tous / Séries / Films, tinted per type. */
function MediaTypeTabs({
  value,
  onChange,
}: {
  readonly value: MediaTypeFacet;
  readonly onChange: (facet: MediaTypeFacet) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const facets: readonly { readonly value: MediaTypeFacet; readonly label: string; readonly dot?: string }[] = [
    { value: 'all', label: t('media.filter.all') },
    { value: 'show', label: t('media.filter.shows'), dot: mediaAccent('show').band },
    { value: 'movie', label: t('media.filter.movies'), dot: mediaAccent('movie').band },
  ];
  return (
    <div role="group" aria-label={t('media.filter.label')} className="flex gap-1.5">
      {facets.map((facet) => {
        const active = facet.value === value;
        return (
          <button
            key={facet.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(facet.value)}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
              active ? 'bg-sky-800 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {facet.dot !== undefined && <span className={`h-2 w-2 rounded-full ${facet.dot}`} aria-hidden="true" />}
            {facet.label}
          </button>
        );
      })}
    </div>
  );
}

function SelectFilter<T extends string | number>({
  label,
  value,
  emptyLabel,
  options,
  optionLabel,
  onChange,
}: {
  readonly label: string;
  readonly value: T | undefined;
  readonly emptyLabel: string;
  readonly options: readonly T[];
  readonly optionLabel: (option: T) => string;
  readonly onChange: (value: T | undefined) => void;
}): JSX.Element {
  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    const raw = event.target.value;
    if (raw === '') {
      onChange(undefined);
      return;
    }
    const match = options.find((option) => String(option) === raw);
    onChange(match);
  }
  return (
    <label className="flex flex-col gap-1 text-sm text-slate-300">
      {label}
      <select
        value={value === undefined ? '' : String(value)}
        onChange={handleChange}
        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
      >
        <option value="">{emptyLabel}</option>
        {options.map((option) => (
          <option key={String(option)} value={String(option)}>
            {optionLabel(option)}
          </option>
        ))}
      </select>
    </label>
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

function MediaGrid({ results }: { readonly results: readonly MediaSearchResult[] }): JSX.Element {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {results.map((result) => (
        <MediaCard key={`${result.mediaType}-${result.tmdbId}`} result={result} />
      ))}
    </div>
  );
}

function LibraryGrid({ items, onAddToMarathon }: {
  readonly items: readonly LibraryItem[];
  readonly onAddToMarathon: (item: LibraryItem) => void;
}): JSX.Element {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {items.map((item) => (
        <LibraryCard key={item.trackedItemId} item={item} onAddToMarathon={onAddToMarathon} />
      ))}
    </div>
  );
}

/** Discovery rows (trending + recommendations) shown when the library is empty. */
function DiscoverSections(): JSX.Element {
  const { t } = useTranslation();
  const trending = useTrending();
  const recommendations = useRecommendations();
  const trendingResults = trending.data?.results ?? [];
  const recommendationResults = recommendations.data?.results ?? [];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-slate-100">{t('search.trending')}</h2>
        {trending.isPending ? <Spinner /> : <MediaGrid results={trendingResults} />}
      </section>
      {(recommendations.isPending || recommendationResults.length > 0) && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-slate-100">{t('search.recommendations')}</h2>
          <p className="text-sm text-slate-400">{t('search.recommendationsHint')}</p>
          {recommendations.isPending ? <Spinner /> : <MediaGrid results={recommendationResults} />}
        </section>
      )}
    </div>
  );
}

interface Filters {
  readonly mediaType: MediaTypeFacet;
  readonly status: TrackStatus | undefined;
  readonly ratingMin: number | undefined;
  readonly sort: LibrarySort | undefined;
  readonly order: LibrarySortOrder | undefined;
  readonly page: number;
  readonly search: string;
}

function buildLibraryParams(filters: Filters): UseLibraryParams {
  const trimmed = filters.search.trim();
  return {
    page: filters.page,
    ...(filters.mediaType !== 'all' ? { mediaType: filters.mediaType } : {}),
    ...(filters.status !== undefined ? { status: filters.status } : {}),
    ...(filters.ratingMin !== undefined ? { ratingMin: filters.ratingMin } : {}),
    ...(filters.sort !== undefined ? { sort: filters.sort } : {}),
    ...(filters.order !== undefined ? { order: filters.order } : {}),
    ...(trimmed.length > 0 ? { search: trimmed } : {}),
  };
}

interface CatalogProps {
  readonly initialQuery?: string | undefined;
  readonly initialType?: CatalogSearchType | undefined;
}

export function CatalogPage({ initialQuery = '', initialType = 'all' }: CatalogProps): JSX.Element {
  const { t } = useTranslation();
  const [mediaType, setMediaType] = useState<MediaTypeFacet>(initialType);
  const [raw, setRaw] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const query = useDebouncedValue(raw.trim(), SEARCH_DEBOUNCE_MS);
  const catalog = useSearch({ query, type: mediaType, page });

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-xl font-semibold text-slate-100">{t('media.catalogTitle')}</h1>
      {/* This dedicated route is opened from the user’s search control. */}
      {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
      <Field autoFocus
        id="catalog-search"
        label={t('search.inputLabel')}
        type="search"
        value={raw}
        onChange={(event) => {
          setRaw(event.target.value);
          setPage(1);
        }}
      />
      <MediaTypeTabs
        value={mediaType}
        onChange={(type) => {
          setMediaType(type);
          setPage(1);
        }}
      />
      {!query ? (
        <DiscoverSections />
      ) : catalog.isError ? (
        <ErrorBanner message={t('errors.generic')} />
      ) : catalog.isPending ? (
        <Spinner />
      ) : catalog.data.results.length === 0 ? (
        <p className="text-sm text-slate-400">{t('search.noResults')}</p>
      ) : (
        <>
          <MediaGrid results={catalog.data.results} />
          <Pagination page={page} totalPages={catalog.data.totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

export interface MediaLibraryPageProps extends CatalogProps {
  readonly initialMediaType?: TrackedItemMediaType;
  readonly favorites?: boolean;
  readonly onChangeView?: (favorites: boolean) => void;
}

export function MediaLibraryPage({
  initialMediaType,
  initialQuery = '',
  initialType,
  favorites,
  onChangeView,
}: MediaLibraryPageProps = {}): JSX.Element {
  const { t } = useTranslation();
  const [localFavorites, setLocalFavorites] = useState(false);
  const showFavorites = favorites ?? localFavorites;
  const [mediaType, setMediaType] = useState<MediaTypeFacet>(initialMediaType ?? initialType ?? 'all');
  const [status, setStatus] = useState<TrackStatus | undefined>(undefined);
  const [ratingMin, setRatingMin] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<LibrarySort | undefined>(undefined);
  const [order, setOrder] = useState<LibrarySortOrder | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [rawSearch, setRawSearch] = useState(initialQuery);
  const [viewMode, setViewMode] = useState<LibraryViewMode>('grid');
  const [marathonTarget, setMarathonTarget] = useState<LibraryItem | null>(null);
  const [addedToMarathon, setAddedToMarathon] = useState<MarathonChoice | null>(null);

  useEffect(() => {
    if (addedToMarathon === null) return;
    const timeout = window.setTimeout(() => setAddedToMarathon(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [addedToMarathon]);
  const debouncedSearch = useDebouncedValue(rawSearch, SEARCH_DEBOUNCE_MS);
  const isFirstDebounce = useRef(true);

  useEffect(() => {
    if (isFirstDebounce.current) {
      isFirstDebounce.current = false;
      return;
    }
    setPage(1);
  }, [debouncedSearch]);

  function set<T>(setter: (value: T) => void): (value: T) => void {
    return (value: T) => {
      setter(value);
      setPage(1);
    };
  }

  function reset(): void {
    setMediaType(initialMediaType ?? 'all');
    setStatus(undefined);
    setRatingMin(undefined);
    setSort(undefined);
    setOrder(undefined);
    setRawSearch('');
    setPage(1);
  }

  const filters: Filters = { mediaType, status, ratingMin, sort, order, page, search: debouncedSearch };
  const library = useLibrary(buildLibraryParams(filters), !showFavorites);
  const hasQuery = debouncedSearch.trim().length > 0;
  const catalog = useSearch({ query: showFavorites ? '' : debouncedSearch, type: catalogType(mediaType) });

  const activeFilterCount =
    (status !== undefined ? 1 : 0) +
    (ratingMin !== undefined ? 1 : 0) +
    (sort !== undefined ? 1 : 0) +
    (order !== undefined ? 1 : 0);
  const canReset = activeFilterCount > 0 || mediaType !== (initialMediaType ?? 'all') || rawSearch.trim().length > 0;

  const libraryItems = library.data?.items ?? [];
  const trackedKeys = new Set(libraryItems.map((item) => `${item.mediaType}:${item.tmdbId}`));
  const discoverResults = (catalog.data?.results ?? []).filter(
    (result) => !trackedKeys.has(`${toWireMediaType(result.mediaType)}:${result.tmdbId}`),
  );
  const showDiscovery = !hasQuery && !library.isPending && libraryItems.length === 0 && !canReset;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-100">{t('media.title')}</h1>
        {!showFavorites && <ViewToggle mode={viewMode} onChange={setViewMode} />}
      </div>

      <div role="group" aria-label={t('media.title')} className="grid grid-cols-3 gap-1 rounded-xl bg-slate-900 p-1">
        {[false, true].map((favorite) => (
          <button
            key={String(favorite)}
            type="button"
            aria-pressed={showFavorites === favorite}
            onClick={() => (onChangeView ?? setLocalFavorites)(favorite)}
            className="min-h-10 rounded-lg text-sm font-medium text-slate-400 transition hover:text-white aria-pressed:bg-slate-700 aria-pressed:text-white"
          >
            {favorite && <span aria-hidden="true" className="mr-1.5 text-rose-400">♥</span>}
            {t(favorite ? 'nav.favorites' : 'media.following')}
          </button>
        ))}
        <a
          href="/lists"
          className="flex min-h-10 items-center justify-center rounded-lg px-1 text-center text-sm font-medium text-slate-400 transition hover:bg-slate-800 hover:text-white"
        >
          {t('nav.lists')}
        </a>
      </div>
      <MediaTypeTabs value={mediaType} onChange={set(setMediaType)} />

      <Field
        id="media-search"
        label={t('media.searchLabel')}
        type="search"
        value={rawSearch}
        onChange={(event) => setRawSearch(event.target.value)}
      />

      {showFavorites && <FavoritesPage mediaType={mediaType} query={rawSearch} />}
      {!showFavorites && <details className="group rounded-md border border-slate-800 bg-slate-900/40">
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
          <SelectFilter
            label={t('library.filterLabel')}
            value={status}
            emptyLabel={t('library.filterAll').toUpperCase()}
            options={STATUS_FILTER_OPTIONS}
            optionLabel={(option) => t(`tracking.status.${option}`).toUpperCase()}
            onChange={set((value: TrackStatus | undefined) => setStatus(isStatusFilter(String(value)) ? value : undefined))}
          />
          <SelectFilter
            label={t('library.ratingFilterLabel')}
            value={ratingMin}
            emptyLabel={t('library.ratingFilterAny')}
            options={RATING_OPTIONS}
            optionLabel={(option) => String(option)}
            onChange={set(setRatingMin)}
          />
          <SelectFilter
            label={t('library.sortLabel')}
            value={sort}
            emptyLabel={t('library.sort.default')}
            options={SORT_OPTIONS}
            optionLabel={(option) => t(`library.sort.${option}`)}
            onChange={set(setSort)}
          />
          <SelectFilter
            label={t('library.orderLabel')}
            value={order}
            emptyLabel={t('library.order.default')}
            options={ORDER_OPTIONS}
            optionLabel={(option) => t(`library.order.${option}`)}
            onChange={set(setOrder)}
          />
          {canReset && (
            <button
              type="button"
              onClick={reset}
              className="justify-self-start self-end rounded-md border border-slate-700 px-3 py-1 text-sm text-slate-300 hover:border-slate-500"
            >
              {t('library.resetFilters')}
            </button>
          )}
        </div>
      </details>}

      {!showFavorites && library.isError && <ErrorBanner message={t('errors.generic')} />}
      {!showFavorites && library.isPending && <Spinner />}

      {!showFavorites && !library.isPending && !library.isError && (
        <>
          {/* Section 1 — the user's own tracked items. */}
          <section className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
              {t('media.mineHeading')}
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs font-normal text-slate-400">
                {library.data.totalItems}
              </span>
            </h2>
            {libraryItems.length > 0 && <p className="text-xs text-slate-400">{t('library.marathonShortcutHint')}</p>}
            {libraryItems.length === 0 ? (
              hasQuery ? (
                <p className="text-sm text-slate-400">{t('media.mineEmptySearch')}</p>
              ) : (
                <div className="space-y-3">
                  <EmptyState title={t('library.emptyTitle')} description={t('library.emptyDescription')} />
                  <Link to="/connexions" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-sky-600 px-3 text-sm text-sky-200 hover:bg-sky-950">
                    {t('connections.title')}
                  </Link>
                </div>
              )
            ) : viewMode === 'grid' ? (
              <LibraryGrid items={libraryItems} onAddToMarathon={setMarathonTarget} />
            ) : (
              <LibraryList items={libraryItems} onAddToMarathon={setMarathonTarget} />
            )}
            {!hasQuery && <Pagination page={library.data.page} totalPages={library.data.totalPages} onPageChange={setPage} />}
          </section>

          {/* Section 2 — catalog matches the user does not track yet. */}
          {hasQuery && (
            <section className="flex flex-col gap-3 border-t border-slate-800 pt-5">
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold text-slate-100">{t('media.discoverHeading')}</h2>
                <p className="text-sm text-slate-400">{t('media.discoverHint')}</p>
              </div>
              {catalog.isPending ? (
                <Spinner />
              ) : discoverResults.length === 0 ? (
                <p className="text-sm text-slate-400">{t('media.discoverEmpty')}</p>
              ) : (
                <MediaGrid results={discoverResults} />
              )}
            </section>
          )}

          {showDiscovery && <DiscoverSections />}
        </>
      )}
      {marathonTarget && (
        <MarathonQuickAddDialog
          item={marathonTarget}
          onDismiss={() => setMarathonTarget(null)}
          onAdded={setAddedToMarathon}
        />
      )}
      <div aria-live="polite" aria-atomic="true" className="fixed inset-x-4 bottom-20 z-30 mx-auto w-fit max-w-sm sm:bottom-6">
        {addedToMarathon && (
          <p className="rounded-xl border border-emerald-700 bg-slate-950 px-4 py-3 text-sm break-words text-emerald-200 shadow-xl">
            {t('lists.addedToNamedMarathon', { name: addedToMarathon.name })}
          </p>
        )}
      </div>
    </div>
  );
}
