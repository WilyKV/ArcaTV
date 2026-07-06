import { movieAggregateSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for `GET /catalog/movies/:tmdbId`,
 * used only as `@ApiOkResponse({ type })`'s schema source on
 * `CatalogController.getMovie` — see search-catalog-result.dto.ts's doc
 * comment for the same convention.
 */
export class MovieAggregateDto extends createZodDto(movieAggregateSchema) {}
