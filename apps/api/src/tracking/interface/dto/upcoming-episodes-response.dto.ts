import { upcomingEpisodesResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * Response-side DTO for `GET /tracking/upcoming`, used only as
 * `@ApiOkResponse({ type })`'s schema source in `tracking.controller.ts`.
 */
export class UpcomingEpisodesResponseDto extends createZodDto(upcomingEpisodesResponseSchema) {}
