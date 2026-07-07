import { listRatingsQuerySchema } from '@bingelog/shared';
import { createZodDto } from 'nestjs-zod';

export class ListRatingsQueryDto extends createZodDto(listRatingsQuerySchema) {}
