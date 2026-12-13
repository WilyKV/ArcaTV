import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Loading indicator. `role="status"` + `aria-live="polite"` announce the
 * loading text to assistive tech without interrupting (unlike `assertive`).
 */
export function Spinner(): JSX.Element {
  const { t } = useTranslation();

  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-slate-400">
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-slate-600 border-t-sky-400"
      />
      {t('common.loading')}
    </div>
  );
}
