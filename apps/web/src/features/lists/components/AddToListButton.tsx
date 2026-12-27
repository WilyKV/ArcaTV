import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { ListItemMediaType } from '@arcatv/shared';

import { Button } from '../../../components/ui/Button.js';
import { Spinner } from '../../../components/ui/Spinner.js';
import { useAddListItem, useLists } from '../hooks/use-lists.js';

export interface AddToListButtonProps {
  readonly tmdbId: number;
  readonly mediaType: ListItemMediaType;
}

/**
 * Autonomous "add to list" control for media fiche pages. Fetches the
 * user's lists, defaults the selection to the first one, and calls
 * `useAddListItem` with whichever list id is currently selected — an
 * argument, not a conditional hook call, so Rules of Hooks stay satisfied
 * across re-renders triggered by the select changing.
 */
export function AddToListButton({ tmdbId, mediaType }: AddToListButtonProps): JSX.Element {
  const { t } = useTranslation();
  const { data, isPending, isError } = useLists();
  const firstListId = data?.items[0]?.id;
  const [selectedListId, setSelectedListId] = useState<string | undefined>(firstListId);
  const currentListId = selectedListId ?? firstListId ?? '';
  const addItem = useAddListItem(currentListId);

  if (isPending) {
    return <Spinner />;
  }

  if (isError) return <p role="alert" className="text-sm text-rose-300">{t('errors.generic')}</p>;

  if (data === undefined || data.items.length === 0) {
    return (
      <div className="space-y-1 text-sm">
        <p className="text-slate-400">{t('lists.noListsYet')}</p>
        <a href="/lists" className="text-sky-300 underline">{t('lists.newMarathon')}</a>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="add-to-list-select" className="text-sm text-slate-300">
          {t('lists.chooseList')}
        </label>
        <select
          id="add-to-list-select"
          value={currentListId}
          onChange={(event) => setSelectedListId(event.target.value)}
          className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-100"
        >
          {data.items.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
        </select>
        <Button
          type="button"
          isLoading={addItem.isPending}
          onClick={() => addItem.mutate({ tmdbId, mediaType })}
        >
          {t('lists.addToList')}
        </Button>
      </div>
      {addItem.isError && <p role="alert" className="text-sm text-rose-300">{t('errors.generic')}</p>}
      {addItem.isSuccess && (
        <p role="status" aria-label={t('lists.added')}>
          {t('lists.added')}
        </p>
      )}
    </div>
  );
}
