import { Injectable } from '@nestjs/common';

import type { SearchCatalogPage, SearchCatalogTmdbProviderPort } from '../application/use-cases/search-catalog.use-case.js';
import type { CatalogMediaType } from '../application/ports/catalog-media-type.js';
import { TmdbHttpClient } from './tmdb-http-client.js';

/**
 * Adapts `TmdbHttpClient.searchByTitle`'s pagination-aware overload (called
 * with `{ title, mediaType, page }`) to `SearchCatalogUseCase`'s
 * `SearchCatalogTmdbProviderPort`.
 */
@Injectable()
export class SearchCatalogTmdbProviderAdapter implements SearchCatalogTmdbProviderPort {
  constructor(private readonly client: TmdbHttpClient) {}

  searchByTitle(query: { title: string; mediaType: CatalogMediaType; page: number }): Promise<SearchCatalogPage> {
    return this.client.searchByTitle(query);
  }
}
