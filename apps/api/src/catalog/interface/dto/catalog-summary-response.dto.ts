import { catalogSummaryResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for `POST /catalog/summary`, used only
 * as `@ApiOkResponse({ type })`'s schema source on
 * `CatalogController.getSummary` — see show-aggregate.dto.ts's doc comment for
 * the same convention.
 */
export class CatalogSummaryResponseDto extends createZodDto(catalogSummaryResponseSchema) {}
