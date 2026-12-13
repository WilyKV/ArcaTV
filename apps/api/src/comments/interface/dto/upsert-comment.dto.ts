import { upsertCommentSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Validated body for `POST /comments` — run by the global `ZodValidationPipe`. */
export class UpsertCommentDto extends createZodDto(upsertCommentSchema) {}
