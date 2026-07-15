import { problemDetailsSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

/** Documents the RFC 7807 error shape this module's 403/404 responses send. */
export class CommentsProblemDetailsDto extends createZodDto(problemDetailsSchema) {}
