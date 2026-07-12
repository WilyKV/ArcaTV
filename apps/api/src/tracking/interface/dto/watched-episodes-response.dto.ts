import { watchedEpisodesResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * Response-side DTO for `GET /tracking/items/:trackedItemId/watched-episodes`,
 * used only as `@ApiOkResponse({ type })`'s schema source in
 * `tracking.controller.ts`.
 */
export class WatchedEpisodesResponseDto extends createZodDto(watchedEpisodesResponseSchema) {}
