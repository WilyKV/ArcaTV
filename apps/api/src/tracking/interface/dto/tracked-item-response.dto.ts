import { trackedItemResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for `POST /tracking/items` and
 * `PATCH /tracking/items/:trackedItemId/status`, used only as
 * `@ApiOkResponse`/`@ApiResponse({ type })`'s schema source in
 * `tracking.controller.ts` — see catalog's `search-catalog-result.dto.ts`
 * doc comment for the same convention.
 */
export class TrackedItemResponseDto extends createZodDto(trackedItemResponseSchema) {}
