/**
 * RED phase — mobile "More" tab page (5th bottom-nav tab, TV Time style).
 *
 * Production code under test does not exist yet:
 *   - src/features/more/MorePage.tsx (new: lists the secondary pages behind
 *     the "Autre" bottom-nav tab)
 *   - the `more.title` i18n key (fr/en) — the other labels reused here
 *     (`nav.library`, `nav.favorites`, `nav.lists`, `nav.import`,
 *     `nav.stats`) already exist in both locales.
 *
 * Markup contract assumed by these tests: a title/heading equal to
 * `t('more.title')`, plus one plain <a href> per secondary page, each
 * labelled with the corresponding existing `nav.*` i18n key.
 *
 * No data hook and no TanStack Link involved, so MorePage is rendered
 * directly, without any Router/QueryClient wrapping — mirrors the
 * "no wrapper needed" pattern already proven by app-shell.spec.tsx /
 * stats-page.spec.tsx, where i18n works without an explicit
 * I18nextProvider.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import i18n from '../../../src/i18n/index.js';

import { MorePage } from '../../../src/features/more/MorePage.js';

describe('MorePage', () => {
  it('should render the page title', () => {
    render(<MorePage />);

    expect(screen.getByText(i18n.t('more.title'))).toBeInTheDocument();
  });

  it('should render a link to /library labelled nav.library', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.library') });
    expect(link).toHaveAttribute('href', '/library');
  });

  it('should render a link to /favorites labelled nav.favorites', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.favorites') });
    expect(link).toHaveAttribute('href', '/favorites');
  });

  it('should render a link to /lists labelled nav.lists', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.lists') });
    expect(link).toHaveAttribute('href', '/lists');
  });

  it('should render a link to /import labelled nav.import', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.import') });
    expect(link).toHaveAttribute('href', '/import');
  });

  it('should render a link to /stats labelled nav.stats', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.stats') });
    expect(link).toHaveAttribute('href', '/stats');
  });

  it('should render exactly 5 links', () => {
    render(<MorePage />);

    expect(screen.getAllByRole('link')).toHaveLength(5);
  });
});
