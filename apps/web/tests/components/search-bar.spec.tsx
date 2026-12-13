/**
 * RED phase — T4a (Module C, front, catalog search).
 *
 * Production code under test does not exist yet:
 *   - src/components/SearchBar.tsx
 *   - the `search.inputLabel` i18n key
 *
 * SearchBar is expected to be a fully controlled component (no internal
 * state): a `<input type="search">` wired to `query`/`onQueryChange`, and a
 * type selector — following the same native `<select>` (role "combobox")
 * convention as LibraryPage's status filter (see
 * tests/features/library/library-page.spec.tsx) — wired to
 * `type`/`onTypeChange`, offering the three `CatalogSearchType` values
 * ('all' | 'show' | 'movie').
 *
 * The input's accessible name is expected to come from the `search.inputLabel`
 * i18n key (e.g. via the reusable `Field` component, which renders a
 * `<label htmlFor>` wired to the input).
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SearchBar } from '../../src/components/SearchBar.js';
import i18n from '../../src/i18n/index.js';

describe('SearchBar', () => {
  it('should render a search input labelled with the i18n search.inputLabel key', () => {
    render(<SearchBar query="" onQueryChange={vi.fn()} type="all" onTypeChange={vi.fn()} />);

    expect(screen.getByRole('searchbox', { name: i18n.t('search.inputLabel') })).toBeInTheDocument();
  });

  it('should display the given query value in the input', () => {
    render(<SearchBar query="thrones" onQueryChange={vi.fn()} type="all" onTypeChange={vi.fn()} />);

    expect(screen.getByRole('searchbox')).toHaveValue('thrones');
  });

  it('should call onQueryChange with the new value when the user types', async () => {
    const onQueryChange = vi.fn();
    const user = userEvent.setup();

    render(<SearchBar query="" onQueryChange={onQueryChange} type="all" onTypeChange={vi.fn()} />);
    await user.type(screen.getByRole('searchbox'), 'a');

    expect(onQueryChange).toHaveBeenCalledWith('a');
  });

  it('should offer "all", "show" and "movie" as type filter options, with the current type selected', () => {
    render(<SearchBar query="" onQueryChange={vi.fn()} type="all" onTypeChange={vi.fn()} />);

    const select = screen.getByRole('combobox');
    const optionValues = screen.getAllByRole('option').map((option) => option.getAttribute('value'));

    expect(optionValues).toEqual(expect.arrayContaining(['all', 'show', 'movie']));
    expect(select).toHaveValue('all');
  });

  it('should call onTypeChange with the newly selected type when the type filter changes', async () => {
    const onTypeChange = vi.fn();
    const user = userEvent.setup();

    render(<SearchBar query="" onQueryChange={vi.fn()} type="all" onTypeChange={onTypeChange} />);
    await user.selectOptions(screen.getByRole('combobox'), 'show');

    expect(onTypeChange).toHaveBeenCalledWith('show');
  });
});
