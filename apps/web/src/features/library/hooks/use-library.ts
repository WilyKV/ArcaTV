import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { LibraryResponse, TrackStatus } from '@bingelog/shared';

import { getLibrary } from '../../../lib/api/endpoints/tracking.api.js';

export interface UseLibraryParams {
  readonly status?: TrackStatus;
  readonly page?: number;
}

function buildLibraryParams(params: UseLibraryParams): { status?: TrackStatus; page?: number } {
  const query: { status?: TrackStatus; page?: number } = {};
  if (params.status !== undefined) query.status = params.status;
  if (params.page !== undefined) query.page = params.page;
  return query;
}

export function useLibrary(params: UseLibraryParams): UseQueryResult<LibraryResponse> {
  const query = buildLibraryParams(params);
  return useQuery({
    queryKey: ['library', { status: query.status, page: query.page }],
    queryFn: () => getLibrary(query),
    placeholderData: keepPreviousData,
  });
}
