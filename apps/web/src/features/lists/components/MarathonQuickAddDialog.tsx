import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { LibraryItem, ListResponse } from '@arcatv/shared';

import { ErrorBanner } from '../../../components/ui/ErrorBanner.js';
import { Spinner } from '../../../components/ui/Spinner.js';
import { addListItem } from '../../../lib/api/endpoints/lists.storage.js';
import { useLists } from '../hooks/use-lists.js';

export type MarathonChoice = Pick<ListResponse, 'id' | 'name'>;

interface MarathonQuickAddDialogProps {
  readonly item: LibraryItem;
  readonly onDismiss: () => void;
  readonly onAdded: (marathon: MarathonChoice) => void;
}

export function MarathonQuickAddDialog({ item, onDismiss, onAdded }: MarathonQuickAddDialogProps): JSX.Element {
  const { t } = useTranslation();
  const headingId = useId();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const lists = useLists();
  const queryClient = useQueryClient();
  const addItem = useMutation({
    mutationFn: (marathon: MarathonChoice) => addListItem(marathon.id, { tmdbId: item.tmdbId, mediaType: item.mediaType }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function addTo(marathon: MarathonChoice): void {
    addItem.mutate(marathon, {
      onSuccess: () => {
        dialog.current?.close();
        onAdded({ id: marathon.id, name: marathon.name });
      },
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      aria-describedby={titleId}
      onClose={onDismiss}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.isPrimary && event.button === 0 && event.target === event.currentTarget;
      }}
      onPointerCancel={() => { pressedBackdrop.current = false; }}
      onPointerUp={(event) => {
        const close = pressedBackdrop.current && event.target === event.currentTarget;
        pressedBackdrop.current = false;
        if (close) dialog.current?.close();
      }}
      className="fixed inset-x-0 top-auto bottom-0 m-0 h-fit max-h-[85dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-slate-950/75 sm:inset-0 sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-md sm:rounded-2xl"
    >
      <div className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={headingId} className="text-lg font-semibold">{t('lists.chooseList')}</h2>
            <p id={titleId} className="text-sm break-words text-slate-400">{item.title}</p>
          </div>
          <button
            type="button"
            aria-label={t('lists.closePicker')}
            className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-700 text-xl text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-sky-400"
            onClick={() => dialog.current?.close()}
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>
        {lists.isPending && <Spinner />}
        {lists.isError && <ErrorBanner message={t('errors.generic')} />}
        {lists.data?.items.length === 0 && (
          <div className="space-y-2 text-sm">
            <p className="text-slate-400">{t('lists.noListsYet')}</p>
            <a href="/lists#nouveau-marathon" className="inline-flex min-h-11 items-center rounded-md bg-sky-800 px-3 text-white hover:bg-sky-700">
              {t('lists.newMarathon')}
            </a>
          </div>
        )}
        {lists.data && lists.data.items.length > 0 && (
          <ul className="space-y-2">
            {lists.data.items.map((marathon) => (
              <li key={marathon.id}>
                <button
                  type="button"
                  disabled={addItem.isPending}
                  aria-busy={addItem.isPending && addItem.variables?.id === marathon.id ? true : undefined}
                  onClick={() => addTo(marathon)}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 text-left hover:border-sky-700 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-60"
                >
                  {marathon.coverImage && <img src={marathon.coverImage} alt="" width={64} height={36} className="aspect-video w-16 shrink-0 rounded-md object-cover" />}
                  <span className="min-w-0 flex-1 text-sm font-medium break-words">{marathon.name}</span>
                  <span aria-hidden="true" className="px-1 text-lg text-sky-300">+</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {addItem.isError && <ErrorBanner message={t('errors.generic')} />}
      </div>
    </dialog>
  );
}
