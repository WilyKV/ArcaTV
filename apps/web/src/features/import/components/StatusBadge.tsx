import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ImportStatus } from '@bingelog/shared';

export interface StatusBadgeProps {
  readonly status: ImportStatus;
}

const STATUS_CLASS: Record<ImportStatus, string> = {
  PENDING: 'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border border-slate-600 bg-slate-800 text-slate-300',
  PROCESSING: 'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border border-sky-700 bg-sky-950 text-sky-300',
  COMPLETED: 'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border border-emerald-700 bg-emerald-950 text-emerald-300',
  COMPLETED_WITH_ERRORS: 'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border border-amber-700 bg-amber-950 text-amber-300',
  FAILED: 'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border border-red-700 bg-red-950 text-red-300',
};

/**
 * Coloured pill showing an import job's lifecycle status. Label comes from
 * i18n (`import.status.<status>`); each status maps to a distinct colour.
 */
export function StatusBadge({ status }: StatusBadgeProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <span data-status={status} className={STATUS_CLASS[status]}>
      {t(`import.status.${status}`)}
    </span>
  );
}
