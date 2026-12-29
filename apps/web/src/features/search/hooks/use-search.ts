import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { useTranslation } from 'react-i18next';

import type { CatalogSearchType, SearchCatalogResult } from '@arcatv/shared';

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
  const { i18n } = useTranslation();
  const query = { ...buildSearchParams(params), language: i18n.resolvedLanguage ?? i18n.language };

  return useQuery({
    queryKey: ['catalog', 'search', query],
    queryFn: () => searchCatalog(query),
    enabled: params.query.trim().length > 0,
  });
}
