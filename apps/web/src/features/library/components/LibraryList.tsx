import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { LibraryItem } from '@bingelog/shared';

import { EmptyState } from '../../../components/ui/EmptyState.js';
import { PosterImage } from '../../../components/ui/PosterImage.js';

export interface LibraryListItemProps {
  readonly item: LibraryItem;
}

export interface LibraryListProps {
  readonly items: readonly LibraryItem[];
}

function detailHref(item: LibraryItem): string {
  return item.mediaType === 'show' ? `/shows/${item.tmdbId}` : `/movies/${item.tmdbId}`;
}

/**
 * A single tracked item row in the library list view. Mirrors LibraryCard's
 * content (poster, title, status badge, show progress, rating) but laid out
 * as a horizontal row instead of a card.
 */
export function LibraryListItem({ item }: LibraryListItemProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <a
      href={detailHref(item)}
      className="flex items-center gap-3 rounded-md border border-slate-800 bg-slate-900/40 p-2 transition-colors hover:border-slate-600"
    >
      <div className="w-12 shrink-0">
        <PosterImage posterPath={item.posterPath} alt={item.title} />
      </div>
      <p className="flex-1 text-sm font-medium text-slate-100">{item.title}</p>
      <span className="w-fit shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
        {t(`tracking.status.${item.effectiveStatus}`)}
      </span>
      {item.progress.mediaType === 'show' && (
        <div className="flex w-32 shrink-0 items-center gap-2">
          <div
            role="progressbar"
            aria-valuenow={item.progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800"
          >
            <div className="h-full rounded-full bg-sky-500" style={{ width: `${item.progress.percent}%` }} />
          </div>
          <span className="text-xs text-slate-400">{item.progress.percent}%</span>
        </div>
      )}
      {item.rating !== null && (
        <span data-testid="library-list-rating" className="shrink-0 text-xs text-amber-400">
          ★ {item.rating}
        </span>
      )}
    </a>
  );
}

/**
 * The library list view: one row per item, rendered inside an accessible
 * `role="list"` container (explicit roles because Safari drops the implicit
 * list semantics when `list-style: none` is applied, as Tailwind's preflight
 * does). Renders the same EmptyState as LibraryGrid when there are no items.
 */
export function LibraryList({ items }: LibraryListProps): JSX.Element {
  const { t } = useTranslation();

  if (items.length === 0) {
    return (
      <EmptyState
        title={t('library.emptyTitle')}
        description={t('library.emptyDescription')}
        action={<a href="/search">{t('library.emptyCta')}</a>}
      />
    );
  }

  return (
    <div role="list" className="flex flex-col gap-2">
      {items.map((item) => (
        <div key={item.trackedItemId} role="listitem">
          <LibraryListItem item={item} />
        </div>
      ))}
    </div>
  );
}
