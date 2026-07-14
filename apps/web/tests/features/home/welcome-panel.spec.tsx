/**
 * WelcomePanel — first-connection / onboarding screen. The waitlist client is
 * mocked; rendered within a QueryClient (it uses useMutation + BackupSection).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const waitlistMocks = vi.hoisted(() => ({
  joinWaitlist: vi.fn<(email: string, locale?: string) => Promise<{ ok: true }>>(),
}));

vi.mock('../../../src/lib/api/endpoints/waitlist.api.js', () => waitlistMocks);

import i18n from '../../../src/i18n/index.js';
import { WelcomePanel } from '../../../src/features/home/WelcomePanel.js';

function wrap(node: ReactNode): JSX.Element {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>;
}

describe('WelcomePanel', () => {
  afterEach(() => vi.clearAllMocks());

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

  it('submits the waitlist e-mail and shows a confirmation', async () => {
    waitlistMocks.joinWaitlist.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(wrap(<WelcomePanel />));

    await user.type(screen.getByPlaceholderText(i18n.t('home.welcome.cloud.emailPlaceholder')), 'fan@example.com');
    await user.click(screen.getByRole('button', { name: i18n.t('home.welcome.cloud.submit') }));

    await waitFor(() => expect(screen.getByText(i18n.t('home.welcome.cloud.success'))).toBeInTheDocument());
    expect(waitlistMocks.joinWaitlist).toHaveBeenCalledWith('fan@example.com', expect.any(String));
  });

  it('shows an error when the waitlist submission fails', async () => {
    waitlistMocks.joinWaitlist.mockRejectedValue(new Error('boom'));
    const user = userEvent.setup();
    render(wrap(<WelcomePanel />));

    await user.type(screen.getByPlaceholderText(i18n.t('home.welcome.cloud.emailPlaceholder')), 'fan@example.com');
    await user.click(screen.getByRole('button', { name: i18n.t('home.welcome.cloud.submit') }));

    await waitFor(() => expect(screen.getByText(i18n.t('home.welcome.cloud.error'))).toBeInTheDocument());
  });
});
