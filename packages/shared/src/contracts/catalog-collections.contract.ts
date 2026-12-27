import { z } from 'zod';

import {
  catalogDetailQuerySchema,
  mediaSearchResultSchema,
  searchQuerySchema,
  tmdbIdSchema,
} from './catalog.contract.js';

export const searchCollectionsQuerySchema = catalogDetailQuerySchema.extend({ query: searchQuerySchema });

export const movieCollectionSummarySchema = z
  .object({
    tmdbId: tmdbIdSchema,
    name: z.string().trim().min(1),
    posterPath: z.string().min(1).nullable(),
  })
  .strict();

export const searchCollectionsResponseSchema = z
  .object({ collections: z.array(movieCollectionSummarySchema) })
  .strict();

export const movieCollectionSchema = movieCollectionSummarySchema.extend({
  movies: z.array(mediaSearchResultSchema.extend({ mediaType: z.literal('MOVIE') })),
});

export type MovieCollectionSummary = z.infer<typeof movieCollectionSummarySchema>;
export type SearchCollectionsResponse = z.infer<typeof searchCollectionsResponseSchema>;
export type MovieCollection = z.infer<typeof movieCollectionSchema>;
