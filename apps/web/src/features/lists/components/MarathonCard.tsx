import { marathonWatchedPercent, type ListResponse } from '@arcatv/shared';
import { Link } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { MarathonCover } from './MarathonCover.js';
import { useMarathonDuration } from '../hooks/use-marathon-duration.js';

export function MarathonCard({ list, deleting, onEdit, onDelete }: {
  readonly list: ListResponse;
  readonly deleting: boolean;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  const progress = list.progress;
  const percent = progress ? marathonWatchedPercent(progress) : null;
  const complete = percent === 100 && !progress?.partial;
  const duration = useMarathonDuration(list.duration);
  const editLabel = t('lists.editNamedMarathon', { name: list.name });

  return (
    <li className="relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 transition-colors hover:border-sky-800">
      <Link to="/lists/$listId" params={{ listId: list.id }}
        className="group flex flex-1 flex-col text-slate-100 hover:bg-slate-800/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-400">
        <MarathonCover image={list.coverImage} lazy />
        <div className="flex flex-1 flex-col gap-2 px-4 pt-4 pb-3">
          <span className="text-lg font-semibold break-words group-hover:text-sky-100">{list.name}</span>
          {list.description && <span className="line-clamp-2 text-sm text-slate-400">{list.description}</span>}
          <div className="mt-auto flex flex-wrap items-baseline gap-x-3 gap-y-1 pt-1 text-sm text-slate-400">
            <span>{t('lists.itemCount', { count: list.itemCount })}</span>
            {duration && <span className="text-xs font-medium text-sky-200">{duration}</span>}
          </div>
        </div>
      </Link>
      <button type="button" title={editLabel} aria-label={editLabel} aria-haspopup="dialog" onClick={onEdit}
        className="absolute top-2.5 right-2.5 z-10 grid size-11 place-items-center rounded-full border border-slate-600/90 bg-slate-950/85 text-lg text-sky-100 shadow-md backdrop-blur-sm hover:border-sky-400 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-sky-400">
        <span aria-hidden="true">✎</span>
      </button>
      <div className="flex min-h-14 items-center justify-between gap-2 border-t border-slate-800 px-3 py-1.5">
        {percent !== null && progress ? (
          <div className="flex min-w-0 items-center gap-2.5">
            <div role="progressbar" aria-label={t('lists.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
              aria-valuetext={t('lists.watchedPercent', { percent })}
              className={`grid size-11 shrink-0 place-items-center rounded-full ${complete ? 'text-emerald-400' : 'text-sky-400'}`}
              style={{ backgroundImage: `conic-gradient(currentColor ${percent}%, var(--color-slate-700) 0)` }}>
              <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-slate-900 text-[10px] font-semibold tabular-nums text-slate-100">{percent}%</span>
            </div>
            <div className="min-w-0 text-xs leading-snug">
              <p className={complete ? 'font-medium text-emerald-300' : 'font-medium text-slate-200'}>{t(complete ? 'tracking.status.COMPLETED' : 'lists.cardProgressLabel')}</p>
              <p className="text-slate-400">{t(progress.partial ? 'lists.cardProgressPartial' : 'lists.cardProgressCount', { watched: progress.watchedUnits, total: progress.totalUnits })}</p>
            </div>
          </div>
        ) : list.itemCount > 0 ? <p className="text-xs text-slate-400">{t('lists.progressUnavailable')}</p> : null}
        <button type="button" disabled={deleting} onClick={onDelete}
          className="ml-auto min-h-11 shrink-0 rounded-lg px-2 text-xs text-slate-400 hover:bg-slate-950 hover:text-rose-300 focus-visible:outline-2 focus-visible:outline-sky-400">
          {t('lists.delete')}
        </button>
      </div>
    </li>
  );
}
