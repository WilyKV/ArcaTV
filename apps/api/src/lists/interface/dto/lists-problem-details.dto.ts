import { problemDetailsSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * Documents the RFC 7807 (application/problem+json) error shape
 * `ListsErrorFilter` sends for this module's 404/409/503 responses — used
 * only as `@ApiResponse({ type })`'s schema source, never for validation.
 */
export class ListsProblemDetailsDto extends createZodDto(problemDetailsSchema) {}
