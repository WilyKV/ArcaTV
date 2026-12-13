import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import i18n from '../../../src/i18n/index.js';
import { WelcomePanel } from '../../../src/features/home/WelcomePanel.js';

function wrap(node: ReactNode): JSX.Element {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>;
}

describe('WelcomePanel', () => {
  it('renders the purpose, import and explore CTAs', () => {
    render(wrap(<WelcomePanel />));

    expect(screen.getByText(i18n.t('home.welcome.title'))).toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links.some((l) => l.getAttribute('href') === '/import')).toBe(true);
    expect(links.some((l) => l.getAttribute('href') === '/search')).toBe(true);
  });

  it('shows the "Get started" button only when onDismiss is provided, and calls it', async () => {
    const onDismiss = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(wrap(<WelcomePanel />));
    expect(screen.queryByRole('button', { name: i18n.t('home.welcome.start') })).not.toBeInTheDocument();

    rerender(wrap(<WelcomePanel onDismiss={onDismiss} />));
    await user.click(screen.getByRole('button', { name: i18n.t('home.welcome.start') }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

});
