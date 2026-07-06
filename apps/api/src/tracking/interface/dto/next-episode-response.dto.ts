import { nextEpisodeResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for
 * `GET /tracking/items/:trackedItemId/next-episode`, used only as
 * `@ApiOkResponse({ type })`'s schema source in `tracking.controller.ts`.
 */
export class NextEpisodeResponseDto extends createZodDto(nextEpisodeResponseSchema) {}
