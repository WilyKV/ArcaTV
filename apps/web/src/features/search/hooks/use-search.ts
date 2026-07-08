import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { CatalogSearchType, SearchCatalogResult } from '@bingelog/shared';

import { searchCatalog } from '../../../lib/api/endpoints/catalog.api.js';

export interface UseSearchParams {
  readonly query: string;
  readonly type?: CatalogSearchType;
  readonly page?: number;
}

interface SearchCatalogQuery {
  readonly query: string;
  readonly type?: CatalogSearchType;
  readonly page?: number;
}

function buildSearchParams(params: UseSearchParams): SearchCatalogQuery {
  return {
    query: params.query,
    ...(params.type !== undefined ? { type: params.type } : {}),
    ...(params.page !== undefined ? { page: params.page } : {}),
  };
}

export function useSearch(params: UseSearchParams): UseQueryResult<SearchCatalogResult> {
  const query = buildSearchParams(params);

  return useQuery({
    queryKey: ['catalog', 'search', { query: query.query, type: query.type, page: query.page }],
    queryFn: () => searchCatalog(query),
    enabled: params.query.trim().length > 0,
  });
}
