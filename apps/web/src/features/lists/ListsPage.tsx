import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { createListSchema, type CreateList, type ListResponse } from '@bingelog/shared';

import { Button } from '../../components/ui/Button.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { useCreateList, useDeleteList, useLists } from './hooks/use-lists.js';

interface ListRowProps {
  readonly list: ListResponse;
  readonly onDelete: (listId: string) => void;
}

function ListRow({ list, onDelete }: ListRowProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <li className="flex items-center justify-between gap-4 rounded-md border border-slate-800 bg-slate-900/40 px-4 py-3">
      <a href={`/lists/${list.id}`} className="flex flex-col gap-1 text-slate-100 hover:text-white">
        <span className="font-medium">{list.name}</span>
        <span className="text-sm text-slate-400">{t('lists.itemCount', { count: list.itemCount })}</span>
      </a>
      <Button type="button" onClick={() => onDelete(list.id)}>
        {t('lists.delete')}
      </Button>
    </li>
  );
}

interface CreateListFormProps {
  readonly onCreate: (input: CreateList) => void;
}

function buildCreateListInput(name: string, description: string): CreateList {
  const trimmedDescription = description.trim();
  return trimmedDescription === '' ? { name } : { name, description: trimmedDescription };
}

function CreateListForm({ onCreate }: CreateListFormProps): JSX.Element {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const result = createListSchema.safeParse(buildCreateListInput(name, description));
    if (!result.success) {
      setNameError(result.error.flatten().fieldErrors.name?.[0] ?? t('errors.generic'));
      return;
    }
    setNameError(undefined);
    onCreate(result.data);
    setName('');
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-4 rounded-md border border-slate-800 bg-slate-900/40 p-4"
    >
      <Field
        id="list-name"
        label={t('lists.nameLabel')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={nameError}
      />
      <Field
        id="list-description"
        label={t('lists.descriptionLabel')}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <Button type="submit" className="self-start">
        {t('lists.create')}
      </Button>
    </form>
  );
}

export function ListsPage(): JSX.Element {
  const { t } = useTranslation();
  const { data, isPending, isError } = useLists();
  const createListMutation = useCreateList();
  const deleteListMutation = useDeleteList();

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold text-slate-100">{t('lists.title')}</h1>

      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t('errors.generic')} />}
      {!isPending &&
        !isError &&
        data !== undefined &&
        (data.items.length === 0 ? (
          <EmptyState title={t('lists.emptyTitle')} description={t('lists.emptyDescription')} />
        ) : (
          <ul className="flex flex-col gap-3">
            {data.items.map((list) => (
              <ListRow key={list.id} list={list} onDelete={(listId) => deleteListMutation.mutate(listId)} />
            ))}
          </ul>
        ))}

      <CreateListForm onCreate={(input) => createListMutation.mutate(input)} />
    </div>
  );
}
