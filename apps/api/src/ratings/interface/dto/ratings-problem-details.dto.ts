import { problemDetailsSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): documents the RFC 7807 (application/problem+json)
 * error shape `RatingsErrorFilter` actually sends for this module's 404/503
 * responses — used only as `@ApiResponse({ type })`'s schema source in
 * `ratings.controller.ts`, never for validation.
 */
export class RatingsProblemDetailsDto extends createZodDto(problemDetailsSchema) {}
