import { listRatingsQuerySchema } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

export class ListRatingsQueryDto extends createZodDto(listRatingsQuerySchema) {}
