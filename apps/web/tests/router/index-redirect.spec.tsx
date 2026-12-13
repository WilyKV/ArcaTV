/** The public landing page and the signed-in entry point use the same URL. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryHistory, createRouter, RouterProvider, type AnyRouter } from '@tanstack/react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { routeTree } from '../../src/router.js';
import i18n from '../../src/i18n/index.js';

type AuthStatus = 'authenticated' | 'unauthenticated';

function renderAtPath(status: AuthStatus, initialEntry: string): AnyRouter {
  const history = createMemoryHistory({ initialEntries: [initialEntry] });
  const router = createRouter({
    routeTree,
    history,
    context: { auth: { status } },
  });

  render(<RouterProvider router={router} />);

  return router;
}

describe('router index redirect', () => {
  afterEach(() => {
    cleanup();
  });

  it('should redirect an authenticated user from / to /profile', async () => {
    const router = renderAtPath('authenticated', '/');

    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  });

  it('displays the public overview with a link to private sign-in', async () => {
    const router = renderAtPath('unauthenticated', '/');

    expect(await screen.findByRole('heading', { name: i18n.t('landing.title') })).toBeVisible();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByText(i18n.t('landing.access'))).toBeVisible();
    expect(screen.getByRole('link', { name: i18n.t('landing.signIn') })).toHaveAttribute('href', '/login');
  });

  it('filters the fictional library and displays episode progress for series', async () => {
    const user = userEvent.setup();
    const router = renderAtPath('unauthenticated', '/');
    const preview = within(await screen.findByRole('region', { name: i18n.t('landing.preview') }));
    const movieFilter = preview.getByRole('button', { name: i18n.t('media.filter.movies') });
    const seriesFilter = preview.getByRole('button', { name: i18n.t('media.filter.shows') });

    expect(preview.getAllByRole('listitem')).toHaveLength(4);
    await user.click(movieFilter);
    expect(movieFilter).toHaveAttribute('aria-pressed', 'true');
    expect(preview.getAllByRole('listitem')).toHaveLength(2);
    expect(preview.queryByRole('progressbar')).not.toBeInTheDocument();

    await user.click(seriesFilter);
    expect(preview.getByRole('progressbar', { name: i18n.t('landing.previewSeries') })).toHaveAttribute('aria-valuenow', '6');
    expect(preview.queryByText(i18n.t('landing.previewMovie'))).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });
});
