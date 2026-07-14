import { TrackStatus, type TrackedItemMediaType } from '@arcatv/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { JSX, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useAddFavorite, useFavoriteByTmdb, useRemoveFavorite } from '../../favorites/hooks/use-favorites.js';
import { useTrackedItemByTmdb } from '../../tracking/hooks/use-tracked-item.js';
import { addTrackedItem, markShowWatched, updateTrackedItemStatus } from '../../../lib/api/endpoints/tracking.storage.js';

export interface MediaActionBarProps {
  readonly tmdbId: number;
  readonly mediaType: TrackedItemMediaType;
}

function HeartIcon({ filled }: { readonly filled: boolean }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 21s-7.5-4.6-10-9.3C.6 8.9 2 5.5 5.2 5.5c2 0 3.3 1.2 4.8 3 1.5-1.8 2.8-3 4.8-3 3.2 0 4.6 3.4 3.2 6.2C19.5 16.4 12 21 12 21z" />
    </svg>
  );
}

function CheckIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function EyeIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M1.5 12S5 5 12 5s10.5 7 10.5 7S19 19 12 19 1.5 12 1.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

interface RoundActionButtonProps {
  readonly label: string;
  readonly icon: ReactNode;
  readonly active: boolean;
  readonly busy: boolean;
  readonly activeClass: string;
  readonly onClick: () => void;
}

function RoundActionButton({ label, icon, active, busy, activeClass, onClick }: RoundActionButtonProps): JSX.Element {
  return (
    <div className="flex w-16 flex-col items-center gap-1">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        aria-busy={busy}
        disabled={busy}
        onClick={onClick}
        className={`flex h-12 w-12 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
          active ? activeClass : 'border-slate-600 text-slate-300 hover:bg-slate-800'
        }`}
      >
        {icon}
      </button>
      <span className="text-center text-xs text-slate-400">{label}</span>
    </div>
  );
}

/**
 * Row of three round quick-action buttons on a movie/show fiche: favorite
 * (heart), "À voir" (check → PLANNED) and "Déjà regardé" (eye → whole item
 * watched). Autonomous: derives its own tracked/favorite state from
 * `tmdbId`, so callers only pass `{ tmdbId, mediaType }`. Each action adds the
 * item to the library first if it isn't tracked yet.
 */
export function MediaActionBar({ tmdbId, mediaType }: MediaActionBarProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tracked = useTrackedItemByTmdb(tmdbId).data ?? null;

  const favorite = useFavoriteByTmdb(tmdbId);
  const addFavorite = useAddFavorite();
  const removeFavorite = useRemoveFavorite();
  const isFavorite = favorite.data !== null && favorite.data !== undefined;

  function invalidateTracking(): void {
    void queryClient.invalidateQueries({ queryKey: ['library'] });
    void queryClient.invalidateQueries({ queryKey: ['tracking'] });
  }

  const planMutation = useMutation({
    mutationFn: async () => {
      // addTrackedItem is idempotent: for an already-tracked item it returns
      // the existing row WITHOUT changing its status, so we must explicitly
      // PATCH the status afterwards to actually move it to "À voir".
      if (tracked !== null) {
        if (tracked.status !== TrackStatus.PLANNED) {
          await updateTrackedItemStatus(tracked.trackedItemId, TrackStatus.PLANNED);
        }
        return;
      }
      const created = await addTrackedItem({ tmdbId, mediaType, status: TrackStatus.PLANNED });
      if (created.status !== TrackStatus.PLANNED) {
        await updateTrackedItemStatus(created.id, TrackStatus.PLANNED);
      }
    },
    onSuccess: invalidateTracking,
  });

  const watchedMutation = useMutation({
    mutationFn: async () => {
      if (mediaType === 'movie') {
        if (tracked === null) {
          await addTrackedItem({ tmdbId, mediaType, status: TrackStatus.COMPLETED });
        } else if (tracked.status !== TrackStatus.COMPLETED) {
          await updateTrackedItemStatus(tracked.trackedItemId, TrackStatus.COMPLETED);
        }
        return;
      }
      let trackedItemId = tracked?.trackedItemId;
      if (trackedItemId === undefined) {
        const created = await addTrackedItem({ tmdbId, mediaType, status: TrackStatus.WATCHING });
        trackedItemId = created.id;
      }
      await markShowWatched(trackedItemId);
    },
    onSuccess: invalidateTracking,
  });

  const planActive = tracked?.status === TrackStatus.PLANNED;
  const watchedActive =
    mediaType === 'movie'
      ? tracked?.status === TrackStatus.COMPLETED
      : tracked?.effectiveStatus === TrackStatus.COMPLETED;

  return (
    <div className="flex gap-2">
      <RoundActionButton
        label={isFavorite ? t('favorites.remove') : t('favorites.add')}
        icon={<HeartIcon filled={isFavorite} />}
        active={isFavorite}
        busy={addFavorite.isPending || removeFavorite.isPending}
        activeClass="border-rose-500 bg-rose-500/15 text-rose-400"
        onClick={() => {
          if (favorite.data !== null && favorite.data !== undefined) {
            removeFavorite.mutate(favorite.data.id);
          } else {
            addFavorite.mutate({ tmdbId, mediaType });
          }
        }}
      />
      <RoundActionButton
        label={t('media.actions.toWatch')}
        icon={<CheckIcon />}
        active={planActive === true}
        busy={planMutation.isPending}
        activeClass="border-sky-500 bg-sky-500/15 text-sky-400"
        onClick={() => planMutation.mutate()}
      />
      <RoundActionButton
        label={t('media.actions.watched')}
        icon={<EyeIcon />}
        active={watchedActive === true}
        busy={watchedMutation.isPending}
        activeClass="border-emerald-500 bg-emerald-500/15 text-emerald-400"
        onClick={() => watchedMutation.mutate()}
      />
    </div>
  );
}
