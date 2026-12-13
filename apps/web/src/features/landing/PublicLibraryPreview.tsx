import { useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';

import { mediaAccent } from '../../lib/media/media-accent.js';

import './public-library-preview.css';

type PreviewMediaType = 'show' | 'movie';
type PreviewFilter = 'all' | PreviewMediaType;

interface PreviewItem {
  readonly art: 'astrée' | 'estuary' | 'signal' | 'dunes';
  readonly titleKey: string;
  readonly mediaType: PreviewMediaType;
  readonly status: 'WATCHING' | 'COMPLETED' | 'PAUSED' | 'PLANNED';
  readonly progress?: { readonly watched: number; readonly total: number };
  readonly rating?: number;
}

const demoItems: readonly PreviewItem[] = [
  { art: 'astrée', titleKey: 'landing.previewSeries', mediaType: 'show', status: 'WATCHING', progress: { watched: 6, total: 8 } },
  { art: 'estuary', titleKey: 'landing.previewMovie', mediaType: 'movie', status: 'COMPLETED', rating: 8 },
  { art: 'signal', titleKey: 'landing.previewSignal', mediaType: 'show', status: 'PAUSED', progress: { watched: 3, total: 10 } },
  { art: 'dunes', titleKey: 'landing.previewDunes', mediaType: 'movie', status: 'PLANNED' },
];

const filters: readonly { readonly value: PreviewFilter; readonly labelKey: string }[] = [
  { value: 'all', labelKey: 'media.filter.all' },
  { value: 'show', labelKey: 'media.filter.shows' },
  { value: 'movie', labelKey: 'media.filter.movies' },
];

function PreviewCard({ item }: { readonly item: PreviewItem }): JSX.Element {
  const { t } = useTranslation();
  const accent = mediaAccent(item.mediaType);
  const title = t(item.titleKey);

  return (
    <li className="min-w-0 overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900">
      <div className={`h-1 w-full ${accent.band}`} aria-hidden="true" />
      <div className="p-2">
        <div className="landing-preview-art" data-art={item.art} aria-hidden="true" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
          <span className={`rounded-full px-1.5 py-0.5 text-[0.65rem] font-semibold ${accent.chip}`}>
            {t(`media.type.${item.mediaType}`)}
          </span>
          {item.rating !== undefined && (
            <span className="text-xs font-semibold text-amber-300">
              <span aria-hidden="true">★ </span>{item.rating}/10
            </span>
          )}
        </div>
        <p className="mt-1.5 text-sm leading-tight font-semibold text-slate-100">{title}</p>
        <p className="mt-1 text-xs text-slate-300">{t(`tracking.status.${item.status}`)}</p>
        {item.progress !== undefined && (
          <div className="mt-2">
            <div
              role="progressbar"
              aria-label={title}
              aria-valuenow={item.progress.watched}
              aria-valuemin={0}
              aria-valuemax={item.progress.total}
              className="h-1 overflow-hidden rounded-full bg-slate-700"
            >
              <div className="h-full rounded-full bg-sky-400" style={{ width: `${100 * item.progress.watched / item.progress.total}%` }} />
            </div>
            <p className="mt-1 text-[0.65rem] text-slate-300">
              {t('landing.previewEpisodes', { watched: item.progress.watched, total: item.progress.total })}
            </p>
          </div>
        )}
      </div>
    </li>
  );
}

export function PublicLibraryPreview(): JSX.Element {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<PreviewFilter>('all');
  const visibleItems = demoItems.filter((item) => filter === 'all' || item.mediaType === filter);

  return (
    <section
      aria-labelledby="landing-preview"
      className="min-w-0 rounded-3xl border border-sky-400/20 bg-linear-to-br from-slate-800 via-slate-950 to-slate-950 p-3 shadow-[0_24px_70px_-24px_rgba(14,165,233,0.28)] sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="landing-preview" className="text-base font-semibold sm:text-lg">{t('landing.preview')}</h2>
        <p className="text-xs text-slate-400">{t('landing.fictional')}</p>
      </div>
      <div role="group" aria-label={t('media.filter.label')} className="mt-4 flex flex-wrap gap-1.5">
        {filters.map(({ value, labelKey }) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className="flex min-h-9 items-center gap-1.5 rounded-full bg-slate-800 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-sky-300 aria-pressed:bg-sky-300 aria-pressed:text-slate-950"
          >
            {value !== 'all' && <span className={`h-1.5 w-1.5 rounded-full ${mediaAccent(value).band}`} aria-hidden="true" />}
            {t(labelKey)}
          </button>
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-live="polite">
        {visibleItems.map((item) => <PreviewCard key={item.art} item={item} />)}
      </ul>
    </section>
  );
}
