/**
 * RED phase — T6c-a (Module C, front, LISTES — page /lists).
 *
 * Production code under test does not exist yet:
 *   - src/features/lists/ListsPage.tsx
 *
 * Scope reminder: T6c-a covers ONLY listing/creating/deleting lists on this
 * page. The list detail page (/lists/:listId) and the "add to list from a
 * fiche" integration are T6c-b — out of scope here. Links produced by this
 * page merely point at `/lists/:id` as plain `<a href>` (same convention as
 * FavoritesPage's FavoriteCard — see src/features/favorites/FavoritesPage.tsx
 * and tests/features/favorites/favorites-page.spec.tsx), so no child route
 * needs to be registered in the test-local router to assert on `href`.
 *
 * Mocking strategy: mock `useLists`, `useCreateList` and `useDeleteList`
 * directly (one level above the network/query-cache concerns already covered
 * by tests/features/lists/use-lists.spec.tsx) — mirrors
 * tests/features/favorites/favorites-page.spec.tsx (query hook) and
 * tests/features/auth/register-page.spec.tsx (mutation hook + form
 * validation via a shared zod schema).
 *
 * i18n keys these tests expect to exist once Green is implemented:
 *   lists.title             — page heading
 *   lists.emptyTitle        — EmptyState title when there are no lists
 *   lists.emptyDescription  — EmptyState description (optional, not asserted here)
 *   lists.itemCount         — interpolated with {{count}}, shown per list row
 *   lists.delete            — accessible name of each list's delete button
 *   lists.nameLabel         — label of the create-form's name field
 *   lists.descriptionLabel  — label of the create-form's optional description field
 *   lists.create            — accessible name of the create-form's submit button
 *   errors.generic          — ErrorBanner message when useLists() errors
 *
 * Form validation: the create form validates client-side against
 * `createListSchema` (name required, 1..100 chars after trim) before calling
 * `useCreateList().mutate(...)` — same "validate then mutate" shape as
 * RegisterPage's `validateRegisterForm`. On an invalid submit, `mutate` must
 * NOT be called and a `role="alert"` must appear (via `Field`'s built-in
 * error rendering, see src/components/ui/Field.tsx).
 *
 * Successful creation opens the new marathon so the user can add titles.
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
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ListListsResponse, ListResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface UseListsResult {
  readonly data: ListListsResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseCreateListResult {
  readonly mutate: (input: { name: string; description?: string }, options: { onSuccess: (list: ListResponse) => void }) => void;
  readonly isPending: boolean;
  readonly reset: () => void;
}

interface UseDeleteListResult {
  readonly mutate: (listId: string) => void;
  readonly isPending: boolean;
}

const useListsMock = vi.hoisted(() => vi.fn<() => UseListsResult>());
const useCreateListMock = vi.hoisted(() => vi.fn<() => UseCreateListResult>());
const useRenameListMock = vi.hoisted(() => vi.fn<(_listId: string) => UseCreateListResult>());
const useDeleteListMock = vi.hoisted(() => vi.fn<() => UseDeleteListResult>());

vi.mock('../../../src/features/lists/hooks/use-lists.js', () => ({
  useLists: useListsMock,
  useCreateList: useCreateListMock,
  useRenameList: useRenameListMock,
  useDeleteList: useDeleteListMock,
}));

// Imported after the mock above so ListsPage resolves the mocked hooks.
import { ListsPage } from '../../../src/features/lists/ListsPage.js';

function createTestRouter(): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const listsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/lists', component: ListsPage });
  const detailRoute = createRoute({ getParentRoute: () => rootRoute, path: '/lists/$listId', component: () => <p>Marathon prêt</p> });
  const routeTree = rootRoute.addChildren([listsRoute, detailRoute]);
  const history = createMemoryHistory({ initialEntries: ['/lists'] });
  return createRouter({ routeTree, history });
}

function renderListsPage(): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createTestRouter();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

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

function pendingState(): UseListsResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successState(items: ListResponse[]): UseListsResult {
  return { data: { items }, isPending: false, isError: false, error: null };
}

function errorState(): UseListsResult {
  return { data: undefined, isPending: false, isError: true, error: new Error('boom') };
}

describe('ListsPage', () => {
  let createListMutate: ReturnType<typeof vi.fn<UseCreateListResult['mutate']>>;
  let renameListMutate: ReturnType<typeof vi.fn<UseCreateListResult['mutate']>>;
  let deleteListMutate: ReturnType<typeof vi.fn<UseDeleteListResult['mutate']>>;

  beforeEach(() => {
    createListMutate = vi.fn<UseCreateListResult['mutate']>();
    renameListMutate = vi.fn<UseCreateListResult['mutate']>();
    deleteListMutate = vi.fn<UseDeleteListResult['mutate']>();
    useListsMock.mockReturnValue(successState([]));
    useCreateListMock.mockReturnValue({ mutate: createListMutate, isPending: false, reset: vi.fn() });
    useRenameListMock.mockReturnValue({ mutate: renameListMutate, isPending: false, reset: vi.fn() });
    useDeleteListMock.mockReturnValue({ mutate: deleteListMutate, isPending: false });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render the page title', async () => {
    renderListsPage();

    expect(await screen.findByText(i18n.t('lists.title'))).toBeInTheDocument();
  });

  it('should show a spinner while the lists query is pending', async () => {
    useListsMock.mockReturnValue(pendingState());

    renderListsPage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render an ErrorBanner when the query fails', async () => {
    useListsMock.mockReturnValue(errorState());

    renderListsPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('should render an EmptyState when there are no lists', async () => {
    useListsMock.mockReturnValue(successState([]));

    renderListsPage();

    expect(await screen.findByText(i18n.t('lists.emptyTitle'))).toBeInTheDocument();
  });

  it('should render a link to /lists/:id for each list showing its name', async () => {
    useListsMock.mockReturnValue(successState([listA, listB]));

    renderListsPage();

    const linkA = await screen.findByRole('link', { name: new RegExp(listA.name) });
    expect(linkA).toHaveAttribute('href', `/lists/${listA.id}`);
    const linkB = screen.getByRole('link', { name: new RegExp(listB.name) });
    expect(linkB).toHaveAttribute('href', `/lists/${listB.id}`);
  });

  it("should render each list's interpolated item count", async () => {
    useListsMock.mockReturnValue(successState([listA]));

    renderListsPage();

    await screen.findByText(listA.name);
    expect(screen.getByText(i18n.t('lists.itemCount', { count: listA.itemCount }))).toBeInTheDocument();
  });

  it('should render a delete button for each list', async () => {
    useListsMock.mockReturnValue(successState([listA, listB]));

    renderListsPage();

    await screen.findByText(listA.name);
    const deleteButtons = screen.getAllByRole('button', { name: i18n.t('lists.delete') });
    expect(deleteButtons).toHaveLength(2);
  });

  it('should call useDeleteList().mutate with the list id when its delete button is clicked', async () => {
    useListsMock.mockReturnValue(successState([listA, listB]));
    const user = userEvent.setup();

    renderListsPage();

    await screen.findByText(listA.name);
    const deleteButtons = screen.getAllByRole('button', { name: i18n.t('lists.delete') });
    await user.click(deleteButtons[0]!);

    expect(deleteListMutate).toHaveBeenCalledWith(listA.id);
  });

  it('opens the creation dialog from the header and leaves no form at the bottom', async () => {
    renderListsPage();
    const trigger = await screen.findByRole('button', { name: i18n.t('lists.newMarathon') });
    expect(screen.queryByLabelText(i18n.t('lists.nameLabel'))).not.toBeInTheDocument();
    await userEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: i18n.t('lists.newMarathon') });
    expect(within(dialog).getByLabelText(i18n.t('lists.nameLabel'))).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: i18n.t('lists.create') })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: i18n.t('lists.cancel') }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('shows progress for each card and edits the selected marathon in place', async () => {
    useListsMock.mockReturnValue(successState([{ ...listA, progress: { totalUnits: 4, watchedUnits: 3, partial: false } }, listB]));
    renameListMutate.mockImplementation((_input, options) => options.onSuccess(listB));
    const user = userEvent.setup();
    const router = renderListsPage();

    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '75');
    await user.click(screen.getByRole('button', { name: i18n.t('lists.editNamedMarathon', { name: listB.name }) }));
    expect(useRenameListMock).toHaveBeenLastCalledWith(listB.id);
    const dialog = await screen.findByRole('dialog', { name: i18n.t('lists.editMarathon') });
    const name = within(dialog).getByLabelText(i18n.t('lists.nameLabel'));
    expect(name).toHaveValue(listB.name);
    expect(within(dialog).getByLabelText(i18n.t('lists.descriptionLabel'))).toHaveValue(listB.description);
    await user.clear(name);
    await user.type(name, 'Renamed');
    await user.click(within(dialog).getByRole('button', { name: i18n.t('lists.saveMarathon') }));
    expect(renameListMutate.mock.calls[0]?.[0]).toEqual({ name: 'Renamed', description: listB.description });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/lists');
  });

  it('should call useCreateList().mutate with only the name when the description is left empty', async () => {
    const user = userEvent.setup();
    renderListsPage();

    await user.click(await screen.findByRole('button', { name: i18n.t('lists.newMarathon') }));
    await user.type(await screen.findByLabelText(i18n.t('lists.nameLabel')), 'New List');
    await user.click(screen.getByRole('button', { name: i18n.t('lists.create') }));

    await waitFor(() => expect(createListMutate.mock.calls[0]?.[0]).toEqual({ name: 'New List' }));
  });

  it('should call useCreateList().mutate with the name and description when both are filled', async () => {
    const user = userEvent.setup();
    renderListsPage();

    await user.click(await screen.findByRole('button', { name: i18n.t('lists.newMarathon') }));
    await user.type(await screen.findByLabelText(i18n.t('lists.nameLabel')), 'New List');
    await user.type(screen.getByLabelText(i18n.t('lists.descriptionLabel')), 'A short description');
    await user.click(screen.getByRole('button', { name: i18n.t('lists.create') }));

    await waitFor(() =>
      expect(createListMutate.mock.calls[0]?.[0]).toEqual({ name: 'New List', description: 'A short description' }),
    );
  });

  it('opens the new marathon once the creation succeeds', async () => {
    createListMutate.mockImplementation((_input, options) => options.onSuccess(listA));
    const user = userEvent.setup();
    renderListsPage();

    await user.click(await screen.findByRole('button', { name: i18n.t('lists.newMarathon') }));
    const nameInput = await screen.findByLabelText(i18n.t('lists.nameLabel'));
    await user.type(nameInput, 'New List');
    await user.click(screen.getByRole('button', { name: i18n.t('lists.create') }));

    expect(await screen.findByText('Marathon prêt')).toBeInTheDocument();
  });

  it('should not call useCreateList().mutate and should show a validation error when the name is empty', async () => {
    const user = userEvent.setup();
    renderListsPage();

    await user.click(await screen.findByRole('button', { name: i18n.t('lists.newMarathon') }));
    await screen.findByLabelText(i18n.t('lists.nameLabel'));
    await user.click(screen.getByRole('button', { name: i18n.t('lists.create') }));

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(createListMutate).not.toHaveBeenCalled();
  });

  it('should not call useCreateList().mutate when the name is only whitespace', async () => {
    const user = userEvent.setup();
    renderListsPage();

    await user.click(await screen.findByRole('button', { name: i18n.t('lists.newMarathon') }));
    await user.type(await screen.findByLabelText(i18n.t('lists.nameLabel')), '   ');
    await user.click(screen.getByRole('button', { name: i18n.t('lists.create') }));

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(createListMutate).not.toHaveBeenCalled();
  });
});
