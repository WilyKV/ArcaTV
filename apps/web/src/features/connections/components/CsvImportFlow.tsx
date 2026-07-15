import { useState, type ButtonHTMLAttributes, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/Button.js';
import { PosterImage } from '../../../components/ui/PosterImage.js';
import { useWatchHistoryImport, MAX_TITLES } from '../hooks/use-watch-history-import.js';

/** Neutral/secondary button (the shared Button is the primary action only). */
function SecondaryButton({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>): JSX.Element {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex items-center justify-center rounded-md border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 ${className ?? ''}`}
    />
  );
}

/**
 * The working CSV watch-history importer shared by every "export your data"
 * service (Netflix, Prime Video, Disney+, Max, Apple TV): pick a `.csv`, we
 * resolve each title against the ArcaTV catalog, you review the matches, and the
 * selected titles land in your library as "Terminé".
 */
export function CsvImportFlow(): JSX.Element {
  const { t } = useTranslation();
  const { phase, candidates, truncated, progress, report, error, start, toggle, apply, reset } =
    useWatchHistoryImport();
  const [showUnmatched, setShowUnmatched] = useState(false);

  const matched = candidates.filter((c) => c.match !== null);
  const unmatched = candidates.filter((c) => c.match === null);
  const selectedCount = matched.filter((c) => c.selected).length;

  if (phase === 'idle') {
    return (
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm text-slate-300">
          {t('connections.csv.selectFile')}
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void start(file);
            }}
            className="text-sm text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-slate-200"
          />
        </label>
        {error !== null && (
          <p role="alert" className="text-sm text-red-400">
            {t(`connections.csv.error.${error}`)}
          </p>
        )}
      </div>
    );
  }

  if (phase === 'resolving') {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-slate-300">{t('connections.csv.resolving')}</p>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
          <div className="h-full bg-sky-500 transition-all" style={{ width: `${progress}%` }} />
        </div>
      </div>
    );
  }

  if (phase === 'done' && report !== null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-200">{t('connections.csv.done', { added: report.added, failed: report.failed })}</p>
        <div>
          <SecondaryButton onClick={reset}>{t('connections.csv.restart')}</SecondaryButton>
        </div>
      </div>
    );
  }

  // review / applying
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-300">
          {t('connections.csv.summary', { matched: matched.length, unmatched: unmatched.length })}
          {truncated > 0 ? ` ${t('connections.csv.truncated', { count: truncated, max: MAX_TITLES })}` : ''}
        </p>
        <div className="flex gap-2">
          <SecondaryButton onClick={reset} disabled={phase === 'applying'}>
            {t('connections.csv.cancel')}
          </SecondaryButton>
          <Button onClick={() => void apply()} isLoading={phase === 'applying'} disabled={selectedCount === 0}>
            {t('connections.csv.import', { count: selectedCount })}
          </Button>
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {matched.map((candidate) => (
          <li key={candidate.key}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-2">
              <input
                type="checkbox"
                checked={candidate.selected}
                onChange={() => toggle(candidate.key)}
                className="h-4 w-4 shrink-0 accent-sky-500"
              />
              <div className="h-14 w-10 shrink-0 overflow-hidden rounded">
                <PosterImage posterPath={candidate.match?.posterPath ?? null} alt={candidate.match?.title ?? ''} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-slate-100">{candidate.match?.title}</p>
                <p className="truncate text-xs text-slate-400">
                  {candidate.match?.year ?? '—'} ·{' '}
                  {t(`connections.csv.type.${(candidate.match?.mediaType ?? 'SHOW') === 'MOVIE' ? 'movie' : 'show'}`)}
                </p>
                {candidate.entry.title.toLowerCase() !== (candidate.match?.title ?? '').toLowerCase() && (
                  <p className="truncate text-xs text-slate-500">{t('connections.csv.from', { title: candidate.entry.title })}</p>
                )}
              </div>
            </label>
          </li>
        ))}
      </ul>

      {unmatched.length > 0 && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3">
          <button
            type="button"
            onClick={() => setShowUnmatched((v) => !v)}
            className="text-sm font-medium text-slate-300"
            aria-expanded={showUnmatched}
          >
            {showUnmatched ? '▾' : '▸'} {t('connections.csv.unmatchedTitle', { count: unmatched.length })}
          </button>
          {showUnmatched && (
            <ul className="mt-2 flex flex-col gap-1">
              {unmatched.map((candidate) => (
                <li key={candidate.key} className="text-xs text-slate-500">
                  {candidate.entry.rawTitle}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
