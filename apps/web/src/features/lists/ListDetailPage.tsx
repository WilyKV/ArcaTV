import { useParams } from '@tanstack/react-router';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { renameListSchema, type ListDetailResponse, type ListItemResponse } from '@arcatv/shared';

import { Button } from '../../components/ui/Button.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { PosterImage } from '../../components/ui/PosterImage.js';
import { Spinner } from '../../components/ui/Spinner.js';
import { MarathonTitlePicker } from './components/MarathonTitlePicker.js';
import { ApiError } from '../../lib/api/errors.js';
import { useList, useRemoveListItem, useRenameList, useReorderListItems } from './hooks/use-lists.js';

function errorMessageKey(error: Error | null): string {
  return error instanceof ApiError && (error.status === 404 || error.code === 'LIST_NOT_FOUND')
    ? 'lists.notFound'
    : 'errors.generic';
}

function sortByPosition(items: readonly ListItemResponse[]): ListItemResponse[] {
  return [...items].sort((a, b) => a.position - b.position);
}

function fichePath(item: ListItemResponse): string {
  return item.mediaType === 'show' ? `/shows/${item.tmdbId}` : `/movies/${item.tmdbId}`;
}

/**
 * Builds the full replacement `orderedItemIds` array by swapping the item at
 * `index` with its immediate neighbour at `neighbourIndex` (position order).
 */
function swapNeighbours(
  sortedItems: readonly ListItemResponse[],
  index: number,
  neighbourIndex: number,
): string[] {
  const orderedIds = sortedItems.map((item) => item.id);
  const current = orderedIds[index]!;
  orderedIds[index] = orderedIds[neighbourIndex]!;
  orderedIds[neighbourIndex] = current;
  return orderedIds;
}

const itemActionClass = 'min-h-10 rounded-lg border border-slate-700 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-40';

interface ListItemRowProps {
  readonly item: ListItemResponse;
  readonly index: number;
  readonly busy: boolean;
  readonly sortedItems: readonly ListItemResponse[];
  readonly onRemove: (itemId: string) => void;
  readonly onReorder: (orderedItemIds: string[]) => void;
}

function ListItemRow({ item, index, busy, sortedItems, onRemove, onReorder }: ListItemRowProps): JSX.Element {
  const { t } = useTranslation();
  const isFirst = index === 0;
  const isLast = index === sortedItems.length - 1;

  return (
    <li className="grid grid-cols-[auto_1fr] items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/40 p-3 sm:flex sm:gap-3">
      <div className="w-11 shrink-0 sm:w-12">
        <PosterImage posterPath={item.posterPath} alt={item.title} />
      </div>
      <a href={fichePath(item)} className="min-w-0 flex-1 font-medium break-words text-slate-100 hover:text-white">
        {item.title}
      </a>
      <div className="col-span-2 flex flex-wrap gap-2">
        <button
          type="button"
          className={itemActionClass}
          disabled={busy || isFirst}
          onClick={() => onReorder(swapNeighbours(sortedItems, index, index - 1))}
        >
          {t('lists.moveUp')}
        </button>
        <button
          type="button"
          className={itemActionClass}
          disabled={busy || isLast}
          onClick={() => onReorder(swapNeighbours(sortedItems, index, index + 1))}
        >
          {t('lists.moveDown')}
        </button>
        <button type="button" className={itemActionClass} disabled={busy} onClick={() => onRemove(item.id)}>
          {t('lists.removeItem')}
        </button>
      </div>
    </li>
  );
}

interface ListItemsSectionProps {
  readonly busy: boolean;
  readonly items: readonly ListItemResponse[];
  readonly onRemove: (itemId: string) => void;
  readonly onReorder: (orderedItemIds: string[]) => void;
}

function ListItemsSection({ busy, items, onRemove, onReorder }: ListItemsSectionProps): JSX.Element {
  const { t } = useTranslation();

  if (items.length === 0) {
    return <EmptyState title={t('lists.emptyItems')} />;
  }

  const sortedItems = sortByPosition(items);

  return (
    <ol className="flex flex-col gap-3">
      {sortedItems.map((item, index) => (
        <ListItemRow
          key={item.id}
          item={item}
          index={index}
          busy={busy}
          sortedItems={sortedItems}
          onRemove={onRemove}
          onReorder={onReorder}
        />
      ))}
    </ol>
  );
}

interface RenameFormProps {
  readonly initialName: string;
  readonly onRename: (name: string) => void;
}

function RenameForm({ initialName, onRename }: RenameFormProps): JSX.Element {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const result = renameListSchema.safeParse({ name });
    if (!result.success) {
      setNameError(result.error.flatten().fieldErrors.name?.[0] ?? t('errors.generic'));
      return;
    }
    setNameError(undefined);
    onRename(result.data.name);
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-3 rounded-md border border-slate-800 bg-slate-900/40 p-4"
    >
      <Field
        id="list-rename-name"
        label={t('lists.nameLabel')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={nameError}
      />
      <Button type="submit" className="self-start">
        {t('lists.rename')}
      </Button>
    </form>
  );
}

interface ListDetailContentProps {
  readonly busy: boolean;
  readonly list: ListDetailResponse;
  readonly onRemove: (itemId: string) => void;
  readonly onReorder: (orderedItemIds: string[]) => void;
  readonly onRename: (name: string) => void;
}

function ListDetailContent({ busy, list, onRemove, onReorder, onRename }: ListDetailContentProps): JSX.Element {
  const { t } = useTranslation();
  const [showPicker, setShowPicker] = useState(false);

  return (
    <>
      <header className="flex flex-col gap-3 rounded-2xl border border-sky-900/80 bg-linear-to-br from-sky-950 via-slate-900 to-slate-950 px-5 py-6 sm:px-7">
        <a href="/lists" className="w-fit text-sm text-sky-300 underline">{t('lists.back')}</a>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl font-semibold break-words text-white sm:text-3xl">{list.name}</h1>
            {list.description !== null && <p className="text-sm text-slate-300">{list.description}</p>}
            <p className="text-sm text-sky-300">{t('lists.itemCount', { count: list.items.length })}</p>
          </div>
          {!showPicker && <Button type="button" onClick={() => setShowPicker(true)}>{t('lists.addTitles')}</Button>}
        </div>
      </header>
      {showPicker && <MarathonTitlePicker listId={list.id} listName={list.name} items={list.items} onClose={() => setShowPicker(false)} />}
      <ListItemsSection busy={busy} items={list.items} onRemove={onRemove} onReorder={onReorder} />
      <RenameForm initialName={list.name} onRename={onRename} />
    </>
  );
}

export function ListDetailPage(): JSX.Element {
  const { t } = useTranslation();
  const params = useParams({ strict: false });
  const listId = String(params.listId);
  const { data, isPending, isError, error } = useList(listId);
  const removeItem = useRemoveListItem(listId);
  const reorderItems = useReorderListItems(listId);
  const renameList = useRenameList(listId);

  return (
    <div className="flex flex-col gap-6">
      {isPending && <Spinner />}
      {isError && <ErrorBanner message={t(errorMessageKey(error))} />}
      {(removeItem.isError || reorderItems.isError || renameList.isError) && <ErrorBanner message={t('errors.generic')} />}
      {!isPending && !isError && data !== undefined && (
        <ListDetailContent
          key={data.id}
          list={data}
          busy={removeItem.isPending || reorderItems.isPending}
          onRemove={(itemId) => removeItem.mutate(itemId)}
          onReorder={(orderedItemIds) => reorderItems.mutate(orderedItemIds)}
          onRename={(name) => renameList.mutate({ name })}
        />
      )}
    </div>
  );
}
