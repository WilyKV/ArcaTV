import { todayActivityQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * Query DTO for `GET /tracking/today-activity` — validates the ISO `since`
 * instant (the start of the caller's local day) via the global
 * `ZodValidationPipe`.
 */
export class TodayActivityQueryDto extends createZodDto(todayActivityQuerySchema) {}
