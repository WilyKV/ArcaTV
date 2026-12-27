import {
  movieCollectionSchema,
  searchCollectionsQuerySchema,
  searchCollectionsResponseSchema,
  type MovieCollection,
  type SearchCollectionsResponse,
} from '@arcatv/shared';
import { Controller, Get, Param, Query, UseFilters, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { createZodDto } from 'nestjs-zod';

import { RequireAuth } from '../../common/auth/public.decorator.js';
import { TmdbHttpClient } from '../infrastructure/tmdb-http-client.js';
import { CatalogErrorFilter } from './catalog-error.filter.js';
import { CatalogDetailQueryDto } from './dto/catalog-detail-query.dto.js';
import { CatalogTmdbIdParamDto } from './dto/catalog-tmdb-id-param.dto.js';

class SearchCollectionsQueryDto extends createZodDto(searchCollectionsQuerySchema) {}
class SearchCollectionsResponseDto extends createZodDto(searchCollectionsResponseSchema) {}
class MovieCollectionResponseDto extends createZodDto(movieCollectionSchema) {}

@ApiTags('catalog')
@Controller('catalog/collections')
@RequireAuth()
@UseFilters(CatalogErrorFilter)
@UseGuards(ThrottlerGuard)
@SkipThrottle({
  default: true,
  'catalog-detail': true,
  'tracking-mutation': true,
  'favorites-mutation': true,
  'lists-mutation': true,
  'ratings-mutation': true,
  'import-mutation': true,
})
export class CatalogCollectionsController {
  constructor(private readonly tmdb: TmdbHttpClient) {}

  @Get()
  @ApiOkResponse({ type: SearchCollectionsResponseDto })
  async search(@Query() query: SearchCollectionsQueryDto): Promise<SearchCollectionsResponse> {
    return { collections: await this.tmdb.searchCollections(query.query, query.language) };
  }

  @Get(':tmdbId')
  @ApiOkResponse({ type: MovieCollectionResponseDto })
  get(
    @Param() params: CatalogTmdbIdParamDto,
    @Query() query: CatalogDetailQueryDto,
  ): Promise<MovieCollection> {
    return this.tmdb.getCollection(params.tmdbId, query.language);
  }
}
