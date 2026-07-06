import { bulkMarkWatchedResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * review m6 (OpenAPI): response-side DTO shared by both bulk-marking routes
 * (`POST .../seasons/:seasonNumber/watched` and
 * `POST .../episodes/:episodeId/watched-up-to`), used only as
 * `@ApiOkResponse({ type })`'s schema source in `tracking.controller.ts`.
 */
export class BulkMarkWatchedResponseDto extends createZodDto(bulkMarkWatchedResponseSchema) {}
