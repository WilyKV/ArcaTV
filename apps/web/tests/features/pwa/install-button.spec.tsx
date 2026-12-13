/**
 * RED phase — PWA install visibility: InstallButton.
 *
 * Production code under test does not exist yet:
 *   - src/features/pwa/InstallButton.tsx (new)
 *   - the `pwa.install` i18n key (fr/en) — Green must add it to both
 *     locales; until then `i18n.t('pwa.install')` resolves to the literal
 *     key string, which is exactly why this spec goes red today (the
 *     component doesn't exist yet, so nothing matches that accessible name
 *     either way).
 *
 * Mocking strategy: mock `use-install-prompt` directly (one level below the
 * component under test), mirroring the "mock the direct dependency" pattern
 * used across this suite (e.g. tests/features/tracking/use-progress.spec.tsx
 * mocks the API layer one level below the hook). This keeps the component
 * spec focused on the canInstall -> render contract and the promptInstall
 * wiring, independent of the hook's own beforeinstallprompt/appinstalled
 * capture logic (covered separately in use-install-prompt.spec.tsx).
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import i18n from '../../../src/i18n/index.js';

const installPromptMocks = vi.hoisted(() => ({
  useInstallPrompt: vi.fn(),
}));

vi.mock('../../../src/features/pwa/use-install-prompt.js', () => ({
  useInstallPrompt: installPromptMocks.useInstallPrompt,
}));

// Imported after the mock above so InstallButton resolves the mocked hook.
import { InstallButton } from '../../../src/features/pwa/InstallButton.js';

describe('InstallButton', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render nothing when canInstall is false', () => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: false, promptInstall: vi.fn() });

    const { container } = render(<InstallButton />);

    expect(container).toBeEmptyDOMElement();
  });

  it('should not render a button when canInstall is false', () => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: false, promptInstall: vi.fn() });

    render(<InstallButton />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('should render an accessible button labelled pwa.install when canInstall is true', () => {
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: true, promptInstall: vi.fn() });

    render(<InstallButton />);

    expect(screen.getByRole('button', { name: i18n.t('pwa.install') })).toBeInTheDocument();
  });

  it('should call promptInstall when the button is clicked', async () => {
    const user = userEvent.setup();
    const promptInstall = vi.fn().mockResolvedValue(undefined);
    installPromptMocks.useInstallPrompt.mockReturnValue({ canInstall: true, promptInstall });

    render(<InstallButton />);
    await user.click(screen.getByRole('button', { name: i18n.t('pwa.install') }));

    expect(promptInstall).toHaveBeenCalledTimes(1);
  });
});
