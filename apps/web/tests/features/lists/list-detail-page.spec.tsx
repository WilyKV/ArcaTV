/**
 * RED phase — T6c-b (Module C, front, LISTES — page détail /lists/:listId).
 * LAST tranche of Module C.
 *
 * Production code under test does not exist yet:
 *   - src/features/lists/ListDetailPage.tsx
 *
 * Mocking strategy: mock `useList`, `useRemoveListItem`, `useReorderListItems`
 * and `useRenameList` directly (one level above the network/query-cache
 * concerns already covered by tests/features/lists/use-lists.spec.tsx) —
 * mirrors tests/features/lists/lists-page.spec.tsx. A local TanStack memory
 * router provides the `/lists/$listId` route param, same "page-local router"
 * convention as show-fiche-page.spec.tsx / lists-page.spec.tsx.
 *
 * i18n keys these tests expect to exist once Green is implemented:
 *   lists.notFound     — ErrorBanner message on a 404 LIST_NOT_FOUND
 *   lists.removeItem   — accessible name of each item's "remove" button
 *   lists.moveUp       — accessible name of each item's "move up" button
 *   lists.moveDown     — accessible name of each item's "move down" button
 *   lists.saveMarathon       — accessible name of the rename form's submit button
 *   lists.emptyItems   — message shown when the list has no items
 *   lists.nameLabel    — REUSED from the T6c-a create-list form, labels the
 *                        rename form's name field too (no clash: ListsPage's
 *                        create form and ListDetailPage's rename form are
 *                        never mounted together)
 *   errors.generic     (already exists) — non-404 error banner
 *
 * Reordering contract: items are rendered sorted by `position` ASCENDING
 * regardless of the array order returned by the query (defensive sort — the
 * sample data below deliberately returns items out of position order to
 * force this). "Monter" (move up) / "Descendre" (move down) compute a new
 * `orderedItemIds` array by swapping the clicked item with its immediate
 * neighbour in position order, then call
 * `useReorderListItems(listId).mutate(newOrderedItemIds)`. The first item's
 * "Monter" and the last item's "Descendre" are disabled.
 *
 * DOM-order assumption: these tests assume items are rendered in an order
 * that respects `position` ascending (verified via `document.body.textContent`
 * indices, so it doesn't matter whether the developer wraps rows in `<li>`,
 * `<tr>`, or plain `<div>`s) and that per-item buttons (`moveUp`/`moveDown`/
 * `removeItem`) appear in that same item order in the accessibility tree, so
 * `getAllByRole(...)` indices line up with position order (index 0 = first
 * item by position, etc).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProblemDetails, type ListDetailResponse, type ListItemResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';
import { ApiError } from '../../../src/lib/api/errors.js';

interface UseListResult {
  readonly data: ListDetailResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface RenameInput {
  readonly name: string;
  readonly description?: string;
}

interface UseRemoveListItemResult {
  readonly mutate: (itemId: string) => void;
  readonly isPending: boolean;
}

interface UseReorderListItemsResult {
  readonly mutate: (orderedItemIds: string[]) => void;
  readonly isPending: boolean;
}

interface UseRenameListResult {
  readonly mutate: (input: RenameInput) => void;
  readonly isPending: boolean;
  readonly reset: () => void;
}

const useListMock = vi.hoisted(() => vi.fn<(listId: string) => UseListResult>());
const useRemoveListItemMock = vi.hoisted(() => vi.fn<(listId: string) => UseRemoveListItemResult>());
const useReorderListItemsMock = vi.hoisted(() => vi.fn<(listId: string) => UseReorderListItemsResult>());
const useRenameListMock = vi.hoisted(() => vi.fn<(listId: string) => UseRenameListResult>());

vi.mock('../../../src/features/lists/hooks/use-lists.js', () => ({
  useList: useListMock,
  useRemoveListItem: useRemoveListItemMock,
  useReorderListItems: useReorderListItemsMock,
  useRenameList: useRenameListMock,
}));

// Imported after the mocks above so ListDetailPage resolves the mocked hooks.
import { ListDetailPage } from '../../../src/features/lists/ListDetailPage.js';

const LIST_ID = '99999999-9999-4999-8999-999999999999';

function createTestRouter(listId: string): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const listDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/lists/$listId',
    component: ListDetailPage,
  });
  const routeTree = rootRoute.addChildren([listDetailRoute]);
  const history = createMemoryHistory({ initialEntries: [`/lists/${listId}`] });
  return createRouter({ routeTree, history });
}

function renderListDetailPage(listId: string = LIST_ID): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createTestRouter(listId);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const itemAlpha: ListItemResponse = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Alpha Show',
  posterPath: '/alpha.jpg',
  position: 0,
  addedAt: new Date().toISOString(),
};

const itemBeta: ListItemResponse = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  mediaType: 'movie',
  tmdbId: 603,
  title: 'Beta Movie',
  posterPath: '/beta.jpg',
  position: 1,
  addedAt: new Date().toISOString(),
};

const itemGamma: ListItemResponse = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  mediaType: 'show',
  tmdbId: 1400,
  title: 'Gamma Show',
  posterPath: '/gamma.jpg',
  position: 2,
  addedAt: new Date().toISOString(),
};

function buildList(items: ListItemResponse[], overrides: Partial<ListDetailResponse> = {}): ListDetailResponse {
  return {
    id: LIST_ID,
    name: 'My Watchlist',
    description: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    items,
    ...overrides,
  };
}

function pendingState(): UseListResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successState(list: ListDetailResponse): UseListResult {
  return { data: list, isPending: false, isError: false, error: null };
}

function notFoundErrorState(): UseListResult {
  return {
    data: undefined,
    isPending: false,
    isError: true,
    error: new ApiError(createProblemDetails({ title: 'Not Found', status: 404, code: 'LIST_NOT_FOUND' })),
  };
}

function genericErrorState(): UseListResult {
  return {
    data: undefined,
    isPending: false,
    isError: true,
    error: new ApiError(createProblemDetails({ title: 'Internal Server Error', status: 500 })),
  };
}

function idleRemoveMutation(mutate: (itemId: string) => void = vi.fn()): UseRemoveListItemResult {
  return { mutate, isPending: false };
}

function idleReorderMutation(mutate: (orderedItemIds: string[]) => void = vi.fn()): UseReorderListItemsResult {
  return { mutate, isPending: false };
}

function idleRenameMutation(mutate: (input: RenameInput) => void = vi.fn()): UseRenameListResult {
  return { mutate, isPending: false, reset: vi.fn() };
}

describe('ListDetailPage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows numbered entries, viewing status, partial duration, and the link to the selected season', async () => {
    useListMock.mockReturnValue(successState(buildList([
      { ...itemBeta, viewing: { status: 'COMPLETED', totalUnits: 1, watchedUnits: 1, knownMinutes: 120, missingDurationCount: 0 } },
      { ...itemAlpha, seasonNumber: 2, viewing: { status: 'WATCHING', totalUnits: 3, watchedUnits: 1, knownMinutes: 45, missingDurationCount: 2 } },
    ])));
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());
    renderListDetailPage();

    expect(await screen.findByRole('link', { name: /Alpha Show Saison 2/ })).toHaveAttribute('href', '/shows/1399#season-2');
    expect(screen.getAllByRole('listitem').map((item) => item.textContent?.trim().slice(0, 10))).toEqual(['Position 1', 'Position 2']);
    expect(screen.getByText('Au moins 2 h 45 min')).toBeInTheDocument();
    expect(screen.getByText('50 % vus')).toBeInTheDocument();
    expect(screen.getByText('50 % à voir')).toBeInTheDocument();
    expect(screen.getByText('En cours')).toBeInTheDocument();
    expect(screen.getByText('1/3 épisodes vus')).toBeInTheDocument();
  });

  it('should call useList with the listId route param', async () => {
    useListMock.mockReturnValue(pendingState());
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());

    renderListDetailPage(LIST_ID);

    await waitFor(() => expect(useListMock).toHaveBeenCalledWith(LIST_ID));
  });

  it('should call useRemoveListItem, useReorderListItems and useRenameList with the listId route param', async () => {
    useListMock.mockReturnValue(successState(buildList([])));
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());

    renderListDetailPage(LIST_ID);

    await waitFor(() => {
      expect(useRemoveListItemMock).toHaveBeenCalledWith(LIST_ID);
      expect(useReorderListItemsMock).toHaveBeenCalledWith(LIST_ID);
      expect(useRenameListMock).toHaveBeenCalledWith(LIST_ID);
    });
  });

  it('should show a spinner while the list query is pending', async () => {
    useListMock.mockReturnValue(pendingState());
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());

    renderListDetailPage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render the "not found" ErrorBanner message when the query fails with a 404 LIST_NOT_FOUND', async () => {
    useListMock.mockReturnValue(notFoundErrorState());
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());

    renderListDetailPage();

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(i18n.t('lists.notFound'));
  });

  it('should render the generic error message for a non-404 failure', async () => {
    useListMock.mockReturnValue(genericErrorState());
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());

    renderListDetailPage();

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(i18n.t('errors.generic'));
  });

  it('should render the list name on success', async () => {
    useListMock.mockReturnValue(successState(buildList([itemAlpha, itemBeta, itemGamma])));
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());

    renderListDetailPage();

    expect(await screen.findByText('My Watchlist')).toBeInTheDocument();
  });

  it('should render the list description when present', async () => {
    useListMock.mockReturnValue(
      successState(buildList([itemAlpha, itemBeta, itemGamma], { description: 'Weekend picks' })),
    );
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());

    renderListDetailPage();

    expect(await screen.findByText('Weekend picks')).toBeInTheDocument();
  });

  it('should render the EmptyState message when the list has no items', async () => {
    useListMock.mockReturnValue(successState(buildList([])));
    useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
    useReorderListItemsMock.mockReturnValue(idleReorderMutation());
    useRenameListMock.mockReturnValue(idleRenameMutation());

    renderListDetailPage();

    expect(await screen.findByText(i18n.t('lists.emptyItems'))).toBeInTheDocument();
  });

  describe('with items (deliberately returned out of position order)', () => {
    function renderWithItems(): void {
      // Array order is [Beta(1), Alpha(0), Gamma(2)] on purpose: production
      // code must sort by `position` ASC before rendering, not trust the
      // array order.
      useListMock.mockReturnValue(successState(buildList([itemBeta, itemAlpha, itemGamma])));
      useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
      useReorderListItemsMock.mockReturnValue(idleReorderMutation());
      useRenameListMock.mockReturnValue(idleRenameMutation());
      renderListDetailPage();
    }

    it('should render items ordered by position ascending, not by array order', async () => {
      renderWithItems();

      await screen.findByText('Alpha Show');
      const text = document.body.textContent ?? '';
      const alphaIndex = text.indexOf('Alpha Show');
      const betaIndex = text.indexOf('Beta Movie');
      const gammaIndex = text.indexOf('Gamma Show');

      expect(alphaIndex).toBeGreaterThanOrEqual(0);
      expect(alphaIndex).toBeLessThan(betaIndex);
      expect(betaIndex).toBeLessThan(gammaIndex);
    });

    it('should render each item poster with alt=title, its title, and a link to its fiche page', async () => {
      renderWithItems();

      await screen.findByText('Alpha Show');
      expect(screen.getByAltText('Alpha Show')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: new RegExp('Alpha Show') })).toHaveAttribute(
        'href',
        `/shows/${itemAlpha.tmdbId}`,
      );
      expect(screen.getByAltText('Beta Movie')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: new RegExp('Beta Movie') })).toHaveAttribute(
        'href',
        `/movies/${itemBeta.tmdbId}`,
      );
    });

    it('should render a "remove" button for each item', async () => {
      renderWithItems();

      await screen.findByText('Alpha Show');
      const removeButtons = screen.getAllByRole('button', { name: i18n.t('lists.removeItem') });
      expect(removeButtons).toHaveLength(3);
    });

    it('should call useRemoveListItem(listId).mutate with the item id when its remove button is clicked', async () => {
      const mutate = vi.fn();
      useListMock.mockReturnValue(successState(buildList([itemBeta, itemAlpha, itemGamma])));
      useRemoveListItemMock.mockReturnValue(idleRemoveMutation(mutate));
      useReorderListItemsMock.mockReturnValue(idleReorderMutation());
      useRenameListMock.mockReturnValue(idleRenameMutation());
      const user = userEvent.setup();

      renderListDetailPage();

      await screen.findByText('Alpha Show');
      // index 1 == Beta Movie in position order (Alpha, Beta, Gamma)
      const removeButtons = screen.getAllByRole('button', { name: i18n.t('lists.removeItem') });
      await user.click(removeButtons[1]!);

      expect(mutate).toHaveBeenCalledWith(itemBeta.id);
    });

    it('should disable "Monter" (move up) on the first item and "Descendre" (move down) on the last item', async () => {
      renderWithItems();

      await screen.findByText('Alpha Show');
      const moveUpButtons = screen.getAllByRole('button', { name: i18n.t('lists.moveUp') });
      const moveDownButtons = screen.getAllByRole('button', { name: i18n.t('lists.moveDown') });

      expect(moveUpButtons).toHaveLength(3);
      expect(moveDownButtons).toHaveLength(3);
      expect(moveUpButtons[0]).toBeDisabled(); // Alpha (first, position 0)
      expect(moveDownButtons[2]).toBeDisabled(); // Gamma (last, position 2)
      expect(moveUpButtons[2]).not.toBeDisabled(); // Gamma can still move up
      expect(moveDownButtons[0]).not.toBeDisabled(); // Alpha can still move down
    });

    it(
      'should call useReorderListItems(listId).mutate with the ids swapped [Beta, Alpha, Gamma] ' +
        'when "Monter" is clicked on the second item (Beta)',
      async () => {
        const mutate = vi.fn();
        useListMock.mockReturnValue(successState(buildList([itemBeta, itemAlpha, itemGamma])));
        useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
        useReorderListItemsMock.mockReturnValue(idleReorderMutation(mutate));
        useRenameListMock.mockReturnValue(idleRenameMutation());
        const user = userEvent.setup();

        renderListDetailPage();

        await screen.findByText('Alpha Show');
        const moveUpButtons = screen.getAllByRole('button', { name: i18n.t('lists.moveUp') });
        await user.click(moveUpButtons[1]!); // Beta is index 1 in position order

        expect(mutate).toHaveBeenCalledWith([itemBeta.id, itemAlpha.id, itemGamma.id]);
      },
    );

    it(
      'should call useReorderListItems(listId).mutate with the same swapped ids [Beta, Alpha, Gamma] ' +
        'when "Descendre" is clicked on the first item (Alpha)',
      async () => {
        const mutate = vi.fn();
        useListMock.mockReturnValue(successState(buildList([itemBeta, itemAlpha, itemGamma])));
        useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
        useReorderListItemsMock.mockReturnValue(idleReorderMutation(mutate));
        useRenameListMock.mockReturnValue(idleRenameMutation());
        const user = userEvent.setup();

        renderListDetailPage();

        await screen.findByText('Alpha Show');
        const moveDownButtons = screen.getAllByRole('button', { name: i18n.t('lists.moveDown') });
        await user.click(moveDownButtons[0]!); // Alpha is index 0 in position order

        expect(mutate).toHaveBeenCalledWith([itemBeta.id, itemAlpha.id, itemGamma.id]);
      },
    );

    it(
      'should call useReorderListItems(listId).mutate with [Alpha, Gamma, Beta] when "Descendre" ' +
        'is clicked on the middle item (Beta)',
      async () => {
        const mutate = vi.fn();
        useListMock.mockReturnValue(successState(buildList([itemBeta, itemAlpha, itemGamma])));
        useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
        useReorderListItemsMock.mockReturnValue(idleReorderMutation(mutate));
        useRenameListMock.mockReturnValue(idleRenameMutation());
        const user = userEvent.setup();

        renderListDetailPage();

        await screen.findByText('Alpha Show');
        const moveDownButtons = screen.getAllByRole('button', { name: i18n.t('lists.moveDown') });
        await user.click(moveDownButtons[1]!); // Beta is index 1 in position order

        expect(mutate).toHaveBeenCalledWith([itemAlpha.id, itemGamma.id, itemBeta.id]);
      },
    );
  });

  describe('rename form', () => {
    it('should render a rename control pre-filled with the current name and a submit button', async () => {
      useListMock.mockReturnValue(successState(buildList([itemAlpha])));
      useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
      useReorderListItemsMock.mockReturnValue(idleReorderMutation());
      useRenameListMock.mockReturnValue(idleRenameMutation());

      renderListDetailPage();

      await userEvent.click(await screen.findByText(i18n.t('lists.editMarathon')));
      const nameInput = await screen.findByLabelText(i18n.t('lists.nameLabel'));
      expect(nameInput).toHaveValue('My Watchlist');
      expect(screen.getByRole('button', { name: i18n.t('lists.saveMarathon') })).toBeInTheDocument();
    });

    it('should call useRenameList(listId).mutate with the new name when the rename form is submitted', async () => {
      const mutate = vi.fn();
      useListMock.mockReturnValue(successState(buildList([itemAlpha])));
      useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
      useReorderListItemsMock.mockReturnValue(idleReorderMutation());
      useRenameListMock.mockReturnValue(idleRenameMutation(mutate));
      const user = userEvent.setup();

      renderListDetailPage();

      await userEvent.click(await screen.findByText(i18n.t('lists.editMarathon')));
      const nameInput = await screen.findByLabelText(i18n.t('lists.nameLabel'));
      await user.clear(nameInput);
      await user.type(nameInput, 'Renamed List');
      await user.click(screen.getByRole('button', { name: i18n.t('lists.saveMarathon') }));

      await waitFor(() => expect(mutate.mock.calls[0]?.[0]).toEqual({ name: 'Renamed List' }));
    });

    it('should not call mutate and should show a validation alert when the new name is emptied', async () => {
      const mutate = vi.fn();
      useListMock.mockReturnValue(successState(buildList([itemAlpha])));
      useRemoveListItemMock.mockReturnValue(idleRemoveMutation());
      useReorderListItemsMock.mockReturnValue(idleReorderMutation());
      useRenameListMock.mockReturnValue(idleRenameMutation(mutate));
      const user = userEvent.setup();

      renderListDetailPage();

      await userEvent.click(await screen.findByText(i18n.t('lists.editMarathon')));
      const nameInput = await screen.findByLabelText(i18n.t('lists.nameLabel'));
      await user.clear(nameInput);
      await user.click(screen.getByRole('button', { name: i18n.t('lists.saveMarathon') }));

      await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
      expect(mutate).not.toHaveBeenCalled();
    });
  });
});
