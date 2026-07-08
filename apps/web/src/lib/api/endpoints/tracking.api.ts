import { libraryResponseSchema, type LibraryQuery, type LibraryResponse } from '@bingelog/shared';

import { apiRequestParsed } from '../client.js';

function buildLibraryQuery(query: Partial<LibraryQuery>): Record<string, string | number | undefined> {
  const params: Record<string, string | number | undefined> = {};
  if (query.status !== undefined) params['status'] = query.status;
  if (query.page !== undefined) params['page'] = query.page;
  if (query.pageSize !== undefined) params['pageSize'] = query.pageSize;
  return params;
}

export async function getLibrary(query: Partial<LibraryQuery>): Promise<LibraryResponse> {
  return apiRequestParsed(libraryResponseSchema, '/tracking/library', {
    auth: true,
    query: buildLibraryQuery(query),
  });
}
