import { commentResponseSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** OpenAPI response DTO for the comment endpoints — schema source only, never validation. */
export class CommentResponseDto extends createZodDto(commentResponseSchema) {}
