import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { useInstallPrompt } from './use-install-prompt.js';

/**
 * Visible "install this app" affordance. Renders nothing until the browser
 * fires `beforeinstallprompt` and hides itself again once the prompt has
 * been consumed or the app gets installed.
 */
export function InstallButton(): JSX.Element | null {
  const { t } = useTranslation();
  const { canInstall, promptInstall } = useInstallPrompt();

  if (!canInstall) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => void promptInstall()}
      className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
    >
      {t('pwa.install')}
    </button>
  );
}
