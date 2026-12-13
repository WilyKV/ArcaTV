import { ratingIdParamSchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class RatingIdParamDto extends createZodDto(ratingIdParamSchema) {}
