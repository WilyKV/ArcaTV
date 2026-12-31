import {
  marathonWatchedPercent, summarizeMarathonProgress, type ListProgress,
  type SharedMarathon, type SharedMarathonViewing,
} from '@arcatv/shared';
import { useId, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { PosterImage } from '../../../components/ui/PosterImage.js';
import { ProgressBar } from '../../../components/ui/ProgressBar.js';
import { useSharedMarathonChecklist } from '../hooks/use-shared-marathon-checklist.js';

function ProgressCard({ label, progress, personal }: {
  readonly label: string;
  readonly progress: ListProgress;
  readonly personal?: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  const percent = marathonWatchedPercent(progress);

  return (
    <div className="space-y-2 rounded-xl border border-slate-700/80 bg-slate-900 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-100">{label}</h2>
        {percent !== null && <span className="shrink-0 text-lg font-semibold tabular-nums text-sky-200">{t('lists.watchedPercent', { percent })}</span>}
      </div>
      {percent === null ? <p className="text-sm text-slate-400">{t('lists.progressUnavailable')}</p> : (
        <>
          <ProgressBar value={progress.watchedUnits} max={progress.totalUnits} label={label} />
          <p className="text-xs text-slate-300">{t(personal ? 'lists.publicChecklistCount' : 'lists.unitsWatched', {
            watched: progress.watchedUnits, total: progress.totalUnits,
          })}</p>
        </>
      )}
      {personal && <p className="text-xs text-slate-400">{t('lists.publicChecklistHint')}</p>}
      {!personal && progress.partial && percent !== null && <p className="text-xs text-slate-400">{t('lists.progressPartial')}</p>}
    </div>
  );
}

function OwnerViewing({ viewing, isMovie }: {
  readonly viewing: SharedMarathonViewing | null;
  readonly isMovie: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  let state = t('lists.progressUnavailable');
  if (viewing && viewing.totalUnits > 0) {
    state = t(
      viewing.watchedUnits === viewing.totalUnits ? 'lists.publicSeen'
        : viewing.watchedUnits > 0 ? 'lists.publicInProgress' : 'lists.publicUnseen',
    );
    if (!isMovie) state += ' · ' + t('lists.episodesWatched', { watched: viewing.watchedUnits, total: viewing.totalUnits });
  }

  return <p className="mt-1 text-xs text-sky-200">{t('lists.publicOwnerItem', { state })}</p>;
}

export function SharedMarathonChecklist({ storageKey, marathon, canTrack }: {
  readonly storageKey: string;
  readonly marathon: SharedMarathon;
  readonly canTrack: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  const noticeId = useId();
  const keys = marathon.items.map(({ mediaType, tmdbId, seasonNumber }) => mediaType + ':' + tmdbId + ':' + (seasonNumber ?? 'all'));
  const { checked, setWatched, storageFailed } = useSharedMarathonChecklist(storageKey, keys);
  const watched = keys.filter((key) => checked.has(key)).length;
  const ownerProgress = marathon.ownerProgress;

  return (
    <>
      <div className={ownerProgress === undefined ? undefined : 'grid gap-3 sm:grid-cols-2'}>
        {ownerProgress !== undefined && <ProgressCard label={t('lists.publicOwnerProgress')}
          progress={summarizeMarathonProgress(ownerProgress.map((viewing) => viewing ?? undefined))} />}
        <ProgressCard label={t('lists.publicPersonalProgress')} progress={{
          watchedUnits: watched, totalUnits: keys.length, partial: false,
        }} personal />
      </div>
      <p id={noticeId} role="status" hidden={!storageFailed} className="text-sm text-amber-200">{t('lists.publicChecklistStorageError')}</p>
      <ol className="space-y-2">
        {marathon.items.map((item, index) => {
          const itemKey = keys[index]!;
          const isMovie = item.mediaType === 'movie';
          const kind = isMovie ? t('media.filter.movies')
            : item.seasonNumber === undefined ? t('lists.wholeSeries')
              : t(item.seasonNumber === 0 ? 'media.episodes.specials' : 'media.season', { number: item.seasonNumber });

          return (
            <li key={itemKey} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 p-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sky-950 text-sm font-semibold tabular-nums text-sky-200 sm:size-9">{index + 1}</span>
              <div className="w-10 shrink-0 sm:w-16" aria-hidden="true">
                <PosterImage posterPath={item.posterPath ?? null} alt="" lazy />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium break-words">{item.title}</p>
                <p className="text-xs text-slate-400">{kind}</p>
                {ownerProgress !== undefined && <OwnerViewing viewing={ownerProgress[index] ?? null} isMovie={isMovie} />}
              </div>
              <label className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-slate-700 px-2.5 text-sm text-slate-100 hover:bg-slate-800">
                <input type="checkbox" className="size-4 accent-sky-400" checked={checked.has(itemKey)} disabled={!canTrack}
                  aria-label={t('lists.publicMarkWatchedTitle', { title: item.title, kind })}
                  aria-describedby={storageFailed ? noticeId : undefined}
                  onChange={(event) => setWatched(itemKey, event.currentTarget.checked)} />
                {t('lists.publicSeen')}
              </label>
            </li>
          );
        })}
      </ol>
    </>
  );
}
