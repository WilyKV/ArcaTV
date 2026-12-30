import type { AddListItem, ListItemResponse, MediaSearchResult } from '@arcatv/shared';
import { listItemFrenchTitleSchema, MAX_SEARCH_QUERY_LENGTH } from '@arcatv/shared';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useId, useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/Button.js';
import { ErrorBanner } from '../../../components/ui/ErrorBanner.js';
import { Field } from '../../../components/ui/Field.js';
import { Pagination } from '../../../components/ui/Pagination.js';
import { PosterImage } from '../../../components/ui/PosterImage.js';
import { Spinner } from '../../../components/ui/Spinner.js';
import { getCollection, searchCollections } from '../../../lib/api/endpoints/collections.api.js';
import { useDebouncedValue } from '../../../lib/hooks/use-debounced-value.js';
import { toWireMediaType } from '../../../lib/media/media-type.js';
import { useShow } from '../../media/hooks/use-show.js';
import { useSearch } from '../../search/hooks/use-search.js';
import { useAddMarathonTitles } from '../hooks/use-lists.js';

function itemKey(item: AddListItem): string {
  return `${item.mediaType}:${item.tmdbId}:${item.seasonNumber ?? 'all'}`;
}

function toListItem(result: MediaSearchResult, seasonNumber?: number): AddListItem {
  return { tmdbId: result.tmdbId, mediaType: toWireMediaType(result.mediaType), ...(seasonNumber === undefined ? {} : { seasonNumber }) };
}

type ToggleTitle = (result: MediaSearchResult, seasonNumber?: number) => void;
type Selection = { item: AddListItem; title: string };

function SeasonChoices({ result, selected, existing, onToggle, id }: {
  readonly result: MediaSearchResult;
  readonly selected: ReadonlyMap<string, Selection>;
  readonly existing: ReadonlySet<string>;
  readonly onToggle: ToggleTitle;
  readonly id: string;
}): JSX.Element {
  const { t } = useTranslation();
  const show = useShow(result.tmdbId);
  return (
    <fieldset id={id} className="space-y-1 rounded-lg bg-slate-950/60 p-2 text-sm text-slate-200">
      <legend className="sr-only">{t('lists.chooseSeasonsFor', { title: result.title })}</legend>
      {show.isPending && <Spinner />}
      {show.isError && <ErrorBanner message={t('errors.generic')} />}
      {show.data?.seasons.length === 0 && <p className="px-2 py-1 text-slate-400">{t('lists.noSeasons')}</p>}
      {show.data?.seasons.map(({ season }) => {
        const key = itemKey(toListItem(result, season.seasonNumber));
        const added = existing.has(key);
        return (
          <label key={season.seasonNumber} className="flex min-h-10 items-center gap-2 rounded-md px-2 hover:bg-slate-800">
            <input type="checkbox" className="size-4 shrink-0 accent-sky-400" checked={added || selected.has(key)} disabled={added}
              onChange={() => onToggle(result, season.seasonNumber)} />
            <span>{t(season.seasonNumber === 0 ? 'media.episodes.specials' : 'media.season', { number: season.seasonNumber })}</span>
            {added && <span className="ml-auto text-xs text-slate-400">{t('lists.alreadyIncluded')}</span>}
          </label>
        );
      })}
    </fieldset>
  );
}

function TitleChoices({
  results,
  selected,
  existing,
  onToggle,
}: {
  readonly results: readonly MediaSearchResult[];
  readonly selected: ReadonlyMap<string, Selection>;
  readonly existing: ReadonlySet<string>;
  readonly onToggle: ToggleTitle;
}): JSX.Element {
  const { t } = useTranslation();
  const [expandedShow, setExpandedShow] = useState<number | null>(null);
  const groupId = useId();

  return (
    <ul className="grid gap-1 sm:grid-cols-2" aria-label={t('lists.results')}>
      {results.map((result) => {
        const key = itemKey(toListItem(result));
        const added = existing.has(key);
        return (
          <li key={key} className="min-w-0 self-start rounded-lg bg-slate-950/60">
            <label className="flex min-h-14 items-center gap-3 rounded-lg bg-slate-950/60 p-2 hover:bg-slate-800">
              <input
                type="checkbox"
                checked={added || selected.has(key)}
                disabled={added}
                onChange={() => onToggle(result)}
                className="h-4 w-4 shrink-0 accent-sky-400"
              />
              <span className="w-8 shrink-0" aria-hidden="true">
                <PosterImage posterPath={result.posterPath} alt="" />
              </span>
              <span className="min-w-0 text-sm text-slate-100">
                <span className="block font-medium break-words">{result.title}</span>
                <span className="block text-xs text-slate-400">
                  {t(result.mediaType === 'MOVIE' ? 'media.filter.movies' : 'lists.wholeSeries')}
                  {result.year === null ? '' : ` · ${result.year}`}
                  {added && ` · ${t('lists.alreadyIncluded')}`}
                </span>
              </span>
            </label>
            {result.mediaType === 'SHOW' && (
              <>
                <button type="button" className="min-h-10 px-3 text-sm text-sky-300 underline underline-offset-2"
                  aria-expanded={expandedShow === result.tmdbId}
                  aria-controls={expandedShow === result.tmdbId ? groupId : undefined}
                  onClick={() => setExpandedShow(expandedShow === result.tmdbId ? null : result.tmdbId)}>
                  {t('lists.chooseSeasons')}
                  <span className="sr-only"> {t('lists.forTitle', { title: result.title })}</span>
                </button>
                {expandedShow === result.tmdbId && (
                  <SeasonChoices id={groupId} result={result} selected={selected} existing={existing} onToggle={onToggle} />
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function MarathonTitlePicker({
  listId,
  listName,
  items,
  onClose,
}: {
  readonly listId: string;
  readonly listName: string;
  readonly items: readonly ListItemResponse[];
  readonly onClose: () => void;
}): JSX.Element {
  const { t, i18n } = useTranslation();
  const searchId = useId();
  const [mode, setMode] = useState<'title' | 'saga'>('title');
  const [title, setTitle] = useState('');
  const [saga, setSaga] = useState(listName.replace(/^marathon\s*[:–-]?\s+/i, '').slice(0, MAX_SEARCH_QUERY_LENGTH));
  const [page, setPage] = useState(1);
  const [collectionId, setCollectionId] = useState<number | null>(null);
  const [selected, setSelected] = useState<Map<string, Selection>>(new Map());
  const [failed, setFailed] = useState(false);
  const titleQuery = useDebouncedValue(title.trim(), 300);
  const sagaQuery = useDebouncedValue(saga.trim(), 300);
  const language = i18n.resolvedLanguage ?? i18n.language;
  const titles = useSearch({ query: mode === 'title' ? titleQuery : '', page });
  const collections = useQuery({
    queryKey: ['catalog', 'collections', language, sagaQuery],
    queryFn: () => searchCollections(sagaQuery, language),
    enabled: mode === 'saga' && sagaQuery.length > 0 && collectionId === null,
  });
  const collection = useQuery({
    queryKey: ['catalog', 'collection', language, collectionId],
    queryFn: collectionId === null ? skipToken : () => getCollection(collectionId, language),
    enabled: mode === 'saga' && collectionId !== null,
  });
  const addTitles = useAddMarathonTitles(listId);
  const existing = new Set(items.map(itemKey));
  const pending = [...selected.values()].map(({ item, title }) => {
    const frenchTitle = language.split('-')[0] === 'fr' ? listItemFrenchTitleSchema.safeParse(title).data : undefined;
    return frenchTitle === undefined ? item : { ...item, frenchTitle };
  }).filter((item) => !existing.has(itemKey(item)));

  function toggleTitle(result: MediaSearchResult, seasonNumber?: number): void {
    const item = toListItem(result, seasonNumber);
    const key = itemKey(item);
    setSelected((previous) => {
      const next = new Map(previous);
      if (next.has(key)) next.delete(key);
      else next.set(key, { item, title: result.title });
      return next;
    });
  }

  function selectSaga(movies: readonly MediaSearchResult[]): void {
    setSelected((previous) => {
      const sagaKeys = new Set(movies.map((movie) => itemKey(toListItem(movie))));
      const next = new Map([...previous].filter(([key]) => !sagaKeys.has(key)));
      for (const movie of movies) {
        const key = itemKey(toListItem(movie));
        if (!existing.has(key)) next.set(key, { item: toListItem(movie), title: movie.title });
      }
      return next;
    });
  }

  async function save(): Promise<void> {
    setFailed(false);
    const savedCount = await addTitles.mutateAsync(pending);
    if (savedCount === pending.length) {
      onClose();
      return;
    }
    const savedKeys = new Set(pending.slice(0, savedCount).map(itemKey));
    setSelected((previous) => new Map([...previous].filter(([key]) => !savedKeys.has(key))));
    setFailed(true);
  }

  const isSearchingSaga = mode === 'saga' && collectionId === null && sagaQuery.length > 0;

  return (
    <fieldset disabled={addTitles.isPending} className="min-w-0 space-y-4 rounded-2xl border border-sky-900/80 bg-slate-900 p-4 sm:p-5">
      <legend className="px-2 text-sm font-semibold text-sky-200">{t('lists.addTitles')}</legend>
      <div role="group" aria-label={t('lists.addTitles')} className="flex flex-wrap gap-2">
        {(['title', 'saga'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={mode === option}
            onClick={() => setMode(option)}
            className="min-h-10 rounded-full border border-slate-700 px-4 text-sm text-slate-300 aria-pressed:border-sky-600 aria-pressed:bg-sky-950 aria-pressed:text-sky-100"
          >
            {t(option === 'title' ? 'lists.byTitle' : 'lists.fromSaga')}
          </button>
        ))}
      </div>
      {mode === 'title' ? (
        <Field id={searchId} label={t('search.inputLabel')} type="search" maxLength={MAX_SEARCH_QUERY_LENGTH} value={title} onChange={(event) => {
          setTitle(event.target.value);
          setPage(1);
        }} />
      ) : (
        <Field id={searchId} label={t('lists.searchSaga')} placeholder={t('lists.sagaExample')} type="search" maxLength={MAX_SEARCH_QUERY_LENGTH} value={saga} onChange={(event) => {
          setSaga(event.target.value);
          setCollectionId(null);
        }} />
      )}
      {mode === 'title' && titleQuery.length > 0 && (
        titles.isPending ? <Spinner /> :
          titles.isError ? <ErrorBanner message={t('errors.generic')} /> :
            titles.data.results.length === 0 ? <p className="text-sm text-slate-400">{t('search.noResults')}</p> : (
              <>
                <TitleChoices results={titles.data.results} selected={selected} existing={existing} onToggle={toggleTitle} />
                <Pagination page={page} totalPages={titles.data.totalPages} onPageChange={setPage} />
              </>
            )
      )}
      {isSearchingSaga && (
        collections.isPending ? <Spinner /> :
          collections.isError ? <ErrorBanner message={t('lists.sagasUnavailable')} /> :
            collections.data.collections.length === 0 ? <p className="text-sm text-slate-400">{t('lists.noSagas')}</p> : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {collections.data.collections.map((result) => (
                  <li key={result.tmdbId}>
                    <button
                      type="button"
                      onClick={() => setCollectionId(result.tmdbId)}
                      className="flex w-full items-center gap-3 rounded-lg bg-slate-950 p-2 text-left text-sm font-medium text-slate-100 hover:bg-slate-800"
                    >
                      <span className="w-10 shrink-0" aria-hidden="true">
                        <PosterImage posterPath={result.posterPath} alt="" />
                      </span>
                      {result.name}
                    </button>
                  </li>
                ))}
              </ul>
            )
      )}
      {mode === 'saga' && collectionId !== null && (
        collection.isPending ? <Spinner /> :
          collection.isError ? <ErrorBanner message={t('lists.sagasUnavailable')} /> : (
            <section className="space-y-2">
              <h2 className="font-semibold text-slate-100">{collection.data.name}</h2>
              {collection.data.movies.length === 0 ? <p className="text-sm text-slate-400">{t('lists.noReleasedFilms')}</p> : (
                <>
                  <button type="button" className="min-h-10 text-sm text-sky-300 underline" onClick={() => selectSaga(collection.data.movies)}>
                    {t('lists.selectSaga')}
                  </button>
                  <TitleChoices results={collection.data.movies} selected={selected} existing={existing} onToggle={toggleTitle} />
                </>
              )}
            </section>
          )
      )}
      {failed && <ErrorBanner message={t('lists.partialAdd')} />}
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-3">
        <Button type="button" disabled={pending.length === 0} isLoading={addTitles.isPending} onClick={() => void save()}>
          {addTitles.isPending ? t('lists.adding') : t('lists.addSelection', { count: pending.length })}
        </Button>
        <button type="button" onClick={onClose} className="min-h-10 px-2 text-sm text-slate-300 hover:text-white">
          {t('lists.closePicker')}
        </button>
        {pending.length > 0 && !addTitles.isPending && (
          <button type="button" onClick={() => setSelected(new Map())} className="min-h-10 px-2 text-sm text-slate-300 hover:text-white">
            {t('lists.clearSelection')}
          </button>
        )}
      </div>
    </fieldset>
  );
}
