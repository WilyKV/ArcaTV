import { commentIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Validated path param for `DELETE /comments/:commentId`. */
export class CommentIdParamDto extends createZodDto(commentIdParamSchema) {}
