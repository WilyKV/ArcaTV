import { commentByTargetQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Validated query for `GET /comments/by-target`. */
export class CommentByTargetQueryDto extends createZodDto(commentByTargetQuerySchema) {}
