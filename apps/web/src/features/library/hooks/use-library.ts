import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';

import type {
  LibraryResponse,
  LibrarySort,
  LibrarySortOrder,
  TrackedItemMediaType,
  TrackStatus,
} from '@arcatv/shared';

import { getLibrary } from '../../../lib/api/endpoints/tracking.storage.js';

export interface UseLibraryParams {
  readonly status?: TrackStatus;
  readonly page?: number;
  readonly search?: string;
  readonly mediaType?: TrackedItemMediaType;
  readonly ratingMin?: number;
  readonly sort?: LibrarySort;
  readonly order?: LibrarySortOrder;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function buildLibraryParams(params: UseLibraryParams): Mutable<UseLibraryParams> {
  const query: Mutable<UseLibraryParams> = {};
  if (params.status !== undefined) query.status = params.status;
  if (params.page !== undefined) query.page = params.page;
  if (params.search !== undefined) query.search = params.search;
  if (params.mediaType !== undefined) query.mediaType = params.mediaType;
  if (params.ratingMin !== undefined) query.ratingMin = params.ratingMin;
  if (params.sort !== undefined) query.sort = params.sort;
  if (params.order !== undefined) query.order = params.order;
  return query;
}

export function useLibrary(params: UseLibraryParams, enabled = true): UseQueryResult<LibraryResponse> {
  const query = buildLibraryParams(params);
  return useQuery({
    queryKey: ['library', query],
    queryFn: () => getLibrary(query),
    enabled,
    placeholderData: keepPreviousData,
  });
}
