import {
  movieCollectionSchema,
  searchCollectionsResponseSchema,
  type MovieCollection,
  type SearchCollectionsResponse,
} from '@arcatv/shared';

import { apiRequestParsed } from '../client.js';

export function searchCollections(query: string, language: string): Promise<SearchCollectionsResponse> {
  return apiRequestParsed(searchCollectionsResponseSchema, '/catalog/collections', {
    auth: true,
    query: { query, language },
  });
}

export function getCollection(tmdbId: number, language: string): Promise<MovieCollection> {
  return apiRequestParsed(movieCollectionSchema, `/catalog/collections/${tmdbId}`, {
    auth: true,
    query: { language },
  });
}
