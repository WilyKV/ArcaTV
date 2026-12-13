import { showEpisodesViewResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * Response-side DTO for `GET /tracking/items/:trackedItemId/episodes`, used
 * only as `@ApiOkResponse({ type })`'s schema source in
 * `tracking.controller.ts`.
 */
export class ShowEpisodesViewResponseDto extends createZodDto(showEpisodesViewResponseSchema) {}
