import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { LibraryItem } from '@arcatv/shared';

import { getLibrary } from '../../../lib/api/endpoints/tracking.storage.js';

async function findTrackedItemByTmdb(tmdbId: number): Promise<LibraryItem | null> {
  // Documented limitation: only inspects the first page (pageSize 100) of
  // the user's library — see tests/features/tracking/use-tracked-item.spec.tsx.
  const lib = await getLibrary({ pageSize: 100 });
  return lib.items.find((it) => it.tmdbId === tmdbId) ?? null;
}

export function useTrackedItemByTmdb(tmdbId: number): UseQueryResult<LibraryItem | null> {
  return useQuery({
    queryKey: ['library', 'by-tmdb', tmdbId],
    queryFn: () => findTrackedItemByTmdb(tmdbId),
  });
}
