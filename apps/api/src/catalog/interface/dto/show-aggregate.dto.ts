import { showAggregateSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for `GET /catalog/shows/:tmdbId`,
 * used only as `@ApiOkResponse({ type })`'s schema source on
 * `CatalogController.getShow` — see search-catalog-result.dto.ts's doc
 * comment for the same convention.
 */
export class ShowAggregateDto extends createZodDto(showAggregateSchema) {}
