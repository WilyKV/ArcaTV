import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';

import type { NextEpisodeSummary } from '@bingelog/shared';

import { Button } from '../../../components/ui/Button.js';

export interface NextEpisodePanelProps {
  readonly nextEpisode: NextEpisodeSummary | null;
  readonly isMarking: boolean;
  readonly onMarkWatched: (episodeId: string) => void;
}

/**
 * Presentational panel showing the next episode to watch (with a "mark as
 * watched" button) or a "fully caught up" message when there is none. Pure
 * props in, callback out — no hooks, no query/router context (wired to
 * useNextEpisode/useMarkEpisodeWatched by ShowFichePage).
 */
export function NextEpisodePanel({ nextEpisode, isMarking, onMarkWatched }: NextEpisodePanelProps): JSX.Element {
  const { t } = useTranslation();

  if (nextEpisode === null) {
    return (
      <p role="status" className="text-sm text-slate-400">
        {t('tracking.upToDate')}
      </p>
    );
  }

  const code = t('tracking.episodeCode', { s: nextEpisode.seasonNumber, e: nextEpisode.episodeNumber });
  const title = nextEpisode.title ?? t('tracking.untitledEpisode');

  return (
    <div className="flex flex-col gap-2 rounded-md border border-slate-800 bg-slate-900/40 px-3 py-2">
      <p className="text-sm text-slate-100">{t('tracking.nextEpisode', { code, title })}</p>
      <Button
        type="button"
        isLoading={isMarking}
        onClick={() => onMarkWatched(nextEpisode.episodeId)}
        className="self-start"
      >
        {t('tracking.markWatched')}
      </Button>
    </div>
  );
}
