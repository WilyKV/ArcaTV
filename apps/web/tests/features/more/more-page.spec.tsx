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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import i18n from '../../../src/i18n/index.js';

// RED — PWA install visibility: MorePage must render <InstallButton />
// (src/features/pwa/InstallButton.tsx, new) so the install affordance is
// reachable on mobile, where the header install button (AppShell) is
// hidden. The hook it depends on (src/features/pwa/use-install-prompt.ts)
// is mocked here — its own beforeinstallprompt/appinstalled capture logic
// is covered by tests/features/pwa/use-install-prompt.spec.tsx — defaulting
// to `canInstall: false` so the pre-existing tests below stay unaffected
// (mirrors the InstallButton "renders nothing" contract from
// install-button.spec.tsx). This also means the "exactly 5 links" test
// below still holds: InstallButton renders a <button>, not a <a>/link.
const installPromptMocks = vi.hoisted(() => ({ useInstallPrompt: vi.fn() }));

vi.mock('../../../src/features/pwa/use-install-prompt.js', () => ({
  useInstallPrompt: installPromptMocks.useInstallPrompt,
}));

// MorePage reads useAuth to conditionally show the admin link. Mock it to a
// non-admin user so the base link set (no /admin) is what's asserted below.
vi.mock('../../../src/context/AuthContext.js', () => ({
  useAuth: () => ({ status: 'authenticated', user: { isAdmin: false }, login: vi.fn(), register: vi.fn(), logout: vi.fn() }),
}));

import { MorePage } from '../../../src/features/more/MorePage.js';

describe('MorePage', () => {
  beforeEach(() => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: false, promptInstall: vi.fn() });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });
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

  it('should render a link to /calendar labelled nav.calendar', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.calendar') });
    expect(link).toHaveAttribute('href', '/calendar');
  });

  it('should render a link to /blind-test labelled nav.blindTest', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.blindTest') });
    expect(link).toHaveAttribute('href', '/blind-test');
  });

  it('should render a link to /profile labelled nav.profile', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.profile') });
    expect(link).toHaveAttribute('href', '/profile');
  });

  it('should render a link to /settings labelled nav.settings', () => {
    render(<MorePage />);

    const link = screen.getByRole('link', { name: i18n.t('nav.settings') });
    expect(link).toHaveAttribute('href', '/settings');
  });

  it('should render exactly 10 links', () => {
    render(<MorePage />);

    expect(screen.getAllByRole('link')).toHaveLength(10);
  });

  // RED — PWA install visibility. Green wires <InstallButton /> into
  // src/features/more/MorePage.tsx.
  it('should render the InstallButton when an install prompt is available', () => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: true, promptInstall: vi.fn() });

    render(<MorePage />);

    expect(screen.getByRole('button', { name: i18n.t('pwa.install') })).toBeInTheDocument();
  });

  it('should not render an install button when no install prompt is available', () => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: false, promptInstall: vi.fn() });

    render(<MorePage />);

    expect(screen.queryByRole('button', { name: i18n.t('pwa.install') })).not.toBeInTheDocument();
  });
});
