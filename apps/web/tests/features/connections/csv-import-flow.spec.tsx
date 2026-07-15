import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MediaSearchResult, SearchCatalogResult } from '@arcatv/shared';

const searchCatalogMock = vi.hoisted(() => vi.fn());
const addTrackedItemMock = vi.hoisted(() => vi.fn());

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => ({ searchCatalog: searchCatalogMock }));
vi.mock('../../../src/lib/api/endpoints/tracking.storage.js', () => ({ addTrackedItem: addTrackedItemMock }));

import i18n from '../../../src/i18n/index.js';
import { CsvImportFlow } from '../../../src/features/connections/components/CsvImportFlow.js';

function withClient(node: ReactNode): JSX.Element {
  return <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>;
}

function hit(overrides: Partial<MediaSearchResult>): MediaSearchResult {
  return { tmdbId: 1, title: 'X', originalTitle: null, year: 2020, posterPath: null, mediaType: 'SHOW', ...overrides };
}
function result(results: MediaSearchResult[]): SearchCatalogResult {
  return { page: 1, totalPages: 1, totalResults: results.length, results };
}

function csvFile(text: string): File {
  return new File([text], 'history.csv', { type: 'text/csv' });
}

describe('CsvImportFlow', () => {
  afterEach(() => vi.clearAllMocks());

  it('resolves titles, shows the review, and imports selected ones as completed', async () => {
    searchCatalogMock.mockImplementation((q: { query: string }) =>
      Promise.resolve(
        q.query === 'The Gray Man'
          ? result([hit({ tmdbId: 42, title: 'The Gray Man', mediaType: 'MOVIE', year: 2022 })])
          : result([]),
      ),
    );
    addTrackedItemMock.mockResolvedValue({});
    const user = userEvent.setup();

    render(withClient(<CsvImportFlow />));

    await user.upload(
      screen.getByLabelText(i18n.t('connections.csv.selectFile')),
      csvFile('Title,Date\n"The Gray Man","3/2/23"\n"Unknown Xyz","1/1/23"'),
    );

    // Matched title appears in the review step.
    await waitFor(() => expect(screen.getByText('The Gray Man')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: i18n.t('connections.csv.import', { count: 1 }) }));

    await waitFor(() => expect(addTrackedItemMock).toHaveBeenCalledTimes(1));
    expect(addTrackedItemMock).toHaveBeenCalledWith({ tmdbId: 42, mediaType: 'movie', status: 'COMPLETED' });
  });
});
