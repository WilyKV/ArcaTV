import { useEffect, useRef, type JSX, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { LibraryItem } from '@arcatv/shared';

const HOLD_MS = 475;
const MOVE_TOLERANCE_PX = 10;

interface LibraryItemLinkProps {
  readonly item: LibraryItem;
  readonly className: string;
  readonly layout: 'card' | 'row';
  readonly onAddToMarathon?: ((item: LibraryItem) => void) | undefined;
  readonly children: ReactNode;
}

interface Press {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly x: number;
  readonly y: number;
}

export function LibraryItemLink({ item, className, layout, onAddToMarathon, children }: LibraryItemLinkProps): JSX.Element {
  const { t } = useTranslation();
  const timer = useRef<number | undefined>(undefined);
  const press = useRef<Press | null>(null);
  const suppressClick = useRef(false);
  const actionLabel = t('library.addTitleToMarathon', { title: item.title });
  const href = (item.mediaType === 'show' ? '/shows/' : '/movies/') + String(item.tmdbId);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function cancelPress(): void {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    press.current = null;
  }

  function startPress(event: PointerEvent<HTMLAnchorElement>): void {
    if (!event.isPrimary || event.button !== 0) return;

    cancelPress();
    suppressClick.current = false;
    if (!onAddToMarathon || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const link = event.currentTarget;
    press.current = { pointerId: event.pointerId, pointerType: event.pointerType, x: event.clientX, y: event.clientY };
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      suppressClick.current = true;
      link.focus({ preventScroll: true });
      onAddToMarathon(item);
    }, HOLD_MS);
  }

  function movePress(event: PointerEvent<HTMLAnchorElement>): void {
    const start = press.current;
    if (start?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_TOLERANCE_PX) cancelPress();
  }

  function endPress(event: PointerEvent<HTMLAnchorElement>): void {
    if (press.current?.pointerId === event.pointerId) cancelPress();
  }

  function handleClick(event: MouseEvent<HTMLAnchorElement>): void {
    if (event.detail > 0 && suppressClick.current) {
      event.preventDefault();
      suppressClick.current = false;
    }
  }

  const gestureStyle = onAddToMarathon === undefined ? '' : ' touch-manipulation select-none [-webkit-touch-callout:none]';
  const actionSpace = onAddToMarathon !== undefined && layout === 'row' ? ' pr-14' : '';
  const position = layout === 'row' ? 'right-1.5 top-1/2 -translate-y-1/2' : 'right-2 top-2';

  return (
    <div className="relative min-w-0">
      <a
        href={href}
        className={className + gestureStyle + actionSpace}
        onPointerDown={startPress}
        onPointerMove={movePress}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onPointerLeave={endPress}
        onDragStart={cancelPress}
        onClick={handleClick}
        onContextMenu={(event) => {
          if (press.current?.pointerType === 'touch' || (suppressClick.current && event.button !== 2)) event.preventDefault();
        }}
      >
        {children}
      </a>
      {onAddToMarathon !== undefined && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={actionLabel}
          title={actionLabel}
          className={'absolute grid size-11 place-items-center rounded-full border border-slate-600 bg-slate-950/90 text-sky-200 shadow-md transition-colors hover:border-sky-400 hover:bg-sky-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ' + position}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            onAddToMarathon(item);
          }}
        >
          <span aria-hidden="true" className="text-2xl leading-none">+</span>
        </button>
      )}
    </div>
  );
}
