import { TrackStatus, type TrackedItemMediaType } from '@arcatv/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { JSX, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useAddFavorite, useFavoriteByTmdb, useRemoveFavorite } from '../../favorites/hooks/use-favorites.js';
import { useTrackedItemByTmdb } from '../../tracking/hooks/use-tracked-item.js';
import {
  addTrackedItem,
  deleteTrackedItem,
  markShowWatched,
  unmarkShowWatched,
  updateTrackedItemStatus,
} from '../../../lib/api/endpoints/tracking.storage.js';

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
  const tracked = useTrackedItemByTmdb(tmdbId, mediaType).data ?? null;

  const favorite = useFavoriteByTmdb(tmdbId);
  const addFavorite = useAddFavorite();
  const removeFavorite = useRemoveFavorite();
  const isFavorite = favorite.data !== null && favorite.data !== undefined;

  function invalidateTracking(): void {
    void queryClient.invalidateQueries({ queryKey: ['library'] });
    void queryClient.invalidateQueries({ queryKey: ['tracking'] });
  }

  // Both buttons read the SAME single source of truth (effectiveStatus), so
  // they are mutually exclusive by construction — a tracked item is either
  // PLANNED ("À voir"), COMPLETED ("Vu"), or neither. Each button toggles.
  const planActive = tracked?.effectiveStatus === TrackStatus.PLANNED;
  const watchedActive = tracked?.effectiveStatus === TrackStatus.COMPLETED;

  async function ensureTrackedId(initialStatus: TrackStatus): Promise<string> {
    if (tracked !== null) return tracked.trackedItemId;
    const created = await addTrackedItem({ tmdbId, mediaType, status: initialStatus });
    return created.id;
  }

  const planMutation = useMutation({
    mutationFn: async () => {
      if (planActive) {
        // Toggle "À voir" off → remove from the library entirely.
        if (tracked !== null) await deleteTrackedItem(tracked.trackedItemId);
        return;
      }
      const id = await ensureTrackedId(TrackStatus.PLANNED);
      // A show only reads as PLANNED with zero watched episodes: clear any
      // existing watch history so switching from "Vu"/in-progress actually
      // lands on "À voir".
      if (mediaType === 'show' && tracked !== null && tracked.effectiveStatus !== TrackStatus.PLANNED) {
        await unmarkShowWatched(id);
      }
      await updateTrackedItemStatus(id, TrackStatus.PLANNED);
    },
    onSuccess: invalidateTracking,
  });

  const watchedMutation = useMutation({
    mutationFn: async () => {
      if (watchedActive) {
        // Toggle "Vu" off.
        if (tracked === null) return;
        if (mediaType === 'movie') {
          await updateTrackedItemStatus(tracked.trackedItemId, TrackStatus.WATCHING);
        } else {
          await unmarkShowWatched(tracked.trackedItemId);
        }
        return;
      }
      if (mediaType === 'movie') {
        const id = await ensureTrackedId(TrackStatus.COMPLETED);
        await updateTrackedItemStatus(id, TrackStatus.COMPLETED);
        return;
      }
      const id = await ensureTrackedId(TrackStatus.WATCHING);
      await markShowWatched(id);
    },
    onSuccess: invalidateTracking,
  });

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
