import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

export interface PaginationProps {
  readonly page: number;
  readonly totalPages: number;
  readonly onPageChange: (page: number) => void;
}

/**
 * Generic, controlled and stateless pagination control. Renders nothing when
 * there is at most a single page (nothing to paginate). Reports the requested
 * page upward via `onPageChange`; it never holds its own page state. Copy lives
 * under the shared `common.pagination.*` i18n namespace so it can be reused
 * across paged screens (library, favorites, search…).
 */
export function Pagination({ page, totalPages, onPageChange }: PaginationProps): JSX.Element | null {
  const { t } = useTranslation();

  if (totalPages <= 1) {
    return null;
  }

  const isFirst = page === 1;
  const isLast = page === totalPages;

  const controlClass =
    'inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <nav className="flex items-center justify-center gap-4">
      <button
        type="button"
        aria-label={t('common.pagination.previous')}
        disabled={isFirst}
        onClick={(): void => {
          if (!isFirst) onPageChange(page - 1);
        }}
        className={controlClass}
      >
        {t('common.pagination.previous')}
      </button>
      <span className="text-sm text-slate-300">
        {t('common.pagination.pageIndicator', { page, total: totalPages })}
      </span>
      <button
        type="button"
        aria-label={t('common.pagination.next')}
        disabled={isLast}
        onClick={(): void => {
          if (!isLast) onPageChange(page + 1);
        }}
        className={controlClass}
      >
        {t('common.pagination.next')}
      </button>
    </nav>
  );
}
