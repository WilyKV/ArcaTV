import type { AddListItem, MovieCollection } from '@arcatv/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MarathonTitlePicker } from '../../../src/features/lists/components/MarathonTitlePicker.js';
import i18n from '../../../src/i18n/index.js';

const mocks = vi.hoisted(() => ({
  searchCollections: vi.fn(), getCollection: vi.fn(), searchCatalog: vi.fn(), getShow: vi.fn(),
  addListItem: vi.fn<(listId: string, input: AddListItem) => Promise<unknown>>(),
}));

vi.mock('../../../src/lib/api/endpoints/collections.api.js', () => ({
  searchCollections: mocks.searchCollections,
  getCollection: mocks.getCollection,
}));
vi.mock('../../../src/lib/api/endpoints/lists.storage.js', () => ({ addListItem: mocks.addListItem }));
vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => ({
  searchCatalog: mocks.searchCatalog, getShow: mocks.getShow,
}));

const franchise: MovieCollection = {
  tmdbId: 321,
  name: 'Saga des îles',
  posterPath: null,
  movies: [11, 12, 13, 14, 15].map((id, index) => ({
    tmdbId: id,
    mediaType: 'MOVIE',
    title: `Épisode ${index + 1}`,
    originalTitle: null,
    year: 2001 + index,
    posterPath: null,
  })),
};

async function openSaga() {
  const close = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MarathonTitlePicker listId="my-list" listName="Marathon Saga des îles" items={[]} onClose={close} />
    </QueryClientProvider>,
  );

  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: i18n.t('lists.fromSaga') }));
  await user.click(await screen.findByRole('button', { name: franchise.name }));
  const choices = await screen.findByRole('list', { name: i18n.t('lists.results') });
  expect(within(choices).getAllByRole('checkbox')).toHaveLength(5);
  await user.click(screen.getByRole('button', { name: i18n.t('lists.selectSaga') }));
  return { user, close };
}

describe('MarathonTitlePicker', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.searchCollections.mockResolvedValue({
      collections: [{ tmdbId: franchise.tmdbId, name: franchise.name, posterPath: null }],
    });
    mocks.getCollection.mockResolvedValue(franchise);
    mocks.addListItem.mockResolvedValue({});
  });

  it('saves selected saga films in order with their French titles', async () => {
    const { user, close } = await openSaga();
    await user.click(screen.getByRole('checkbox', { name: /Épisode 2/ }));
    await user.click(screen.getByRole('button', { name: i18n.t('lists.addSelection', { count: 4 }) }));
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());

    expect(mocks.searchCollections).toHaveBeenCalledWith('Saga des îles', 'fr');
    expect(mocks.addListItem.mock.calls).toEqual(
      franchise.movies.filter((movie) => movie.tmdbId !== 12).map((movie) => [
        'my-list', { tmdbId: movie.tmdbId, mediaType: 'movie', frenchTitle: movie.title },
      ]),
    );
  });

  it('keeps unsaved titles selected after a partial failure', async () => {
    mocks.addListItem.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('Unavailable'));
    const { user, close } = await openSaga();
    await user.click(screen.getByRole('button', { name: i18n.t('lists.addSelection', { count: 5 }) }));
    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('lists.partialAdd'));
    expect(close).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: i18n.t('lists.addSelection', { count: 4 }) }));
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(mocks.addListItem.mock.calls.map((call) => call[1])).toEqual(
      [11, 12, 12, 13, 14, 15].map((tmdbId) => ({
        tmdbId, mediaType: 'movie', frenchTitle: franchise.movies.find((movie) => movie.tmdbId === tmdbId)?.title,
      })),
    );
  });

  it('saves two seasons independently with a film between them', async () => {
    const show = { ...franchise.movies[0]!, tmdbId: 1399, mediaType: 'SHOW', title: 'Une série' };
    const film = { ...franchise.movies[1]!, title: 'Un film' };
    mocks.searchCatalog.mockResolvedValue({ page: 1, totalPages: 1, totalResults: 2, results: [show, film] });
    mocks.getShow.mockResolvedValue({
      seasons: [0, 1, 2].map((seasonNumber) => ({ season: { seasonNumber, posterPath: null }, episodes: [] })),
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const close = vi.fn();
    render(
      <QueryClientProvider client={client}>
        <MarathonTitlePicker listId="my-list" listName="Mon marathon" items={[]} onClose={close} />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox'), 'test');
    await user.click(await screen.findByRole('button', { name: /Choisir les saisons/ }));
    await user.click(await screen.findByRole('checkbox', { name: i18n.t('media.season', { number: 1 }) }));
    await user.click(screen.getByRole('checkbox', { name: /Un film/ }));
    await user.click(screen.getByRole('checkbox', { name: i18n.t('media.season', { number: 2 }) }));
    await user.click(screen.getByRole('button', { name: i18n.t('lists.addSelection', { count: 3 }) }));
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(mocks.addListItem.mock.calls.map(([, item]) => [item.tmdbId, item.seasonNumber])).toEqual([
      [1399, 1], [film.tmdbId, undefined], [1399, 2],
    ]);
  });
});
