import { libraryResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for `GET /tracking/library`, used
 * only as `@ApiOkResponse({ type })`'s schema source in
 * `tracking.controller.ts`.
 */
export class LibraryResponseDto extends createZodDto(libraryResponseSchema) {}
