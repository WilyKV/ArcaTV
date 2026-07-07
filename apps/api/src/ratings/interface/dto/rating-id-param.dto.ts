import { ratingIdParamSchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class RatingIdParamDto extends createZodDto(ratingIdParamSchema) {}
