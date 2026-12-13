import { useState, type ButtonHTMLAttributes, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/Button.js';
import { PosterImage } from '../../../components/ui/PosterImage.js';
import { useWatchHistoryImport } from '../hooks/use-watch-history-import.js';
import type { WatchHistoryFormat } from '../lib/streaming-csv.js';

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

export function CsvImportFlow({ format }: { readonly format: WatchHistoryFormat }): JSX.Element {
  const { t } = useTranslation();
  const { phase, candidates, profiles, remaining, batchCount, progress, report, error, start,
    chooseProfile, resolve, toggle, chooseMatch, apply, next, reset } = useWatchHistoryImport(format);
  const [showUnmatched, setShowUnmatched] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [profileIndex, setProfileIndex] = useState('');

  function resetImport(): void {
    setConfirmed(false);
    setProfileIndex('');
    setShowUnmatched(false);
    reset();
  }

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

  if (phase === 'profile') {
    return (
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-2 text-sm text-slate-200">
          {t('connections.csv.profile')}
          <select value={profileIndex} onChange={(event) => setProfileIndex(event.target.value)}
            className="rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100">
            <option value="">{t('connections.csv.chooseProfile')}</option>
            {profiles.map(({ name }, index) => <option key={index} value={index}>{name}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton onClick={resetImport}>{t('connections.csv.cancel')}</SecondaryButton>
          <Button type="button" disabled={profileIndex === ''} onClick={() => chooseProfile(Number(profileIndex))}>
            {t('connections.csv.useProfile')}
          </Button>
        </div>
      </div>
    );
  }

  if (phase === 'ready') {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-200">{t('connections.privacy')}</p>
        <p className="text-sm text-slate-300">{t('connections.csv.batch', { count: batchCount, remaining })}</p>
        {error !== null && <p role="alert" className="text-sm text-amber-300">{t(`connections.csv.error.${error}`)}</p>}
        <label className="flex items-start gap-2 text-sm text-slate-200">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-1 accent-sky-500" />
          {t('connections.csv.profilePermission')}
        </label>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton onClick={resetImport}>{t('connections.csv.cancel')}</SecondaryButton>
          <Button type="button" disabled={!confirmed} onClick={() => void resolve()}>{t('connections.csv.search')}</Button>
        </div>
      </div>
    );
  }

  if (phase === 'reading' || phase === 'resolving') {
    return (
      <div className="flex flex-col gap-2" role="status">
        <p className="text-sm text-slate-300">{t(phase === 'reading' ? 'connections.csv.reading' : 'connections.csv.resolving')}</p>
        {phase === 'resolving' ? <progress className="w-full" value={progress} max={100}
          aria-label={t('connections.csv.resolving')} /> : null}
      </div>
    );
  }

  if (phase === 'done' && report !== null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-200">{t('connections.csv.done', { added: report.added, failed: report.failed })}</p>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton onClick={resetImport}>{t('connections.csv.restart')}</SecondaryButton>
          {remaining > 0 && <Button onClick={next}>{t('connections.csv.next')}</Button>}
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
        </p>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton onClick={resetImport} disabled={phase === 'applying'}>
            {t('connections.csv.cancel')}
          </SecondaryButton>
          <Button onClick={() => void apply()} isLoading={phase === 'applying'} disabled={selectedCount === 0}>
            {t('connections.csv.import', { count: selectedCount })}
          </Button>
          {remaining > 0 && <SecondaryButton onClick={next} disabled={phase === 'applying'}>{t('connections.csv.skip')}</SecondaryButton>}
        </div>
      </div>
      {error !== null && <p role="alert" className="text-sm text-amber-300">{t(`connections.csv.error.${error}`)}</p>}
      <p className="text-sm text-slate-300">{t('connections.csv.statusExplanation')}</p>

      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {matched.map((candidate) => (
          <li key={candidate.key}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-2">
              <input
                type="checkbox"
                checked={candidate.selected}
                onChange={() => toggle(candidate.key)}
                disabled={phase === 'applying'}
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
                <p className="truncate text-xs text-slate-400">{t('connections.csv.from', { title: candidate.entry.title })}</p>
                {candidate.entry.watchedAt !== null && (
                  <time className="text-xs text-slate-400" dateTime={candidate.entry.watchedAt}>{candidate.entry.watchedAt}</time>
                )}
              </div>
            </label>
            {candidate.options.length > 1 && (
              <label className="mt-1 flex flex-col gap-1 text-xs text-slate-300">
                {t('connections.csv.match')}
                <select value={candidate.match === null ? '' : candidate.options.indexOf(candidate.match)}
                  disabled={phase === 'applying'} onChange={(event) => chooseMatch(candidate.key, Number(event.target.value))}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2">
                  {candidate.options.map((option, index) => (
                    <option key={`${option.mediaType}:${option.tmdbId}`} value={index}>
                      {option.title} · {option.year ?? '—'} · {t(`connections.csv.type.${option.mediaType === 'MOVIE' ? 'movie' : 'show'}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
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
