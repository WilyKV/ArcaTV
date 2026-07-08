import { searchCatalogResultSchema, type CatalogSearchType, type SearchCatalogResult } from '@bingelog/shared';

import { apiRequestParsed } from '../client.js';

export interface SearchCatalogQuery {
  readonly query: string;
  readonly type?: CatalogSearchType;
  readonly page?: number;
}

function buildSearchQuery(query: SearchCatalogQuery): Record<string, string | number | undefined> {
  const params: Record<string, string | number | undefined> = { query: query.query };
  if (query.type !== undefined) params['type'] = query.type;
  if (query.page !== undefined) params['page'] = query.page;
  return params;
}

export async function searchCatalog(query: SearchCatalogQuery): Promise<SearchCatalogResult> {
  return apiRequestParsed(searchCatalogResultSchema, '/catalog/search', {
    auth: true,
    query: buildSearchQuery(query),
  });
}
