import { problemDetailsSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): documents the RFC 7807 (application/problem+json)
 * error shape `CatalogErrorFilter` actually sends for this module's 404/409/
 * 503 responses (catalog-error.filter.ts) — used only as
 * `@ApiResponse({ type })`'s schema source in `catalog.controller.ts`, never
 * for validation. Scoped to `catalog/` rather than shared across modules:
 * this refactor's scope is catalog's own OpenAPI contract, not a
 * module-wide Swagger pass.
 */
export class CatalogProblemDetailsDto extends createZodDto(problemDetailsSchema) {}
