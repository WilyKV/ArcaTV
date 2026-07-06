import { episodeWatchResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO for
 * `POST /tracking/episodes/:episodeId/watched`, used only as
 * `@ApiOkResponse({ type })`'s schema source in `tracking.controller.ts`.
 */
export class EpisodeWatchResponseDto extends createZodDto(episodeWatchResponseSchema) {}
