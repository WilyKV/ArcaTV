import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { LibraryItem } from '@arcatv/shared';

import { getTrackedItemByTmdb } from '../../../lib/api/endpoints/tracking.storage.js';

/**
 * Resolves the tracked-library entry for a fiche by (mediaType, tmdbId).
 *
 * Delegates to the storage facade's getTrackedItemByTmdb, which on the
 * local-first path reads the tracked item straight from the local store (O(1),
 * no library pagination) and enriches it with a single catalog summary request
 * (audit infra-cost #2). mediaType is REQUIRED and part of the query key: the
 * movie and TV TMDB id spaces overlap, so matching by tmdbId alone would let a
 * movie fiche and a show fiche of the same numeric id share a cache entry and
 * resolve to the wrong item — corrupting the wrong record on a "vu"/"à voir"
 * toggle (audit correctness #3).
 */
export function useTrackedItemByTmdb(tmdbId: number, mediaType: 'show' | 'movie'): UseQueryResult<LibraryItem | null> {
  return useQuery({
    queryKey: ['library', 'by-tmdb', mediaType, tmdbId],
    queryFn: () => getTrackedItemByTmdb(tmdbId, mediaType),
  });
}
