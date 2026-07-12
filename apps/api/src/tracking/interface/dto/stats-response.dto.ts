import { statsResponseSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * Response-side DTO for `GET /tracking/stats`, used only as
 * `@ApiOkResponse({ type })`'s schema source in `tracking.controller.ts`.
 */
export class StatsResponseDto extends createZodDto(statsResponseSchema) {}
