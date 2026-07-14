import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { LibraryItem } from '@arcatv/shared';

import { getLibrary } from '../../../lib/api/endpoints/tracking.storage.js';

const LOOKUP_PAGE_SIZE = 100;

async function findTrackedItemByTmdb(tmdbId: number): Promise<LibraryItem | null> {
  // Scan the WHOLE library, not just the first page: after importing a large
  // TV Time library a user has hundreds of tracked shows, and the one whose
  // fiche they open is usually NOT on page 1 — treating it as untracked broke
  // the whole-series "à voir"/"vu" actions and season un-marking. Page 1 is
  // fetched first (covers the common small-library case in one request); only
  // if the item isn't there and more pages exist are the remaining pages
  // fetched in parallel.
  const first = await getLibrary({ page: 1, pageSize: LOOKUP_PAGE_SIZE });
  const onFirstPage = first.items.find((item) => item.tmdbId === tmdbId);
  if (onFirstPage !== undefined || first.totalPages <= 1) {
    return onFirstPage ?? null;
  }

  const remainingPages = await Promise.all(
    Array.from({ length: first.totalPages - 1 }, (_unused, index) =>
      getLibrary({ page: index + 2, pageSize: LOOKUP_PAGE_SIZE }),
    ),
  );
  for (const page of remainingPages) {
    const found = page.items.find((item) => item.tmdbId === tmdbId);
    if (found !== undefined) return found;
  }
  return null;
}

export function useTrackedItemByTmdb(tmdbId: number): UseQueryResult<LibraryItem | null> {
  return useQuery({
    queryKey: ['library', 'by-tmdb', tmdbId],
    queryFn: () => findTrackedItemByTmdb(tmdbId),
  });
}
