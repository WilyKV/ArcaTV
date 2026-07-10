/**
 * RED phase — T6c-b (Module C, front, LISTES — bouton « Ajouter à une
 * liste » sur les fiches média). LAST tranche of Module C.
 *
 * Production code under test does not exist yet:
 *   - src/features/lists/components/AddToListButton.tsx
 *
 * Mocking strategy: mock `useLists` and `useAddListItem` directly via
 * `vi.mock` + `vi.hoisted` — one level above the network/query-cache
 * concerns already covered by tests/features/lists/use-lists.spec.tsx.
 * AddToListButton is an AUTONOMOUS component: its only props are
 * `{ tmdbId, mediaType }`, so its own tests never touch QueryClient/fetch —
 * same convention as favorite-button.spec.tsx / rating-widget.spec.tsx.
 *
 * i18n keys these tests expect to exist once Green is implemented:
 *   lists.chooseList — accessible name of the list-picker <select>
 *   lists.addToList  — accessible name of the "add" submit button
 *   lists.noListsYet — message shown when the user has no lists at all
 *                      (invites list creation; NO select is rendered then)
 *   lists.added      — the post-success confirmation text (role="status")
 *
 * IMPORTANT subtlety (per the task brief): `useAddListItem(listId)` takes the
 * target listId as a HOOK ARGUMENT, not as a mutate-time argument. The
 * component is expected to call `useAddListItem` with the CURRENTLY
 * SELECTED list id on every render (valid under the Rules of Hooks — it's an
 * argument, not a conditional call) and to re-call it with the new id when
 * the selection changes. These tests assert on `useAddListItem`'s call
 * arguments (via `toHaveBeenCalledWith`/`toHaveBeenLastCalledWith`), never on
 * hook call *count*, since re-renders may call it multiple times with the
 * same argument.
 *
 * Default-selection assumption: with lists loaded, the component is expected
 * to default the selection to the FIRST list in `useLists().data.items`
 * (index 0) — mirrored by the "default selection" test below.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AddListItem, ListListsResponse, ListResponse } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';

interface UseListsResult {
  readonly data: ListListsResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseAddListItemResult {
  readonly mutate: (input: AddListItem) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly isSuccess: boolean;
}

const useListsMock = vi.hoisted(() => vi.fn<() => UseListsResult>());
const useAddListItemMock = vi.hoisted(() => vi.fn<(listId: string) => UseAddListItemResult>());

vi.mock('../../../src/features/lists/hooks/use-lists.js', () => ({
  useLists: useListsMock,
  useAddListItem: useAddListItemMock,
}));

// Imported after the mocks above so AddToListButton resolves the mocked hooks.
import { AddToListButton } from '../../../src/features/lists/components/AddToListButton.js';

const listA: ListResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'My Watchlist',
  description: null,
  itemCount: 3,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const listB: ListResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Rainy Day Movies',
  description: 'Cozy picks',
  itemCount: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function pendingListsState(): UseListsResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successListsState(items: ListResponse[]): UseListsResult {
  return { data: { items }, isPending: false, isError: false, error: null };
}

function idleAddListItemMutation(mutate: (input: AddListItem) => void = vi.fn()): UseAddListItemResult {
  return { mutate, isPending: false, isError: false, isSuccess: false };
}

describe('AddToListButton', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should show a spinner while lists are loading, without rendering a select', async () => {
    useListsMock.mockReturnValue(pendingListsState());
    useAddListItemMock.mockReturnValue(idleAddListItemMutation());

    render(<AddToListButton tmdbId={1399} mediaType="show" />);

    expect(await screen.findByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('should render a select populated with one option per list when lists are loaded', async () => {
    useListsMock.mockReturnValue(successListsState([listA, listB]));
    useAddListItemMock.mockReturnValue(idleAddListItemMutation());

    render(<AddToListButton tmdbId={1399} mediaType="show" />);

    const select = await screen.findByRole('combobox', { name: i18n.t('lists.chooseList') });
    const options = within(select).getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent(listA.name);
    expect(options[1]).toHaveTextContent(listB.name);
  });

  it('should render an "add" submit button with the i18n accessible name', async () => {
    useListsMock.mockReturnValue(successListsState([listA]));
    useAddListItemMock.mockReturnValue(idleAddListItemMutation());

    render(<AddToListButton tmdbId={1399} mediaType="show" />);

    expect(await screen.findByRole('button', { name: i18n.t('lists.addToList') })).toBeInTheDocument();
  });

  it('should show the "no lists yet" message and no select when the user has no lists at all', async () => {
    useListsMock.mockReturnValue(successListsState([]));
    useAddListItemMock.mockReturnValue(idleAddListItemMutation());

    render(<AddToListButton tmdbId={1399} mediaType="show" />);

    expect(await screen.findByText(i18n.t('lists.noListsYet'))).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it(
    'should call useAddListItem with the first list id by default and call mutate with ' +
      '{ tmdbId, mediaType } when "Add" is clicked',
    async () => {
      const mutate = vi.fn();
      useListsMock.mockReturnValue(successListsState([listA, listB]));
      useAddListItemMock.mockImplementation(() => idleAddListItemMutation(mutate));
      const user = userEvent.setup();

      render(<AddToListButton tmdbId={1399} mediaType="show" />);

      const addButton = await screen.findByRole('button', { name: i18n.t('lists.addToList') });
      await user.click(addButton);

      expect(useAddListItemMock).toHaveBeenCalledWith(listA.id);
      expect(mutate).toHaveBeenCalledWith({ tmdbId: 1399, mediaType: 'show' });
    },
  );

  it('should forward mediaType "movie" through to the mutation payload', async () => {
    const mutate = vi.fn();
    useListsMock.mockReturnValue(successListsState([listA]));
    useAddListItemMock.mockImplementation(() => idleAddListItemMutation(mutate));
    const user = userEvent.setup();

    render(<AddToListButton tmdbId={603} mediaType="movie" />);

    await user.click(await screen.findByRole('button', { name: i18n.t('lists.addToList') }));

    expect(mutate).toHaveBeenCalledWith({ tmdbId: 603, mediaType: 'movie' });
  });

  it(
    'should call useAddListItem with the newly selected list id, and mutate the same way, ' +
      'after the user changes the select',
    async () => {
      const mutate = vi.fn();
      useListsMock.mockReturnValue(successListsState([listA, listB]));
      useAddListItemMock.mockImplementation(() => idleAddListItemMutation(mutate));
      const user = userEvent.setup();

      render(<AddToListButton tmdbId={1399} mediaType="show" />);

      const select = await screen.findByRole('combobox', { name: i18n.t('lists.chooseList') });
      await user.selectOptions(select, listB.id);

      const addButton = screen.getByRole('button', { name: i18n.t('lists.addToList') });
      await user.click(addButton);

      expect(useAddListItemMock).toHaveBeenLastCalledWith(listB.id);
      expect(mutate).toHaveBeenCalledWith({ tmdbId: 1399, mediaType: 'show' });
    },
  );

  it('should show the add button as busy (aria-busy, disabled) while the mutation is pending', async () => {
    useListsMock.mockReturnValue(successListsState([listA]));
    useAddListItemMock.mockReturnValue({ mutate: vi.fn(), isPending: true, isError: false, isSuccess: false });

    render(<AddToListButton tmdbId={1399} mediaType="show" />);

    const addButton = await screen.findByRole('button', { name: i18n.t('lists.addToList') });
    expect(addButton).toHaveAttribute('aria-busy', 'true');
    expect(addButton).toBeDisabled();
  });

  it('should show an accessible confirmation once the item has been added', async () => {
    useListsMock.mockReturnValue(successListsState([listA]));
    useAddListItemMock.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: false, isSuccess: true });

    render(<AddToListButton tmdbId={1399} mediaType="show" />);

    const confirmation = await screen.findByRole('status', { name: i18n.t('lists.added') });
    expect(confirmation).toBeInTheDocument();
  });
});
