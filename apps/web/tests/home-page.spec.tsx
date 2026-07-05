import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.js';

describe('App / HomePage smoke test', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            status: 'ok',
            uptimeSeconds: 12.3,
            timestamp: new Date().toISOString(),
          }),
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the home page and reports a healthy API once the health check resolves', async () => {
    render(<App />);

    expect(await screen.findByText('Bienvenue sur Bingelog')).toBeInTheDocument();
    expect(screen.getByText(/Votre bibliothèque de séries et de films/)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('API opérationnelle')).toBeInTheDocument();
    });
  });
});
