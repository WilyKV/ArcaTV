import { Link, useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { createListSchema, MAX_LIST_DESCRIPTION_LENGTH, MAX_LIST_NAME_LENGTH } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { MarathonCover } from './components/MarathonCover.js';
import { MarathonCoverField } from './components/MarathonCoverField.js';
import { useCreateList, useDeleteList, useLists } from './hooks/use-lists.js';

export function ListsPage(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isPending, isError } = useLists();
  const createList = useCreateList();
  const deleteList = useDeleteList();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [nameError, setNameError] = useState<string>();
  const [coverImage, setCoverImage] = useState<string | null>(null);
  const [preparingCover, setPreparingCover] = useState(false);

  function createMarathon(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (preparingCover || createList.isPending) return;
    const trimmed = description.trim();
    const result = createListSchema.safeParse({
      name,
      ...(trimmed === '' ? {} : { description: trimmed }),
      ...(coverImage === null ? {} : { coverImage }),
    });
    if (!result.success) {
      setNameError(t('lists.invalidName'));
      return;
    }

    setNameError(undefined);
    createList.mutate(result.data, {
      onSuccess: (list) => {
        setName('');
        setDescription('');
        setCoverImage(null);
        void navigate({ to: '/lists/$listId', params: { listId: list.id } });
      },
    });
  }

  return (
    <div className="space-y-6">
      <header className="rounded-2xl border border-sky-900/80 bg-linear-to-br from-sky-950 via-slate-900 to-slate-950 px-5 py-6 sm:px-7">
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{t('lists.title')}</h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">{t('lists.intro')}</p>
        {data !== undefined && data.items.length > 0 && (
          <a href="#nouveau-marathon" className="mt-4 inline-flex min-h-10 items-center rounded-full bg-sky-800 px-4 text-sm font-medium text-white hover:bg-sky-700">
            {t('lists.newMarathon')}
          </a>
        )}
      </header>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {deleteList.isError && <ErrorBanner message={t('errors.generic')} />}
      {data !== undefined && (data.items.length === 0 ? (
        <EmptyState title={t('lists.emptyTitle')} description={t('lists.emptyDescription')} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.items.map((list) => (
            <li key={list.id} className="flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
              <Link to="/lists/$listId" params={{ listId: list.id }} className="flex flex-1 flex-col text-slate-100 hover:bg-slate-800">
                <MarathonCover image={list.coverImage} lazy />
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <span className="text-lg font-semibold break-words">{list.name}</span>
                  {list.description !== null && <span className="line-clamp-2 text-sm text-slate-400">{list.description}</span>}
                  <span className="mt-auto text-sm text-sky-300">{t('lists.itemCount', { count: list.itemCount })}</span>
                </div>
              </Link>
              <button
                type="button"
                disabled={deleteList.isPending}
                onClick={() => deleteList.mutate(list.id)}
                className="min-h-10 border-t border-slate-800 px-4 text-left text-sm text-slate-400 hover:text-rose-300"
              >
                {t('lists.delete')}
              </button>
            </li>
          ))}
        </ul>
      ))}

      <form id="nouveau-marathon" onSubmit={createMarathon} noValidate className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
        <h2 className="font-semibold text-slate-100">{t('lists.newMarathon')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="list-name" label={t('lists.nameLabel')} placeholder={t('lists.nameExample')} maxLength={MAX_LIST_NAME_LENGTH} value={name} onChange={(event) => setName(event.target.value)} error={nameError} />
          <Field id="list-description" label={t('lists.descriptionLabel')} maxLength={MAX_LIST_DESCRIPTION_LENGTH} value={description} onChange={(event) => setDescription(event.target.value)} />
        </div>
        <MarathonCoverField
          id="list-cover"
          image={coverImage}
          preparing={preparingCover}
          disabled={createList.isPending}
          onPreparing={setPreparingCover}
          onChange={setCoverImage}
        />
        {createList.isError && <ErrorBanner message={t('lists.createError')} />}
        <Button type="submit" isLoading={createList.isPending} disabled={preparingCover}>
          {t('lists.create')}
        </Button>
      </form>
    </div>
  );
}
