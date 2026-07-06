import { problemDetailsSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): documents the RFC 7807 (application/problem+json)
 * error shape `TrackingErrorFilter` actually sends for this module's 404/503
 * responses (tracking-error.filter.ts) — used only as `@ApiResponse({ type })`'s
 * schema source in `tracking.controller.ts`, never for validation. Mirrors
 * `CatalogProblemDetailsDto`'s own doc comment: scoped to `tracking/` rather
 * than shared across modules, since this is tracking's own OpenAPI contract.
 */
export class TrackingProblemDetailsDto extends createZodDto(problemDetailsSchema) {}
