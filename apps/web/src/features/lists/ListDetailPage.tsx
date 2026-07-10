import { useParams } from '@tanstack/react-router';
import { useState, type FormEvent, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { renameListSchema, type ListDetailResponse, type ListItemResponse } from '@bingelog/shared';

import { Button } from '../../components/ui/Button.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { ErrorBanner } from '../../components/ui/ErrorBanner.js';
import { Field } from '../../components/ui/Field.js';
import { PosterImage } from '../../components/ui/PosterImage.js';
import { Spinner } from '../../components/ui/Spinner.js';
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

interface ListItemRowProps {
  readonly item: ListItemResponse;
  readonly index: number;
  readonly sortedItems: readonly ListItemResponse[];
  readonly onRemove: (itemId: string) => void;
  readonly onReorder: (orderedItemIds: string[]) => void;
}

function ListItemRow({ item, index, sortedItems, onRemove, onReorder }: ListItemRowProps): JSX.Element {
  const { t } = useTranslation();
  const isFirst = index === 0;
  const isLast = index === sortedItems.length - 1;

  return (
    <li className="flex items-center gap-4 rounded-md border border-slate-800 bg-slate-900/40 px-4 py-3">
      <div className="w-16 shrink-0">
        <PosterImage posterPath={item.posterPath} alt={item.title} />
      </div>
      <a href={fichePath(item)} className="flex-1 text-slate-100 hover:text-white">
        {item.title}
      </a>
      <Button
        type="button"
        disabled={isFirst}
        onClick={() => onReorder(swapNeighbours(sortedItems, index, index - 1))}
      >
        {t('lists.moveUp')}
      </Button>
      <Button
        type="button"
        disabled={isLast}
        onClick={() => onReorder(swapNeighbours(sortedItems, index, index + 1))}
      >
        {t('lists.moveDown')}
      </Button>
      <Button type="button" onClick={() => onRemove(item.id)}>
        {t('lists.removeItem')}
      </Button>
    </li>
  );
}

interface ListItemsSectionProps {
  readonly items: readonly ListItemResponse[];
  readonly onRemove: (itemId: string) => void;
  readonly onReorder: (orderedItemIds: string[]) => void;
}

function ListItemsSection({ items, onRemove, onReorder }: ListItemsSectionProps): JSX.Element {
  const { t } = useTranslation();

  if (items.length === 0) {
    return <EmptyState title={t('lists.emptyItems')} />;
  }

  const sortedItems = sortByPosition(items);

  return (
    <ul className="flex flex-col gap-3">
      {sortedItems.map((item, index) => (
        <ListItemRow
          key={item.id}
          item={item}
          index={index}
          sortedItems={sortedItems}
          onRemove={onRemove}
          onReorder={onReorder}
        />
      ))}
    </ul>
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
  readonly list: ListDetailResponse;
  readonly onRemove: (itemId: string) => void;
  readonly onReorder: (orderedItemIds: string[]) => void;
  readonly onRename: (name: string) => void;
}

function ListDetailContent({ list, onRemove, onReorder, onRename }: ListDetailContentProps): JSX.Element {
  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-slate-100">{list.name}</h1>
        {list.description !== null && <p className="text-sm text-slate-400">{list.description}</p>}
      </header>
      <ListItemsSection items={list.items} onRemove={onRemove} onReorder={onReorder} />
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
      {!isPending && !isError && data !== undefined && (
        <ListDetailContent
          list={data}
          onRemove={(itemId) => removeItem.mutate(itemId)}
          onReorder={(orderedItemIds) => reorderItems.mutate(orderedItemIds)}
          onRename={(name) => renameList.mutate({ name })}
        />
      )}
    </div>
  );
}
