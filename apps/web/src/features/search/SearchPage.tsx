import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { CatalogSearchType, MediaSearchResult } from '@bingelog/shared';

import { MediaCard } from '../../components/MediaCard.js';
import { SearchBar } from '../../components/SearchBar.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useSearch } from './hooks/use-search.js';

const DEBOUNCE_MS = 300;

function useDebouncedValue(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timeoutId = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timeoutId);
  }, [value, delayMs]);

  return debounced;
}

function ResultsGrid({ results }: { readonly results: readonly MediaSearchResult[] }): JSX.Element {
  const { t } = useTranslation();

  if (results.length === 0) {
    return <EmptyState title={t('search.noResults')} />;
  }

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {results.map((result) => (
        <MediaCard key={result.tmdbId} result={result} />
      ))}
    </div>
  );
}

export function SearchPage(): JSX.Element {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<CatalogSearchType>('all');
  const debouncedQuery = useDebouncedValue(query, DEBOUNCE_MS);

  const { data, isPending, isError } = useSearch({ query: debouncedQuery, type });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold text-slate-100">{t('nav.search')}</h1>
      <SearchBar query={query} onQueryChange={setQuery} type={type} onTypeChange={setType} />

      {debouncedQuery.trim().length === 0 && <p className="text-sm text-slate-400">{t('search.emptyPrompt')}</p>}
      {debouncedQuery.trim().length > 0 && isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {debouncedQuery.trim().length > 0 && !isPending && !isError && data !== undefined && (
        <ResultsGrid results={data.results} />
      )}
    </div>
  );
}
