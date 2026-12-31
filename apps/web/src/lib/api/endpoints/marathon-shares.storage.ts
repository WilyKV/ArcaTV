import type { ListDetailResponse, MarathonShareStatus } from '@arcatv/shared';

import { storageModeStore } from '../../storage/storage-mode.js';
import { copyLocalSharedMarathon, markLocalListShare } from '../../storage/local/lists-local-store.js';
import { copySharedMarathonToCloud, deleteMarathonShare, getSharedMarathon, putMarathonShare } from './marathon-shares.api.js';

export async function publishMarathonShare(list: ListDetailResponse, includeCover: boolean): Promise<MarathonShareStatus> {
  const { mode, userId } = storageModeStore.get();
  if (mode === 'cloud') return putMarathonShare(list.id, { source: 'cloud', includeCover });
  if (!userId) throw new Error('You must sign in to share a marathon.');

  const share = await putMarathonShare(list.id, {
    source: 'local',
    name: list.name,
    description: list.description,
    ...(includeCover && list.coverImage ? { coverImage: list.coverImage } : {}),
    items: list.items.map(({ mediaType, tmdbId, seasonNumber }) => ({
      mediaType, tmdbId, ...(seasonNumber !== undefined ? { seasonNumber } : {}),
    })),
  });
  markLocalListShare(userId, list.id, share.shareId !== null);
  return share;
}

export async function revokeMarathonShare(listId: string): Promise<void> {
  const { mode, userId } = storageModeStore.get();
  await deleteMarathonShare(listId);
  if (mode === 'local' && userId) markLocalListShare(userId, listId, false);
}

export async function copySharedMarathon(shareId: string): Promise<{ listId: string }> {
  const { mode, userId } = storageModeStore.get();
  if (mode === 'cloud') return copySharedMarathonToCloud(shareId);
  if (!userId) throw new Error('You must sign in to copy a marathon.');

  const snapshot = await getSharedMarathon(shareId);
  if (storageModeStore.get().userId !== userId) throw new Error('The active account changed.');
  return copyLocalSharedMarathon(userId, shareId, snapshot);
}
