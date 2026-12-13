import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { BlindTestPoolItem, LibraryItem } from '@arcatv/shared';

import { getLibrary } from '../../../lib/api/endpoints/tracking.storage.js';

/**
 * Where the blind test draws its titles from — always the user's OWN library,
 * scoped by how much they've engaged with each title:
 *  - `completed`: only fully-watched titles (the strictest "I've seen it");
 *  - `watched`  : watched + in-progress + paused (recognizable enough);
 *  - `all`      : everything tracked, including the watchlist.
 */
export type BlindTestSource = 'completed' | 'watched' | 'all';

const SOURCE_STATUSES: Record<BlindTestSource, readonly string[] | null> = {
  completed: ['COMPLETED'],
  watched: ['COMPLETED', 'WATCHING', 'PAUSED'],
  all: null,
};

const LIBRARY_PAGE_SIZE = 100;

/** Fetches the whole tracked library (all pages) once, for the local pool. */
async function fetchAllLibraryItems(): Promise<LibraryItem[]> {
  const first = await getLibrary({ page: 1, pageSize: LIBRARY_PAGE_SIZE });
  if (first.totalPages <= 1) return first.items;
  const rest = await Promise.all(
    Array.from({ length: first.totalPages - 1 }, (_unused, index) =>
      getLibrary({ page: index + 2, pageSize: LIBRARY_PAGE_SIZE }),
    ),
  );
  return [...first.items, ...rest.flatMap((page) => page.items)];
}

function toPoolItem(item: LibraryItem): BlindTestPoolItem {
  return {
    mediaType: item.mediaType,
    tmdbId: item.tmdbId,
    title: item.title,
    posterPath: item.posterPath,
    // The library read model carries no release year — left null (only used to
    // enrich the reveal card) to keep the pool a single, cheap local read.
    year: null,
    rating: item.rating,
  };
}

/**
 * Projects the fetched library into blind-test pool items, filtered by source.
 * Pure — the setup screen memoizes it so switching source never re-fetches.
 */
export function poolFromLibrary(items: readonly LibraryItem[], source: BlindTestSource): BlindTestPoolItem[] {
  const allowed = SOURCE_STATUSES[source];
  return items
    .filter((item) => allowed === null || allowed.includes(item.effectiveStatus))
    .map(toPoolItem);
}

/** Loads the raw tracked library for the blind test pool (cached ~1 min). */
export function useBlindTestLibrary(): UseQueryResult<LibraryItem[]> {
  return useQuery({
    queryKey: ['blindtest', 'library'],
    queryFn: fetchAllLibraryItems,
    staleTime: 60_000,
  });
}
