import { upcomingQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * Query DTO for `GET /tracking/upcoming` — validates/coerces the bounded
 * `limit` (defaulted server-side) via the global `ZodValidationPipe`.
 */
export class UpcomingQueryDto extends createZodDto(upcomingQuerySchema) {}
