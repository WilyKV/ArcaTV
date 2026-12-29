import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { LibraryItem } from '@arcatv/shared';

import { EmptyState } from '../../../components/ui/EmptyState.js';
import { PosterImage } from '../../../components/ui/PosterImage.js';
import { LibraryItemLink } from './LibraryItemLink.js';

export interface LibraryListItemProps {
  readonly item: LibraryItem;
  readonly onAddToMarathon?: ((item: LibraryItem) => void) | undefined;
}

export interface LibraryListProps {
  readonly items: readonly LibraryItem[];
  readonly onAddToMarathon?: ((item: LibraryItem) => void) | undefined;
}

/**
 * A single tracked item row in the library list view. Mirrors LibraryCard's
 * content (poster, title, status badge, show progress, rating) but laid out
 * as a horizontal row instead of a card.
 */
export function LibraryListItem({ item, onAddToMarathon }: LibraryListItemProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <LibraryItemLink
      item={item}
      layout="row"
      onAddToMarathon={onAddToMarathon}
      className="flex items-center gap-3 rounded-md border border-slate-800 bg-slate-900/40 p-2 transition-colors hover:border-slate-600"
    >
      <div className="w-12 shrink-0">
        <PosterImage posterPath={item.posterPath} alt={item.title} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
        <p className="min-w-0 flex-1 text-sm font-medium break-words text-slate-100">{item.title}</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-fit rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
            {t('tracking.status.' + item.effectiveStatus)}
          </span>
          {item.rating !== null && (
            <span data-testid="library-list-rating" className="text-xs text-amber-400">
              ★ {item.rating}
            </span>
          )}
        </div>
        {item.progress.mediaType === 'show' && (
          <div className="flex w-full max-w-32 items-center gap-2">
            <div
              role="progressbar"
              aria-valuenow={item.progress.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800"
            >
              <div className="h-full rounded-full bg-sky-500" style={{ width: String(item.progress.percent) + '%' }} />
            </div>
            <span className="text-xs text-slate-400">{item.progress.percent}%</span>
          </div>
        )}
      </div>
    </LibraryItemLink>
  );
}

/**
 * The library list view: one row per item, rendered inside an accessible
 * `role="list"` container (explicit roles because Safari drops the implicit
 * list semantics when `list-style: none` is applied, as Tailwind's preflight
 * does). Renders the same EmptyState as LibraryGrid when there are no items.
 */
export function LibraryList({ items, onAddToMarathon }: LibraryListProps): JSX.Element {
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
          <LibraryListItem item={item} onAddToMarathon={onAddToMarathon} />
        </div>
      ))}
    </div>
  );
}
