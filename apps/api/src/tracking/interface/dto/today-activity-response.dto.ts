import { todayActivityResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * Response-side DTO for `GET /tracking/today-activity`, used only as
 * `@ApiOkResponse({ type })`'s schema source in `tracking.controller.ts`.
 */
export class TodayActivityResponseDto extends createZodDto(todayActivityResponseSchema) {}
