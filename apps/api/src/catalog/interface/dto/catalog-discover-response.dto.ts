import { catalogDiscoverResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for `GET /catalog/trending` and the
 * two recommendations routes — used only as `@ApiOkResponse({ type })`'s schema
 * source. See show-aggregate.dto.ts for the same convention.
 */
export class CatalogDiscoverResponseDto extends createZodDto(catalogDiscoverResponseSchema) {}
