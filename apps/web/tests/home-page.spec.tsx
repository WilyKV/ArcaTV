import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Side-effect import: initialises the global i18next instance the same way
// `src/App.tsx` does. `HomePage` reads translations through `useTranslation()`
// off this singleton, so it must be initialised before the first render.
import '../src/i18n/index.js';
import fr from '../src/i18n/locales/fr.json';
import { HomePage } from '../src/pages/HomePage.js';
import { jsonResponse, mockFetch, problemResponse } from './helpers/fetch.js';

/**
 * `HomePage` only needs a query client from its tree (it calls `useHealth()`,
 * which is a `useQuery`). It does NOT need the router or any auth context,
 * so it is rendered in isolation here instead of through `<App />` — this
 * keeps the spec independent of how `App.tsx` composes its providers
 * (router, future `AuthProvider`, loading splash, etc.).
 */
function renderHomePage(): ReturnType<typeof render> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }

  return render(<HomePage />, { wrapper: Wrapper });
}

describe('HomePage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should render the title and subtitle when mounted', () => {
    mockFetch({ 'GET /health': jsonResponse(200, { status: 'ok', uptimeSeconds: 12.3, timestamp: new Date().toISOString() }) });

    renderHomePage();

    expect(screen.getByText(fr.home.title)).toBeInTheDocument();
    expect(screen.getByText(fr.home.subtitle)).toBeInTheDocument();
  });

  it('should show a loading status while the health check request is in flight', () => {
    mockFetch({ 'GET /health': jsonResponse(200, { status: 'ok', uptimeSeconds: 12.3, timestamp: new Date().toISOString() }) });

    renderHomePage();

    // Asserted synchronously (no await): the mocked fetch promise has not
    // resolved yet at this point, so the query is still pending.
    expect(screen.getByRole('status')).toHaveTextContent(fr.health.loading);
  });

  it('should show that the API is operational when the health check resolves successfully', async () => {
    mockFetch({ 'GET /health': jsonResponse(200, { status: 'ok', uptimeSeconds: 12.3, timestamp: new Date().toISOString() }) });

    renderHomePage();

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(fr.health.ok);
    });
  });

  it('should show that the API is unavailable when the health check response is not ok', async () => {
    mockFetch({ 'GET /health': problemResponse(503, { title: 'Service Unavailable' }) });

    renderHomePage();

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(fr.health.error);
    });
  });
});
