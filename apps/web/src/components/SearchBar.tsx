import type { ChangeEvent, JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { CatalogSearchType } from '@bingelog/shared';

import { Field } from './ui/Field.js';

export interface SearchBarProps {
  readonly query: string;
  readonly onQueryChange: (value: string) => void;
  readonly type: CatalogSearchType;
  readonly onTypeChange: (type: CatalogSearchType) => void;
}

const TYPE_OPTIONS: readonly CatalogSearchType[] = ['all', 'show', 'movie'];

/**
 * Fully controlled search bar: a labelled `<input type="search">` (via
 * `Field`) plus a native `<select>` type filter, mirroring LibraryPage's
 * status filter convention.
 */
export function SearchBar({ query, onQueryChange, type, onTypeChange }: SearchBarProps): JSX.Element {
  const { t } = useTranslation();

  function handleQueryChange(event: ChangeEvent<HTMLInputElement>): void {
    onQueryChange(event.target.value);
  }

  function handleTypeChange(event: ChangeEvent<HTMLSelectElement>): void {
    onTypeChange(event.target.value as CatalogSearchType);
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field
        id="search-query"
        label={t('search.inputLabel')}
        type="search"
        value={query}
        onChange={handleQueryChange}
      />
      <label className="flex items-center gap-2 text-sm text-slate-300">
        <select
          value={type}
          onChange={handleTypeChange}
          className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
        >
          {TYPE_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
