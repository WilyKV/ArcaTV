import { useLocation, useNavigate } from '@tanstack/react-router';
import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ListResponse } from '@arcatv/shared';

import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { MarathonCard } from './components/MarathonCard.js';
import { MarathonEditorDialog } from './components/MarathonEditorDialog.js';
import { useCreateList, useDeleteList, useLists, useRenameList } from './hooks/use-lists.js';

type Editor = { mode: 'create' } | { mode: 'edit'; list: ListResponse };

export function ListsPage(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const hash = useLocation({ select: (location) => location.hash });
  const [editor, setEditor] = useState<Editor | null>(() =>
    /^#?nouveau-marathon$/.test(hash) ? { mode: 'create' } : null,
  );
  const { data, isPending, isError } = useLists(true);
  const createList = useCreateList();
  const deleteList = useDeleteList();
  const renameList = useRenameList(editor?.mode === 'edit' ? editor.list.id : '');

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-sky-900/80 bg-linear-to-br from-sky-950 via-slate-900 to-slate-950 px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{t('lists.title')}</h1>
          <button type="button" id="nouveau-marathon" aria-haspopup="dialog"
            onClick={() => { createList.reset(); setEditor({ mode: 'create' }); }}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-sky-800/80 bg-sky-950/60 px-3 text-sm font-medium text-sky-100 hover:border-sky-500 hover:bg-sky-900 focus-visible:outline-2 focus-visible:outline-sky-400">
            <span aria-hidden="true" className="text-lg leading-none text-sky-300">+</span>{t('lists.newMarathon')}
          </button>
        </div>
        <p className="mt-1 max-w-xl text-sm leading-6 text-slate-300">{t('lists.intro')}</p>
      </header>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {deleteList.isError && <ErrorBanner message={t('errors.generic')} />}
      {data !== undefined && (data.items.length === 0 ? (
        <EmptyState title={t('lists.emptyTitle')} description={t('lists.emptyDescription')} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.items.map((list) => (
            <MarathonCard key={list.id} list={list} deleting={deleteList.isPending}
              onEdit={() => { renameList.reset(); setEditor({ mode: 'edit', list }); }}
              onDelete={() => deleteList.mutate(list.id)} />
          ))}
        </ul>
      ))}

      {editor?.mode === 'create' && (
        <MarathonEditorDialog mode="create" saving={createList.isPending} failed={createList.isError} onDismiss={() => setEditor(null)}
          onSave={(input) => createList.mutate(input, {
            onSuccess: (list) => {
              setEditor(null);
              void navigate({ to: '/lists/$listId', params: { listId: list.id } });
            },
          })} />
      )}
      {editor?.mode === 'edit' && (
        <MarathonEditorDialog key={editor.list.id} mode="edit" list={editor.list} saving={renameList.isPending}
          failed={renameList.isError} onDismiss={() => setEditor(null)}
          onSave={(input) => renameList.mutate(input, { onSuccess: () => setEditor(null) })} />
      )}
    </div>
  );
}
